const HeaterDevice = require('../HeaterDevice.js');
const Constants = require('../../../constants/Constants.js');
const PropFormat = require('../../../constants/PropFormat.js');
const PropUnit = require('../../../constants/PropUnit.js');
const PropAccess = require('../../../constants/PropAccess.js');


class XiaomiHeaterNb1 extends HeaterDevice {
  constructor(miotDevice, name, logger) {
    super(miotDevice, name, logger);
  }


  /*----------========== DEVICE INFO ==========----------*/

  getDeviceName() {
    return 'Xiaomi Smart Graphene Heater';
  }

  getMiotSpecUrl() {
    return 'https://miot-spec.org/miot-spec-v2/instance?type=urn:miot-spec-v2:device:heater:0000A01A:xiaomi-nb1:1:0000D06E';
  }


  /*----------========== CONFIG ==========----------*/

  requiresMiCloud() {
    return false;
  }


  /*----------========== METADATA ==========----------*/

  initDeviceServices() {
    this.createServiceByString('{"siid":2,"type":"urn:miot-spec-v2:service:heater:0000782E:xiaomi-nb1:1:0000D06E","description":"Heater"}');
    this.createServiceByString('{"siid":3,"type":"urn:miot-spec-v2:service:environment:0000780A:xiaomi-nb1:1:0000D06E","description":"Environment"}');
    this.createServiceByString('{"siid":4,"type":"urn:miot-spec-v2:service:fan-control:00007809:xiaomi-nb1:1:0000D06E","description":"Fan Control"}');
    this.createServiceByString('{"siid":5,"type":"urn:miot-spec-v2:service:indicator-light:00007803:xiaomi-nb1:1:0000D06E","description":"Indicator Light"}');
    this.createServiceByString('{"siid":7,"type":"urn:miot-spec-v2:service:alarm:00007804:xiaomi-nb1:1:0000D06E","description":"Alarm"}');
    this.createServiceByString('{"siid":8,"type":"urn:miot-spec-v2:service:physical-controls-locked:00007807:xiaomi-nb1:1:0000D06E","description":"Physical Controls Locked"}');
    this.createServiceByString('{"siid":9,"type":"urn:miot-spec-v2:service:delay:000078BB:xiaomi-nb1:1:0000D06E","description":"Delay"}');
    this.createServiceByString('{"siid":10,"type":"urn:xiaomi-spec:service:custom-service:00007801:xiaomi-nb1:1","description":"custom-service"}');
  }

  initDeviceProperties() {
    this.addPropertyByString('heater:on', '{"siid":2,"piid":1,"type":"urn:miot-spec-v2:property:on:00000006:xiaomi-nb1:1:0000D06E","description":"Switch Status","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('heater:fault', '{"siid":2,"piid":2,"type":"urn:miot-spec-v2:property:fault:00000009:xiaomi-nb1:1:0000D06E","description":"Device Fault","format":"uint8","access":["read","notify"],"valueList":[{"value":0,"description":"No Faults"},{"value":1,"description":"Temp Error"}]}');
    this.addPropertyByString('heater:mode', '{"siid":2,"piid":3,"type":"urn:miot-spec-v2:property:mode:00000008:xiaomi-nb1:1:0000D06E","description":"Mode","format":"uint8","access":["read","write","notify"],"valueList":[{"value":0,"description":"Constant Temperature"},{"value":1,"description":"Natural Wind"},{"value":2,"description":"Warm"},{"value":3,"description":"Heat"}]}');
    this.addPropertyByString('heater:target-temperature', '{"siid":2,"piid":5,"type":"urn:miot-spec-v2:property:target-temperature:00000021:xiaomi-nb1:1:0000D06E","description":"Target Temperature","format":"uint8","access":["read","write","notify"],"unit":"celsius","valueRange":[22,28,1]}');
    this.addPropertyByString('environment:temperature', '{"siid":3,"piid":2,"type":"urn:miot-spec-v2:property:temperature:00000020:xiaomi-nb1:1:0000D06E","description":"Temperature","format":"float","access":["read","notify"],"unit":"celsius","valueRange":[-30,100,0.1]}');
    this.addPropertyByString('fan-control:horizontal-swing', '{"siid":4,"piid":2,"type":"urn:miot-spec-v2:property:horizontal-swing:00000017:xiaomi-nb1:1:0000D06E","description":"Horizontal Swing","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('indicator-light:on', '{"siid":5,"piid":1,"type":"urn:miot-spec-v2:property:on:00000006:xiaomi-nb1:1:0000D06E","description":"Indicator Light Switch Status","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('alarm:alarm', '{"siid":7,"piid":1,"type":"urn:miot-spec-v2:property:alarm:00000012:xiaomi-nb1:1:0000D06E","description":"Alarm","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('physical-controls-locked:physical-controls-locked', '{"siid":8,"piid":1,"type":"urn:miot-spec-v2:property:physical-controls-locked:0000001D:xiaomi-nb1:1:0000D06E","description":"Physical Controls Locked","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('delay:delay', '{"siid":9,"piid":1,"type":"urn:miot-spec-v2:property:delay:0000014F:xiaomi-nb1:1:0000D06E","description":"Delay","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('delay:delay-time', '{"siid":9,"piid":2,"type":"urn:miot-spec-v2:property:delay-time:00000150:xiaomi-nb1:1:0000D06E","description":"Delay Time","format":"uint32","access":["read","write","notify"],"unit":"hours","valueRange":[1,8,1]}');
    this.addPropertyByString('delay:delay-remain-time', '{"siid":9,"piid":3,"type":"urn:miot-spec-v2:property:delay-remain-time:00000151:xiaomi-nb1:1:0000D06E","description":"Delay Remain Time","format":"uint32","access":["read","notify"],"unit":"hours","valueRange":[0,8,1]}');
    this.addPropertyByString('custom-service:country-code', '{"siid":10,"piid":1,"type":"urn:xiaomi-spec:property:country-code:00000001:xiaomi-nb1:1","description":"country-code","format":"uint32","access":["read","notify","write"],"valueList":[{"value":1,"description":"US"},{"value":2,"description":"EU"},{"value":44,"description":"UK"},{"value":66,"description":"TH"},{"value":82,"description":"KR"},{"value":86,"description":"CN"},{"value":91,"description":"IN"},{"value":886,"description":"TW"},{"value":81,"description":"JP"}]}');
  }

  initDeviceActions() {
    this.addActionByString('heater:toggle', '{"siid":2,"aiid":1,"type":"urn:miot-spec-v2:action:toggle:00002811:xiaomi-nb1:1:0000D06E","description":"Toggle","in":[],"out":[]}');
  }

  initDeviceEvents() {
    // no events defined by the spec
  }


}

module.exports = XiaomiHeaterNb1;
