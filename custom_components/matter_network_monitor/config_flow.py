import probatio as vol
from homeassistant import config_entries
from homeassistant.core import callback
from homeassistant.helpers import selector

from . import DOMAIN
from .engine import DEFAULT, recipients


class Flow(config_entries.ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input=None):
        if self._async_current_entries():
            return self.async_abort(reason="single_instance_allowed")
        if not self.hass.config_entries.async_loaded_entries("matter"):
            return self.async_abort(reason="no_matter")
        if user_input is None:
            return self.async_show_form(step_id="user", data_schema=vol.Schema({}))
        return self.async_create_entry(title="Matter Network Monitor", data={})

    @staticmethod
    @callback
    def async_get_options_flow(config_entry):
        return Options()


class Options(config_entries.OptionsFlowWithReload):
    async def async_step_init(self, user_input=None):
        entry = self.config_entry
        monitor = entry.runtime_data
        if user_input is not None:
            muted = dict(entry.data.get("muted", {}))
            weak = set(user_input.pop("mute_weak", []))
            all_alerts = set(user_input.pop("mute_all", []))
            for node, identity in self.devices.items():
                mode = "all" if node in all_alerts else "weak" if node in weak else "on"
                if mode == self.initial[node]:
                    continue
                if mode == "on":
                    muted.pop(identity, None)
                else:
                    muted[identity] = mode
                monitor.history.get(node, {}).pop("action_token", None)
            if muted != entry.data.get("muted", {}):
                self.hass.config_entries.async_update_entry(
                    entry, data={**entry.data, "muted": muted}
                )
                await monitor.store.async_save(monitor.history)
                await monitor.async_request_refresh()
            return self.async_create_entry(title="", data=user_input)
        cfg = DEFAULT | dict(self.config_entry.options)
        schema = {
            vol.Required(k, default=cfg[k]): vol.All(
                vol.Coerce(int), vol.Range(min=0 if k == "grace" else 1, max=1440)
            )
            for k in ("grace", "offline", "weak", "repeats", "load")
        }
        for k in ("notices", "recovery"):
            schema[vol.Required(k, default=cfg[k])] = bool
        actions = [
            s
            for s in self.hass.services.async_services().get("notify", {})
            if s.startswith("mobile_app_")
        ]
        selected = recipients(cfg.get("push"))
        choices = [
            {
                "value": key,
                "label": key.removeprefix("mobile_app_").replace("_", " ").title()
                + (" (offline)" if key not in actions else ""),
            }
            for key in sorted(set(actions) | set(selected))
        ]
        if choices:
            schema[vol.Optional("push", default=selected)] = selector.SelectSelector(
                selector.SelectSelectorConfig(
                    options=choices,
                    multiple=True,
                    mode=selector.SelectSelectorMode.LIST,
                )
            )
        self.devices = dict(monitor.identities)
        self.initial = {
            node: entry.data.get("muted", {}).get(identity, "on")
            for node, identity in self.devices.items()
        }
        devices = [
            {
                "value": node,
                "label": f"{row['name']} · {row.get('area') or '–'} (#{node})",
            }
            for node, row in monitor.data["rows"].items()
        ]
        for key, mode in (("mute_weak", "weak"), ("mute_all", "all")):
            selected = [i for i, current in self.initial.items() if current == mode]
            schema[vol.Optional(key, default=selected)] = selector.SelectSelector(
                selector.SelectSelectorConfig(options=devices, multiple=True)
            )
        return self.async_show_form(step_id="init", data_schema=vol.Schema(schema))
