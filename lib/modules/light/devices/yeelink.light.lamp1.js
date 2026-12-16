const LightDevice = require('../LightDevice.js');
const Lamp1Miio = require('../Lamp1Miio.js');
const Constants = require('../../../constants/Constants.js');
const PropFormat = require('../../../constants/PropFormat.js');
const PropUnit = require('../../../constants/PropUnit.js');
const PropAccess = require('../../../constants/PropAccess.js');


class YeelinkLightLamp1 extends LightDevice {
  async initDevice(propertyChunkSize, config = {}) {
    const device = this.getMiotDevice();
    this.localMiio = config.localMiio === true && !device.shouldUseMiCloud();
    await super.initDevice(propertyChunkSize);
    if (this.localMiio) {
      device.setLocalPropertyAdapter(Lamp1Miio);
    }
  }


  /*----------========== DEVICE INFO ==========----------*/

  getDeviceName() {
    return 'Xiaomi Mi Desk Lamp';
  }

  getMiotSpecUrl() {
    return 'https://miot-spec.org/miot-spec-v2/instance?type=urn:miot-spec-v2:device:light:0000A001:yeelight-lamp1:1';
  }


  /*----------========== CONFIG ==========----------*/

  requiresMiCloud() {
    return !this.localMiio;
  }


  /*----------========== METADATA ==========----------*/

  initDeviceServices() {
    this.createServiceByString('{"siid":2,"type":"urn:miot-spec-v2:service:light:00007802:yeelight-lamp1:1","description":"Light"}');
    if (this.localMiio) return;
    this.createServiceByString('{"siid":3,"type":"urn:yeelight-spec:service:light-extension:00000001:yeelight-lamp1:1","description":"Light Extension Feature"}');
  }

  initDeviceProperties() {
    this.addPropertyByString('light:on', '{"siid":2,"piid":1,"type":"urn:miot-spec-v2:property:on:00000006:yeelight-lamp1:1","description":"Switch Status","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('light:brightness', '{"siid":2,"piid":2,"type":"urn:miot-spec-v2:property:brightness:0000000D:yeelight-lamp1:1","description":"Brightness","format":"uint8","access":["read","write","notify"],"unit":"percentage","valueRange":[1,100,1]}');
    this.addPropertyByString('light:color-temperature', '{"siid":2,"piid":3,"type":"urn:miot-spec-v2:property:color-temperature:0000000F:yeelight-lamp1:1","description":"Color Temperature","format":"uint32","access":["read","write","notify"],"unit":"kelvin","valueRange":[2700,6500,1]}');
    if (this.localMiio) return;
    this.addPropertyByString('light:mode', '{"siid":2,"piid":4,"type":"urn:miot-spec-v2:property:mode:00000008:yeelink-lamp1:1","description":"Mode","format":"uint8","access":["write"],"valueList":[{"value":0,"description":"Reading"},{"value":1,"description":"Computer"},{"value":2,"description":"Night Reading"},{"value":3,"description":"Anti-blue"},{"value":4,"description":"Effective Work"},{"value":5,"description":"Candle"},{"value":6,"description":"Twinkle"}]}');
    this.addPropertyByString('light-extension:brightness-delta', '{"siid":3,"piid":1,"type":"urn:yeelight-spec:property:brightness-delta:00000002:yeelight-lamp1:1","description":"Adjust brightness","format":"int8","access":["write"],"unit":"percentage","valueRange":[-100,100,1]}');
    this.addPropertyByString('light-extension:ct-delta', '{"siid":3,"piid":2,"type":"urn:yeelight-spec:property:ct-delta:00000003:yeelight-lamp1:1","description":"Adjust Color Temperature","format":"int8","access":["write"],"unit":"percentage","valueRange":[-100,100,1]}');
    this.addPropertyByString('light-extension:ct-adjust-alexa', '{"siid":3,"piid":3,"type":"urn:yeelight-spec:property:ct-adjust-alexa:00000004:yeelight-lamp1:1","description":"Alexa Adjust Color Temperature","format":"uint8","access":["write"],"valueList":[{"value":1,"description":"Increase"},{"value":2,"description":"Decrease"}]}');
  }

  initDeviceActions() {
    if (this.localMiio) return;
    this.addActionByString('light:toggle', '{"siid":2,"aiid":1,"type":"urn:miot-spec-v2:action:toggle:00002811:yeelight-lamp1:1","description":"Toggle","in":[],"out":[]}');
  }

  initDeviceEvents() {
    //no events
  }


  /*----------========== VALUES OVERRIDES ==========----------*/


  /*----------========== PROPERTY OVERRIDES ==========----------*/


  /*----------========== ACTION OVERRIDES ==========----------*/


  /*----------========== OVERRIDES ==========----------*/


}

module.exports = YeelinkLightLamp1;
