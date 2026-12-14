let Service, Characteristic;
const AbstractPropertyWrapper = require('./AbstractPropertyWrapper.js');


// One HomeKit button (stateless programmable switch) that fires when the device
// pushes a MIoT event or a property with a given value, for use as an automation
// trigger. Created from one `eventTriggers` config entry. Not a property wrapper: an
// event trigger has no property, and triggers react to pushes rather than polling.
class EventTriggerWrapper {

  // Returns a wrapper for a valid config entry, or null after logging why it was skipped.
  static fromConfig(item, index, accessoryWrapper, api) {
    const device = accessoryWrapper.getDevice();
    const logger = accessoryWrapper.getLogger();
    if (!item || typeof item !== 'object') {
      logger.warn(`=ET= Invalid event trigger ${JSON.stringify(item)}. Specify an event, or a property and a value. Skipping event trigger!`);
      return null;
    }
    const nameIsExplicit = !!item.name;
    if (item.event) {
      const event = device.getEvent(item.event);
      if (!event) {
        logger.warn(`=ET= Event ${item.event} does not exist on this device. Skipping event trigger!`);
        return null;
      }
      return new EventTriggerWrapper({ index, event, displayName: item.name || device.getEventFriendlyName(event), nameIsExplicit }, accessoryWrapper, api);
    }
    if (item.property) {
      const property = device.getProperty(item.property);
      if (!property) {
        logger.warn(`=ET= Property ${item.property} does not exist on this device. Skipping event trigger!`);
        return null;
      }
      if (item.value === undefined || item.value === null || item.value === '') {
        logger.warn(`=ET= Event trigger for property ${item.property} has no value. Skipping event trigger!`);
        return null;
      }
      const value = AbstractPropertyWrapper.convertValueToPropFormat(item.value, property);
      const displayName = item.name || `${device.getPropertyFriendlyName(property)} ${item.value}`;
      return new EventTriggerWrapper({ index, property, value, displayName, nameIsExplicit }, accessoryWrapper, api);
    }
    logger.warn(`=ET= Event trigger ${JSON.stringify(item)} has neither an event nor a property. Skipping event trigger!`);
    return null;
  }

  constructor({ index, event = null, property = null, value, displayName, nameIsExplicit = false }, accessoryWrapper, api) {
    Service = api.hap.Service;
    Characteristic = api.hap.Characteristic;

    this.index = index;
    this.event = event;
    this.property = property;
    this.value = value;
    this.displayName = displayName;
    this.nameIsExplicit = nameIsExplicit;
    this.accessoryWrapper = accessoryWrapper;
    this.service = null;
  }

  getDisplayName() {
    return this.displayName;
  }

  getService() {
    return this.service;
  }

  // labelIndex: position among the accessory's buttons (ServiceLabelIndex, from 1)
  initService(labelIndex) {
    const accessoryWrapper = this.accessoryWrapper;
    this.service = new Service.StatelessProgrammableSwitch(accessoryWrapper.sanitizeName(this.displayName, this.nameIsExplicit), `eventTriggerService${this.index}`);
    accessoryWrapper.setServiceConfiguredName(this.service, this.displayName, this.nameIsExplicit);
    this.service.getCharacteristic(Characteristic.ProgrammableSwitchEvent).setProps({
      validValues: [Characteristic.ProgrammableSwitchEvent.SINGLE_PRESS]
    });
    this.service.getCharacteristic(Characteristic.ServiceLabelIndex).updateValue(labelIndex);
    accessoryWrapper.addAccessoryService(this.service);
    accessoryWrapper.getLogger().deepDebug(`=ET= Successfully created event trigger: ${this.displayName}!`);
    return this.service;
  }

  matchesEvent(event) {
    return this.event !== null && this.event === event;
  }

  // every matching push counts, also an unchanged value (the same button pressed again)
  matchesPushedValue(property, value) {
    return this.property !== null && this.property === property && this.value === value;
  }

  fire() {
    if (!this.service) return;
    this.accessoryWrapper.getLogger().debug(`=ET= Event trigger ${this.displayName} fired!`);
    this.service.getCharacteristic(Characteristic.ProgrammableSwitchEvent).updateValue(Characteristic.ProgrammableSwitchEvent.SINGLE_PRESS);
  }

}

module.exports = EventTriggerWrapper;
