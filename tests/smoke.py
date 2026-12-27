"""Start real HA with an isolated config directory and a simulated Matter transport."""

import asyncio
import pathlib
import shutil
import tempfile
from types import SimpleNamespace as NS
from unittest.mock import AsyncMock, patch

from homeassistant import bootstrap, core, loader
from matter_server.common.models import NetworkTopology, NetworkTopologyNode

DOMAIN = "matter_network_monitor"


async def run(path):
    h = core.HomeAssistant(path)
    loader.async_setup(h)
    h.config.skip_pip = True
    assert await bootstrap.async_from_config_dict(
        {
            "homeassistant": {
                "latitude": 50,
                "longitude": 7,
                "time_zone": "Europe/Berlin",
                "elevation": 1,
                "unit_system": "metric",
                "country": "DE",
            },
            "http": {"server_host": "127.0.0.1", "server_port": 18149},
        },
        h,
    )
    await h.async_start()
    graph = NetworkTopology(
        1,
        [NetworkTopologyNode("9", "matter", "thread", 9, "sleepy_end_device", True)],
        [],
    )
    node = NS(
        node_id=9,
        available=True,
        node_data=NS(attributes={"0/47/12": 75, "0/53/7": [{"8": 4, "9": 1}]}),
    )
    client = NS(
        connection=NS(connected=True),
        server_info=NS(schema_version=15, compressed_fabric_id=12),
        get_nodes=lambda: [node],
        get_network_topology=AsyncMock(return_value=graph),
        subscribe_events=lambda **kw: lambda: None,
    )
    entry = NS(entry_id="fake", runtime_data=NS(adapter=NS(matter_client=client)))
    original = h.config_entries.async_loaded_entries
    try:
        with patch.object(
            type(h.config_entries),
            "async_loaded_entries",
            lambda self, domain: [entry] if domain == "matter" else original(domain),
        ):
            flow = h.config_entries.flow
            form = await flow.async_init(DOMAIN, context={"source": "user"})
            assert form["type"] == "form", form
            result = await flow.async_configure(form["flow_id"], {})
            await h.async_block_till_done()
            e = result["result"]
            print(e.state, h.states.async_entity_ids(), flush=True)
            assert h.states.get("sensor.matter_network_health").state == "100"
            assert h.states.get("sensor.matter_link_9").state == "online"
            assert (
                h.states.get("sensor.matter_link_9").attributes["friendly_name"]
                == "Matter #9 · Matter-Verbindung"
            )
            client.get_network_topology.assert_awaited_once_with(refresh=False)
            assert h.states.get("sensor.matter_link_9").attributes["battery"] == 37
            pushes = []

            async def push(call):
                pushes.append(call.service)

            async def fail(call):
                raise RuntimeError("intentionally unavailable")

            for target in ["mobile_app_test", "mobile_app_second"]:
                h.services.async_register("notify", target, push)
            h.services.async_register("notify", "mobile_app_bad", fail)
            h.config_entries.async_update_entry(e, options={"push": "mobile_app_test"})
            options = await h.config_entries.options.async_init(e.entry_id)
            assert options["type"] == "form", options
            values = options["data_schema"]({})
            assert values["push"] == ["mobile_app_test"]
            assert options["data_schema"]({"push": []})["push"] == []
            values["push"] = ["mobile_app_test", "mobile_app_bad", "mobile_app_second"]
            values["offline"] = 2
            await h.config_entries.options.async_configure(options["flow_id"], values)
            await h.async_block_till_done()
            m = e.runtime_data
            assert m.settings["offline"] == 2
            from homeassistant.components.persistent_notification.helpers import (
                _async_get_or_create_notifications as notices,
            )

            node.available = False
            m.start = 0
            m.history["9"]["since"] = 1
            await m.async_refresh()
            assert h.states.get("binary_sensor.matter_network_problem").state == "on"
            assert "Offline" in notices(h)[DOMAIN]["message"]
            node.available = True
            await m.async_refresh()
            assert h.states.get("binary_sensor.matter_network_problem").state == "off"
            assert "Wieder online" in notices(h)[DOMAIN]["message"]
            assert h.states.get("sensor.matter_link_9").attributes["frame_error"] == 4
            assert sorted(pushes) == ["mobile_app_second"] * 2 + ["mobile_app_test"] * 2
            m.history["9"]["action_token"] = "test"
            h.bus.async_fire(
                "mobile_app_notification_action", {"action": "MNM_all_test"}
            )
            await h.async_block_till_done()
            assert e.data["muted"][m.identities["9"]] == "all"
            assert "action_token" not in m.history["9"]
            await h.services.async_call(
                DOMAIN,
                "set_notifications",
                {"node_id": "9", "mode": "on"},
                blocking=True,
            )
            assert e.data["muted"] == {}
            client.connection.connected = False
            await m.async_refresh()
            assert h.states.get("sensor.matter_network_health").state == "unavailable"
            assert "Wieder online" in notices(h)[DOMAIN]["message"]
            client.connection.connected = True
            await m.async_refresh()
            assert h.states.get("sensor.matter_network_health").state == "100"
            assert await h.config_entries.async_unload(e.entry_id)
            print("HA SMOKE OK", flush=True)
    finally:
        await h.async_stop()


with tempfile.TemporaryDirectory() as path:
    shutil.copytree("custom_components", pathlib.Path(path) / "custom_components")
    with patch("ifaddr.get_adapters", return_value=[]):
        asyncio.run(run(path))
