"""Read-only Matter monitor for Home Assistant."""

import asyncio
import logging
from dataclasses import asdict
from datetime import timedelta
from pathlib import Path
from time import time

from homeassistant.components import persistent_notification
from homeassistant.components.http import StaticPathConfig
from homeassistant.const import Platform
from homeassistant.helpers import (
    area_registry,
    device_registry,
    entity_registry,
    floor_registry,
)
from homeassistant.helpers.storage import Store
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .engine import DEFAULT, analyze, battery, diagnostics, recipients, trend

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
            message = "\n\n".join(result["events"])
            if self.settings["notices"]:
                persistent_notification.async_create(
                    self.hass, message, "Matter Network Monitor", DOMAIN
                )
            await asyncio.gather(
                *(
                    self.send_push(target, message)
                    for target in recipients(self.settings.get("push"))
                )
            )
        return result

    async def send_push(self, target, message):
        try:
            async with asyncio.timeout(15):
                await self.hass.services.async_call(
                    "notify",
                    target,
                    {"title": "Matter Network Monitor", "message": message},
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
