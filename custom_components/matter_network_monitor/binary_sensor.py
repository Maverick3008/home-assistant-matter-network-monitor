from homeassistant.components.binary_sensor import (
    BinarySensorDeviceClass,
    BinarySensorEntity,
)
from homeassistant.helpers.update_coordinator import CoordinatorEntity


class Problem(CoordinatorEntity, BinarySensorEntity):
    _attr_name = "Matter · Netzwerkproblem"

    @property
    def suggested_object_id(self):
        return "matter_network_problem"

    _attr_device_class = BinarySensorDeviceClass.PROBLEM

    @property
    def is_on(self):
        return self.coordinator.data["problem"]


async def async_setup_entry(hass, entry, async_add_entities):
    entity = Problem(entry.runtime_data)
    entity._attr_unique_id = entry.entry_id + "_problem"
    async_add_entities([entity])
