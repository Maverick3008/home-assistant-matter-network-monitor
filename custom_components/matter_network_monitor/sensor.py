from homeassistant.components.sensor import SensorEntity, SensorStateClass
from homeassistant.core import callback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

FIELDS = {
    "health": "Matter Network Health",
    "total": "Matter Devices Total",
    "offline": "Matter Devices Offline",
    "weak": "Thread Devices Weak",
    "routers": "Thread Routers",
    "borders": "Thread Border Routers",
    "suggestions": "Thread Optimization Suggestions",
}


class Metric(CoordinatorEntity, SensorEntity):
    _unrecorded_attributes = frozenset({"trend", "links"})
    _attr_icon = "mdi:access-point-network"

    def __init__(self, c, key, node=None):
        super().__init__(c)
        self.key = key
        self.node = node
        self._attr_unique_id = f"{c.config_entry.entry_id}_{key}_{node or 'all'}"
        self._attr_name = FIELDS[key] if not node else f"Matter Link {node}"
        if key == "health":
            self._attr_native_unit_of_measurement = "%"
        if not node:
            self._attr_state_class = SensorStateClass.MEASUREMENT

    @property
    def available(self):
        return super().available and (
            not self.node or self.node in self.coordinator.data["rows"]
        )

    @property
    def native_value(self):
        data = self.coordinator.data
        if not self.node:
            return data[self.key]
        r = data["rows"].get(self.node, {})
        if not r.get("online"):
            return "offline"
        return {0: "none", 1: "weak", 2: "medium", 3: "strong"}.get(
            r["quality"], "online"
        )

    @property
    def extra_state_attributes(self):
        d = self.coordinator.data
        if self.node:
            return d["rows"].get(self.node, {})
        if self.key == "health":
            return {
                k: d[k]
                for k in (
                    "total",
                    "offline",
                    "weak",
                    "routers",
                    "borders",
                    "tips",
                    "ready",
                    "map_available",
                    "trend",
                )
            } | {"links": list(d["rows"])}
        return None


async def async_setup_entry(hass, entry, async_add_entities):
    c = entry.runtime_data
    async_add_entities([Metric(c, k) for k in FIELDS])
    seen = set()

    @callback
    def add():
        new = c.data["rows"].keys() - seen
        if new:
            seen.update(new)
            async_add_entities([Metric(c, "link", i) for i in sorted(new)])

    add()
    entry.async_on_unload(c.async_add_listener(add))
