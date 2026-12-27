"""Read-only Matter monitor for Home Assistant."""

import asyncio
import logging
from dataclasses import asdict
from datetime import timedelta
from pathlib import Path
from time import time
from uuid import uuid4

import probatio as vol
from homeassistant.components import persistent_notification
from homeassistant.components.http import StaticPathConfig
from homeassistant.const import Platform
from homeassistant.helpers import (
    area_registry,
    device_registry,
    entity_registry,
    floor_registry,
)
from homeassistant.helpers.service import async_register_admin_service
from homeassistant.helpers.storage import Store
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .engine import (
    DEFAULT,
    analyze,
    battery,
    diagnostics,
    match_action,
    notification_batches,
    recipients,
    trend,
)

DOMAIN = "matter_network_monitor"
LOG = logging.getLogger(__name__)
PLATFORMS = [Platform.SENSOR, Platform.BINARY_SENSOR]


def discover(hass, entry, client):
    from homeassistant.components.matter.helpers import get_node_device_identifier

    reg = device_registry.async_get(hass)
    areas = area_registry.async_get(hass)
    floors = floor_registry.async_get(hass)
    result = {}
    registry = entity_registry.async_get(hass)
    children = {}
    for item in entity_registry.async_entries_for_config_entry(
        registry, entry.entry_id
    ):
        if (
            item.domain != "sensor"
            or not item.unique_id.endswith("-PowerSource-47-12")
            or item.disabled_by
        ):
            continue
        parts = item.unique_id.split("-")
        if len(parts) < 7 or parts[2] == "MatterNodeDevice" or len(parts[1]) != 16:
            continue
        try:
            node_key = str(int(parts[1], 16))
        except ValueError:
            continue
        children.setdefault(node_key, []).append(item.entity_id)
    for node in client.get_nodes():
        ident = get_node_device_identifier(client.server_info, node.node_id)
        dev = reg.async_get_device_by_identifier(ident, entry.entry_id)
        area = areas.async_get_area(dev.area_id) if dev and dev.area_id else None
        floor = (
            floors.async_get_floor(area.floor_id) if area and area.floor_id else None
        )
        name = (dev.name_by_user or dev.name) if dev else None
        result[str(node.node_id)] = dict(
            name=name or f"Matter #{node.node_id}",
            _identity=dev.id if dev else f"{entry.entry_id}:{node.node_id}",
            area=area.name if area else None,
            floor=floor.name if floor else None,
            online=node.available,
            _thread={
                key: node.node_data.attributes.get(f"0/53/{key}") for key in (4, 7, 63)
            },
            child_batteries=sorted(children.get(str(node.node_id), [])),
            **battery(
                node.node_data.attributes,
                node.available,
                getattr(node.node_data, "is_bridge", False),
            ),
            **diagnostics(
                node.node_data.attributes.get("0/53/7") if node.available else None
            ),
        )
    return result


class Monitor(DataUpdateCoordinator):
    def __init__(self, hass, entry):
        super().__init__(
            hass,
            LOG,
            name=DOMAIN,
            config_entry=entry,
            update_interval=timedelta(seconds=30),
        )
        self.settings = DEFAULT | dict(entry.options)
        self.store = Store(hass, 1, DOMAIN + "." + entry.entry_id)
        self.start = time()
        self.client = None
        self.graph = {}
        self.expires = 0
        self.unsubscribe = None
        self.history = {}

    def detach(self):
        if self.unsubscribe:
            self.unsubscribe()
            self.unsubscribe = None
        self.client = None
        self.graph = {}
        self.expires = 0

    def on_map(self, event, data):
        self.graph = asdict(data)
        self.expires = time() + 300

    async def _async_update_data(self):
        entries = self.hass.config_entries.async_loaded_entries("matter")
        client = entries[0].runtime_data.adapter.matter_client if entries else None
        if not client or not client.connection.connected or not client.server_info:
            self.detach()
            raise UpdateFailed("Matter-Server nicht verbunden")
        now = int(time())
        if self.client is not client:
            self.detach()
            self.start = now
            self.client = client
            if client.server_info.schema_version >= 13:
                from matter_server.common.models import EventType

                self.unsubscribe = client.subscribe_events(
                    callback=self.on_map,
                    event_filter=EventType.NETWORK_TOPOLOGY_UPDATED,
                )
        if self.unsubscribe and now >= self.expires:
            try:
                async with asyncio.timeout(12):
                    self.on_map(None, await client.get_network_topology(refresh=False))
            except Exception as exc:  # noqa: BLE001 - optional topology must not stop outage detection
                LOG.debug("Karte nicht verfügbar: %s", type(exc).__name__)
                self.graph = {}
                self.expires = now + 120
        if not client.connection.connected:
            self.detach()
            raise UpdateFailed("Matter-Verbindung unterbrochen")
        devices = discover(self.hass, entries[0], client)
        if not devices:
            raise UpdateFailed("Keine Matter-Knoten verfügbar")
        if not self.graph.get("nodes"):
            self.graph = {}
        muted = self.config_entry.data.get("muted", {})
        self.identities = {i: d.pop("_identity") for i, d in devices.items()}
        self.settings["muted"] = {
            i: muted[key] for i, key in self.identities.items() if key in muted
        }
        for i, identity in self.identities.items():
            if self.history.get(i, {}).get("identity", identity) != identity:
                self.history.pop(i, None)
            self.history.setdefault(i, {})["identity"] = identity
        result = analyze(
            devices, self.graph, self.history, now, self.start, self.settings
        )
        result["trend"] = trend(
            self.history, now, result["health"] if result["ready"] else None
        )
        if result["events"] or now >= getattr(self, "save_after", 0):
            self.store.async_delay_save(lambda: self.history, 5)
            self.save_after = now + 300
        if result["events"]:
            batches = notification_batches(result, self.history, lambda: uuid4().hex)
            if self.settings["notices"]:
                message = "\n\n".join(result["events"])
                if result["weak_alerts"]:
                    message += (
                        "\n\n[Warnungen für dieses Gerät verwalten]"
                        "(/config/integrations/integration/matter_network_monitor)"
                        " → Konfigurieren"
                    )
                persistent_notification.async_create(
                    self.hass, message, "Matter Network Monitor", DOMAIN
                )
            targets = recipients(self.settings.get("push"))
            await asyncio.gather(
                *(self.send_batches(target, batches) for target in targets)
            )
        return result

    async def set_mode(self, node, mode):
        identity = self.identities[node]
        entry = self.config_entry
        muted = dict(entry.data.get("muted", {}))
        if mode == "on":
            muted.pop(identity, None)
        else:
            muted[identity] = mode
        self.history[node].pop("action_token", None)
        self.hass.config_entries.async_update_entry(
            entry, data={**entry.data, "muted": muted}
        )
        await self.store.async_save(self.history)
        await self.async_request_refresh()

    async def mobile_action(self, event):
        match = match_action(event.data.get("action"), self.history)
        if match and match[0] in self.identities:
            await self.set_mode(*match)

    async def change_notifications(self, call):
        node = call.data["node_id"]
        if node not in self.identities:
            raise ValueError("Unbekanntes Matter-Gerät")
        await self.set_mode(node, call.data["mode"])

    async def send_batches(self, target, batches):
        for message, actions in batches:
            await self.send_push(target, message, actions)

    async def send_push(self, target, message, actions):
        payload = {"title": "Matter Network Monitor", "message": message}
        if actions:
            payload["data"] = {"actions": actions}
        try:
            async with asyncio.timeout(15):
                await self.hass.services.async_call(
                    "notify",
                    target,
                    payload,
                    blocking=True,
                )
        except Exception as exc:  # noqa: BLE001 - individual notification integrations can raise arbitrary errors
            LOG.warning("Push an %s fehlgeschlagen (%s)", target, type(exc).__name__)


async def async_setup_entry(hass, entry):
    if not hass.data.get(DOMAIN):
        await hass.http.async_register_static_paths(
            [
                StaticPathConfig(
                    "/matter-network-monitor/card.js",
                    str(Path(__file__).with_name("card.js")),
                    False,
                )
            ]
        )
        hass.data[DOMAIN] = True
    monitor = Monitor(hass, entry)
    entry.async_on_unload(monitor.detach)
    monitor.history = await monitor.store.async_load() or {}
    await monitor.async_config_entry_first_refresh()
    entry.runtime_data = monitor
    entry.async_on_unload(
        hass.bus.async_listen("mobile_app_notification_action", monitor.mobile_action)
    )
    async_register_admin_service(
        hass,
        DOMAIN,
        "set_notifications",
        monitor.change_notifications,
        schema=vol.Schema(
            {
                vol.Required("node_id"): str,
                vol.Required("mode"): vol.In(["on", "weak", "all"]),
            }
        ),
    )
    entry.async_on_unload(
        lambda: hass.services.async_remove(DOMAIN, "set_notifications")
    )
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass, entry):
    if not await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
        return False
    await entry.runtime_data.store.async_save(entry.runtime_data.history)
    return True


async def async_remove_entry(hass, entry):
    await Store(hass, 1, DOMAIN + "." + entry.entry_id).async_remove()
    persistent_notification.async_dismiss(hass, DOMAIN)
