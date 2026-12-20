from homeassistant.components.sensor import (
    SensorDeviceClass,
    SensorEntity,
    SensorStateClass,
)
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


LABELS = dict(
    zip(
        FIELDS,
        [
            "Matter · Netzwerkindex",
            "Matter · Geräte insgesamt",
            "Matter · Geräte offline",
            "Thread · Schwache Verbindungen",
            "Thread · Router",
            "Thread · Border Router",
            "Thread · Empfehlungen",
        ],
        strict=True,
    )
)


class Metric(CoordinatorEntity, SensorEntity):
    _unrecorded_attributes = frozenset({"trend", "links"})
    _attr_icon = "mdi:access-point-network"

    def __init__(self, c, key, node=None):
        super().__init__(c)
        self.key = key
        self.node = node
        self._attr_unique_id = f"{c.config_entry.entry_id}_{key}_{node or 'all'}"
        self._attr_name = FIELDS.get(key)
        if node:
            self._attr_translation_key = "link"
            self._attr_device_class = SensorDeviceClass.ENUM
            self._attr_options = [
                "online",
                "offline",
                "weak",
                "strong",
                "medium",
                "none",
            ]
        if key == "health":
            self._attr_native_unit_of_measurement = "%"
        if not node:
            self._attr_state_class = SensorStateClass.MEASUREMENT

    @property
    def suggested_object_id(self):
        # Keep the original entity IDs even on fresh installs and device renames.
        return f"matter_link_{self.node}" if self.node else FIELDS[self.key]

    @property
    def name(self):
        if not self.node:
            return LABELS[self.key]
        rows = self.coordinator.data["rows"]
        row = rows.get(self.node, {})
        label = row.get("name") or f"Matter #{self.node}"
        if sum(r.get("name") == label for r in rows.values()) > 1:
            area = row.get("area")
            if (
                area
                and sum(
                    r.get("name") == label and r.get("area") == area
                    for r in rows.values()
                )
                == 1
            ):
                label += f" · {area}"
            else:
                label += f" · #{self.node}"
        return label + " · Matter-Verbindung"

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
