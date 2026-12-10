const AirPurifierDevice = require('../AirPurifierDevice.js');
const XiaomiAirpCpa5Accessory = require('../XiaomiAirpCpa5Accessory.js');


class XiaomiAirpCpa5 extends AirPurifierDevice {
  /*----------========== DEVICE INFO ==========----------*/

  getDeviceName() {
    return 'Xiaomi Smart Pet Care Air Purifier';
  }

  getMiotSpecUrl() {
    return 'https://miot-spec.org/miot-spec-v2/instance?type=urn:miot-spec-v2:device:air-purifier:0000A007:xiaomi-cpa5:1:0000D050';
  }


  /*----------========== METADATA ==========----------*/

  initDeviceServices() {
    this.createServiceByString('{"siid":2,"type":"urn:miot-spec-v2:service:air-purifier:00007811:xiaomi-cpa5:1:0000D050","description":"Air-purifier"}');
    this.createServiceByString('{"siid":3,"type":"urn:miot-spec-v2:service:environment:0000780A:xiaomi-cpa5:1:0000D050","description":"environment"}');
    this.createServiceByString('{"siid":4,"type":"urn:miot-spec-v2:service:filter:0000780B:xiaomi-cpa5:1:0000D050","description":"filter"}');
    this.createServiceByString('{"siid":6,"type":"urn:miot-spec-v2:service:screen:00007806:xiaomi-cpa5:1:0000D050","description":"screen"}');
    this.createServiceByString('{"siid":7,"type":"urn:miot-spec-v2:service:alarm:00007804:xiaomi-cpa5:1:0000D050","description":"alarm"}');
    this.createServiceByString('{"siid":8,"type":"urn:miot-spec-v2:service:physical-controls-locked:00007807:xiaomi-cpa5:1:0000D050","description":"physical controls locked"}');
    this.createServiceByString('{"siid":9,"type":"urn:miot-spec-v2:service:air-purifier-favorite:000078B2:xiaomi-cpa5:1:0000D050","description":"air purifier favirote"}');
    this.createServiceByString('{"siid":10,"type":"urn:xiaomi-spec:service:custom-service:00007801:xiaomi-cpa5:1","description":"custom-service"}');
    this.createServiceByString('{"siid":11,"type":"urn:xiaomi-spec:service:aqi:00007802:xiaomi-cpa5:1","description":"aqi"}');
  }

  initDeviceProperties() {
    this.addPropertyByString('air-purifier:on', '{"siid":2,"piid":1,"type":"urn:miot-spec-v2:property:on:00000006:xiaomi-cpa5:1:0000D050","description":"Switch Status","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('air-purifier:fault', '{"siid":2,"piid":2,"type":"urn:miot-spec-v2:property:fault:00000009:xiaomi-cpa5:1:0000D050","description":"Device Fault","format":"uint8","access":["read","notify"],"valueList":[{"value":0,"description":"No Faults"},{"value":2,"description":"Motor Stuck"},{"value":3,"description":"PM Error"}]}');
    this.addPropertyByString('air-purifier:mode', '{"siid":2,"piid":3,"type":"urn:miot-spec-v2:property:mode:00000008:xiaomi-cpa5:1:0000D050","description":"Mode","format":"uint8","access":["read","write","notify"],"valueList":[{"value":0,"description":"Auto"},{"value":1,"description":"Sleep"},{"value":2,"description":"Favorite"}]}');
    this.addPropertyByString('environment:pm2.5-density', '{"siid":3,"piid":4,"type":"urn:miot-spec-v2:property:pm2.5-density:00000034:xiaomi-cpa5:1:0000D050","description":"PM2.5 Density","format":"uint16","access":["read","notify"],"unit":"μg/m3","valueRange":[0,600,1]}');
    this.addPropertyByString('filter:filter-life-level', '{"siid":4,"piid":1,"type":"urn:miot-spec-v2:property:filter-life-level:0000001E:xiaomi-cpa5:1:0000D050","description":"filter life level","format":"uint8","access":["read","notify"],"unit":"percentage","valueRange":[0,100,1]}');
    this.addPropertyByString('filter:filter-used-time', '{"siid":4,"piid":3,"type":"urn:miot-spec-v2:property:filter-used-time:00000048:xiaomi-cpa5:1","description":"Filter Used Time","format":"uint16","access":["read","notify"],"unit":"hours","valueRange":[0,65535,1]}');
    this.addPropertyByString('filter:filter-left-time', '{"siid":4,"piid":4,"type":"urn:miot-spec-v2:property:filter-left-time:0000001F:xiaomi-cpa5:1","description":"Filter Left Time","format":"uint16","access":["read","notify"],"unit":"days","valueRange":[0,1000,1]}');
    this.addPropertyByString('screen:brightness', '{"siid":6,"piid":2,"type":"urn:miot-spec-v2:property:brightness:0000000D:xiaomi-cpa5:1:0000D050","description":"brightness","format":"uint8","access":["read","write","notify"],"valueList":[{"value":0,"description":"Close"},{"value":1,"description":"Bright"},{"value":2,"description":"Brightness"}]}');
    this.addPropertyByString('alarm:alarm', '{"siid":7,"piid":1,"type":"urn:miot-spec-v2:property:alarm:00000012:xiaomi-cpa5:1:0000D050","description":"alarm","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('physical-controls-locked:physical-controls-locked', '{"siid":8,"piid":1,"type":"urn:miot-spec-v2:property:physical-controls-locked:0000001D:xiaomi-cpa5:1:0000D050","description":"physical controls locked","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('air-purifier-favorite:fan-level', '{"siid":9,"piid":1,"type":"urn:miot-spec-v2:property:fan-level:00000016:xiaomi-cpa5:1:0000D050","description":"fan level","format":"uint8","access":["read","write","notify"],"valueList":[{"value":0,"description":"1 2"},{"value":1,"description":"2 3"},{"value":2,"description":"3 5"},{"value":3,"description":"4 6"},{"value":4,"description":"4 7"},{"value":5,"description":"5 9"},{"value":6,"description":"8 14"},{"value":7,"description":"9 15"},{"value":8,"description":"10 17"},{"value":9,"description":"11 19"},{"value":10,"description":"12 21"},{"value":11,"description":"13 22"},{"value":12,"description":"14 24"},{"value":13,"description":"15 26"},{"value":14,"description":"16 27"}]}');
    this.addPropertyByString('custom-service:motor-speed-rpm', '{"siid":10,"piid":1,"type":"urn:xiaomi-spec:property:motor-speed-rpm:00000001:xiaomi-cpa5:1","description":"","format":"uint16","access":["read","notify"],"valueRange":[0,2500,1]}');
    this.addPropertyByString('custom-service:country-code', '{"siid":10,"piid":2,"type":"urn:xiaomi-spec:property:country-code:00000002:xiaomi-cpa5:1","description":"","format":"uint16","access":["read","notify","write"],"valueList":[{"value":17230,"description":"CN"},{"value":17749,"description":"EU"},{"value":21576,"description":"TH"},{"value":19024,"description":"JP"},{"value":21843,"description":"US"},{"value":19282,"description":"KR"},{"value":21591,"description":"TW"},{"value":18766,"description":"IN"}]}');
    this.addPropertyByString('custom-service:filter-used-time-dbg', '{"siid":10,"piid":4,"type":"urn:xiaomi-spec:property:filter-used-time-dbg:00000004:xiaomi-cpa5:1","description":"","format":"uint16","access":["write"],"unit":"hours","valueRange":[0,7000,1]}');
    this.addPropertyByString('aqi:agi-updata-heartbeat', '{"siid":11,"piid":1,"type":"urn:xiaomi-spec:property:agi-updata-heartbeat:00000001:xiaomi-cpa5:1","description":"","format":"uint16","access":["read","notify","write"],"valueRange":[0,65535,1]}');
  }

  initDeviceActions() {
    this.addActionByString('air-purifier:toggle', '{"siid":2,"aiid":1,"type":"urn:miot-spec-v2:action:toggle:00002811:xiaomi-cpa5:1:0000D050","description":"toggle","in":[],"out":[]}');
    this.addActionByString('filter:reset-filter-life', '{"siid":4,"aiid":1,"type":"urn:miot-spec-v2:action:reset-filter-life:00002803:xiaomi-cpa5:1:0000D050","description":"reset filter life","in":[],"out":[]}');
    this.addActionByString('custom-service:toggle-mode', '{"siid":10,"aiid":1,"type":"urn:xiaomi-spec:action:toggle-mode:00002801:xiaomi-cpa5:1","description":"toggle-mode","in":[],"out":[]}');
  }

  initDeviceEvents() {
    this.addEventByString('physical-controls-locked:child-lock-trigger', '{"siid":8,"eiid":1,"type":"urn:miot-spec-v2:event:child-lock-trigger:0000509D:xiaomi-cpa5:1:0000D050","description":"child-lock-trigger","arguments":[]}');
    this.addEventByString('custom-service:fault-motor-stuck', '{"siid":10,"eiid":1,"type":"urn:xiaomi-spec:event:fault-motor-stuck:00005001:xiaomi-cpa5:1","description":"fault-motor-stuck","arguments":[]}');
    this.addEventByString('custom-service:filter-exhausted', '{"siid":10,"eiid":2,"type":"urn:xiaomi-spec:event:filter-exhausted:00005002:xiaomi-cpa5:1","description":"filter-exhausted","arguments":[]}');
    this.addEventByString('custom-service:pet-lock', '{"siid":10,"eiid":4,"type":"urn:xiaomi-spec:event:pet-lock:00005004:xiaomi-cpa5:1","description":"pet-lock","arguments":[]}');
  }


  /*----------========== ACCESSORY ==========----------*/

  initDeviceAccessory(uuid, config, api, cachedDeviceInfo) {
    this.logger.info('Initializing accessory!');
    this.accessoryWrapper = new XiaomiAirpCpa5Accessory(this.getName(), this, uuid, config, api, this.logger);
    if (this.accessoryWrapper) {
      this.updateAccessoryInformationService(cachedDeviceInfo);
      this.logger.info('Accessory successfully initialized!');
    } else {
      this.logger.error('Something went wrong. Could not initialize accessory!');
    }
  }
}

module.exports = XiaomiAirpCpa5;
