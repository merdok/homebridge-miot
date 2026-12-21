const OutletDevice = require('../OutletDevice.js');
const LegacyChuangmiPlugMiio = require('../LegacyChuangmiPlugMiio.js');
const Constants = require('../../../constants/Constants.js');
const PropFormat = require('../../../constants/PropFormat.js');
const PropUnit = require('../../../constants/PropUnit.js');
const PropAccess = require('../../../constants/PropAccess.js');


class ChuangmiPlugHmi206 extends OutletDevice {
  constructor(miotDevice, name, logger) {
    super(miotDevice, name, logger);
    this.legacyMiio = new LegacyChuangmiPlugMiio(this);
  }


  /*----------========== DEVICE INFO ==========----------*/

  getDeviceName() {
    return 'Xiaomi Smart Plug 3680w';
  }

  getMiotSpecUrl() {
    return 'https://miot-spec.org/miot-spec-v2/instance?type=urn:miot-spec-v2:device:outlet:0000A002:chuangmi-hmi206:1';
  }


  /*----------========== CONFIG ==========----------*/

  requiresMiCloud() {
    return !this.isLegacyLocalControlEnabled();
  }
  

  /*----------========== METADATA ==========----------*/

  initDeviceServices() {
    this.createServiceByString('{"siid":2,"type":"urn:miot-spec-v2:service:switch:0000780C:chuangmi-hmi206:1","description":"Switch"}');
  }

  initDeviceProperties() {
    this.addPropertyByString('switch:on', '{"siid":2,"piid":1,"type":"urn:miot-spec-v2:property:on:00000006:chuangmi-hmi206:1","description":"Switch Status","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('switch:temperature', '{"siid":2,"piid":2,"type":"urn:miot-spec-v2:property:temperature:00000020:chuangmi-hmi206:1","description":"Temperature","format":"float","access":["read","notify"],"unit":"celsius","valueRange":[0,100,1]}');
  }

  initDeviceActions() {
   //no actions
  }

  initDeviceEvents() {
    //no events
  }


  /*----------========== VALUES OVERRIDES ==========----------*/


  /*----------========== PROPERTY OVERRIDES ==========----------*/


  /*----------========== ACTION OVERRIDES ==========----------*/


  /*----------========== OVERRIDES ==========----------*/

  startCustomPolling() {
    if (!this.isLegacyLocalControlEnabled() || this.getMiotDevice().shouldUseMiCloud()) {
      return false;
    }
    this.legacyMiio.connectAndPoll();
    return true;
  }

  stopCustomPolling() {
    this.legacyMiio.stopPolling();
  }

  async propertyPollingUnsupported() {
    if (!this.isLegacyLocalControlEnabled()) {
      return false;
    }
    return this.legacyMiio.startPolling();
  }

  deviceDisconnected() {
    this.legacyMiio.stopPolling();
    super.deviceDisconnected();
  }

  async setPropertyValue(propObj, value) {
    if (!this.isLegacyLocalControlEnabled() || this.getMiotDevice().shouldUseMiCloud()) {
      return super.setPropertyValue(propObj, value);
    }
    const prop = this.getProperty(propObj);
    if (!prop || !this.legacyMiio.handlesProperty(prop)) {
      return super.setPropertyValue(propObj, value);
    }
    const adjustedValue = prop.adjustValueToPropRange(value);
    if (adjustedValue !== value) {
      this.logger.debug(`Trying to set ${prop.getName()} property with an out of range value: ${value} Range: ${JSON.stringify(prop.getValueRange())}. Adjusting value to: ${adjustedValue}`);
    }
    if (prop.getValue() === adjustedValue) {
      this.logger.debug(`Property ${prop.getName()} seems to have already the value: ${adjustedValue}. Set not needed! Skipping...`);
      return undefined;
    }
    try {
      return await this.legacyMiio.setPropertyValue(prop, adjustedValue);
    } catch (err) {
      this.logger.debug(err);
      return undefined;
    }
  }


}

module.exports = ChuangmiPlugHmi206;
