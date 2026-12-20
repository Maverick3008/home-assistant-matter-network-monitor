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
        if user_input is not None:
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
        return self.async_show_form(step_id="init", data_schema=vol.Schema(schema))
