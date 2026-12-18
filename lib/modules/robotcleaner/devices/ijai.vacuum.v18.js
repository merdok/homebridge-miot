const RobotCleanerDevice = require('../RobotCleanerDevice.js');
const Constants = require('../../../constants/Constants.js');
const PropFormat = require('../../../constants/PropFormat.js');
const PropUnit = require('../../../constants/PropUnit.js');
const PropAccess = require('../../../constants/PropAccess.js');
const { batteryChargeLevel, batteryPercentToMatter } = require('../RobotCleanerMatterUtils.js');
const getV18MatterCleaningPresets = require('./ijai-v18-matter-presets.js');
const { getIjaiRooms } = require('./IjaiCloudRooms.js');
const Transport = require('../../../constants/Transport.js');

class IjaiVacuumV18 extends RobotCleanerDevice {
  constructor(miotDevice, name, logger) {
    super(miotDevice, name, logger);
  }

  /*----------========== DEVICE INFO ==========----------*/

  getDeviceName() {
    return 'Mi Robot Vacuum S20';
  }

  getMiotSpecUrl() {
    return 'https://miot-spec.org/miot-spec-v2/instance?type=urn:miot-spec-v2:device:vacuum:0000A006:ijai-v18:1';
  }

  /*----------========== CONFIG ==========----------*/

  requiresMiCloud() {
    return true;
  }

  /*----------========== METADATA ==========----------*/

  initDeviceServices() {
    this.createServiceByString('{"siid":2,"type":"urn:miot-spec-v2:service:vacuum:00007810:ijai-v18:1","description":"Robot Cleaner"}');
    this.createServiceByString('{"siid":3,"type":"urn:miot-spec-v2:service:battery:00007805:ijai-v18:1","description":"Battery"}');
    this.createServiceByString('{"siid":4,"type":"urn:miot-spec-v2:service:alarm:00007804:ijai-v18:1","description":"Alarm"}');
    this.createServiceByString('{"siid":7,"type":"urn:ijai-spec:service:sweep:00007803:ijai-v18:1","description":"sweep"}');
    this.createServiceByString('{"siid":8,"type":"urn:ijai-spec:service:order:00007801:ijai-v18:1","description":"order"}');
    this.createServiceByString('{"siid":9,"type":"urn:ijai-spec:service:point-zone:00007802:ijai-v18:1","description":"point-zone"}');
    this.createServiceByString('{"siid":10,"type":"urn:ijai-spec:service:map:00007804:ijai-v18:1","description":"map"}');
    this.createServiceByString('{"siid":12,"type":"urn:ijai-spec:service:disturb:00007806:ijai-v18:1","description":"disturb"}');
    this.createServiceByString('{"siid":14,"type":"urn:ijai-spec:service:language:00007807:ijai-v18:1","description":"language"}');
  }

  initDeviceProperties() {
    this.addPropertyByString('vacuum:status', '{"siid":2,"piid":1,"type":"urn:miot-spec-v2:property:status:00000007:ijai-v18:1","description":"Status","format":"uint8","access":["read","notify"],"unit":"none","valueList":[{"value":0,"description":"Sleep"},{"value":1,"description":"Idle"},{"value":2,"description":"Paused"},{"value":3,"description":"Go Charging"},{"value":4,"description":"Charging"},{"value":5,"description":"Sweeping"},{"value":6,"description":"Sweeping and Mopping"},{"value":7,"description":"Mopping"},{"value":8,"description":"Upgrading"}]}');
    this.addPropertyByString('vacuum:fault', '{"siid":2,"piid":2,"type":"urn:miot-spec-v2:property:fault:00000009:ijai-v18:1","description":"Device Fault","format":"uint32","access":["read","notify"],"unit":"none","valueRange":[0,3000,1]}');
    this.addPropertyByString('vacuum:mode', '{"siid":2,"piid":4,"type":"urn:miot-spec-v2:property:mode:00000008:ijai-v18:1","description":"Mode","format":"uint8","access":["read","write","notify"],"unit":"none","valueList":[{"value":0,"description":"Sweep"},{"value":1,"description":"Sweep And Mop"},{"value":2,"description":"Mop"}]}');
    this.addPropertyByString('vacuum:sweep-type', '{"siid":2,"piid":8,"type":"urn:miot-spec-v2:property:sweep-type:000000D3:ijai-v18:1","description":"Sweep Type","format":"uint8","access":["read","write","notify"],"unit":"none","valueList":[{"value":0,"description":"Global"},{"value":1,"description":"Mop"},{"value":2,"description":"Edge"},{"value":3,"description":"Area"},{"value":4,"description":"Point"},{"value":5,"description":"Remote"},{"value":6,"description":"Explore"},{"value":7,"description":"Room"},{"value":8,"description":"Floor"}]}');
    this.addPropertyByString('vacuum:on', '{"siid":2,"piid":9,"type":"urn:miot-spec-v2:property:on:00000006:ijai-v18:1","description":"Switch Status","format":"string","access":["read","write","notify"],"unit":"none"}');
    this.addPropertyByString('vacuum:room-ids', '{"siid":2,"piid":10,"type":"urn:miot-spec-v2:property:room-ids:00000073:ijai-v18:1","description":"Room IDs","format":"string","access":[]}');
    this.addPropertyByString('battery:battery-level', '{"siid":3,"piid":1,"type":"urn:miot-spec-v2:property:battery-level:00000014:ijai-v18:1","description":"Battery Level","format":"int8","access":["read","notify"],"unit":"percentage","valueRange":[-1,100,1]}');
    this.addPropertyByString('alarm:alarm', '{"siid":4,"piid":1,"type":"urn:miot-spec-v2:property:alarm:00000012:ijai-v18:1","description":"Alarm","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('alarm:volume', '{"siid":4,"piid":2,"type":"urn:miot-spec-v2:property:volume:00000013:ijai-v18:1","description":"Volume","format":"uint8","access":["read","write","notify"],"unit":"percentage","valueRange":[0,10,1]}');
    this.addPropertyByString('sweep:repeat-state', '{"siid":7,"piid":1,"type":"urn:ijai-spec:property:repeat-state:00000001:ijai-v18:1","description":"repeat-state","format":"uint8","access":["read","notify","write"],"valueList":[{"value":0,"description":"Close"},{"value":1,"description":"Open"}]}');
    this.addPropertyByString('sweep:door-state', '{"siid":7,"piid":3,"type":"urn:ijai-spec:property:door-state:00000003:ijai-v18:1","description":"door-state","format":"uint8","access":["read","notify"],"valueList":[{"value":0,"description":"None"},{"value":1,"description":"DustBox"},{"value":2,"description":"WaterBox"},{"value":3,"description":"TwoInOne"}]}');
    this.addPropertyByString('sweep:cloth-state', '{"siid":7,"piid":4,"type":"urn:ijai-spec:property:cloth-state:00000002:ijai-v18:1","description":"cloth-state","format":"uint8","access":["read","notify"],"valueList":[{"value":0,"description":"None"},{"value":1,"description":"Exist"}]}');
    this.addPropertyByString('sweep:suction-state', '{"siid":7,"piid":5,"type":"urn:ijai-spec:property:suction-state:00000004:ijai-v18:1","description":"suction-state","format":"uint8","access":["read","notify","write"],"valueList":[{"value":0,"description":"Slient"},{"value":1,"description":"Standard"},{"value":2,"description":"Medium"},{"value":3,"description":"Turbo"}]}');
    this.addPropertyByString('sweep:water-state', '{"siid":7,"piid":6,"type":"urn:ijai-spec:property:water-state:00000005:ijai-v18:1","description":"water-state","format":"uint8","access":["read","notify","write"],"valueList":[{"value":0,"description":"Low"},{"value":1,"description":"Mid"},{"value":2,"description":"High"}]}');
    this.addPropertyByString('sweep:mop-route', '{"siid":7,"piid":7,"type":"urn:ijai-spec:property:mop-route:00000006:ijai-v18:1","description":"mop-route","format":"uint8","access":["read","notify","write"],"valueList":[{"value":0,"description":"S"},{"value":1,"description":"Y"}]}');
    this.addPropertyByString('sweep:side-brush-life', '{"siid":7,"piid":8,"type":"urn:ijai-spec:property:side-brush-life:00000007:ijai-v18:1","description":"side-brush-life","format":"uint8","access":["read","notify"],"unit":"percentage","valueRange":[0,100,1]}');
    this.addPropertyByString('sweep:side-brush-hours', '{"siid":7,"piid":9,"type":"urn:ijai-spec:property:side-brush-hours:00000008:ijai-v18:1","description":"side-brush-hours","format":"uint8","access":["read","notify"],"unit":"hours","valueRange":[0,180,1]}');
    this.addPropertyByString('sweep:main-brush-life', '{"siid":7,"piid":10,"type":"urn:ijai-spec:property:main-brush-life:00000009:ijai-v18:1","description":"main-brush-life","format":"uint8","access":["read","notify"],"unit":"percentage","valueRange":[0,100,1]}');
    this.addPropertyByString('sweep:main-brush-hours', '{"siid":7,"piid":11,"type":"urn:ijai-spec:property:main-brush-hours:0000000a:ijai-v18:1","description":"main-brush-hours","format":"uint16","access":["read","notify"],"unit":"hours","valueRange":[0,360,1]}');
    this.addPropertyByString('sweep:hypa-life', '{"siid":7,"piid":12,"type":"urn:ijai-spec:property:hypa-life:0000000b:ijai-v18:1","description":"hypa-life","format":"uint8","access":["read","notify"],"unit":"percentage","valueRange":[0,100,1]}');
    this.addPropertyByString('sweep:hypa-hours', '{"siid":7,"piid":13,"type":"urn:ijai-spec:property:hypa-hours:0000000c:ijai-v18:1","description":"hypa-hours","format":"uint8","access":["read","notify"],"unit":"hours","valueRange":[0,180,1]}');
    this.addPropertyByString('sweep:mop-life', '{"siid":7,"piid":14,"type":"urn:ijai-spec:property:mop-life:0000000d:ijai-v18:1","description":"mop-life","format":"uint8","access":["read","notify"],"unit":"percentage","valueRange":[0,100,1]}');
    this.addPropertyByString('sweep:mop-hours', '{"siid":7,"piid":15,"type":"urn:ijai-spec:property:mop-hours:0000000e:ijai-v18:1","description":"mop-hours","format":"uint8","access":["read","notify"],"unit":"hours","valueRange":[0,180,1]}');
    this.addPropertyByString('sweep:direction', '{"siid":7,"piid":16,"type":"urn:ijai-spec:property:direction:0000000f:ijai-v18:1","description":"direction","format":"uint8","access":["write"],"valueList":[{"value":1,"description":"Forward"},{"value":2,"description":"Left"},{"value":3,"description":"Right"},{"value":4,"description":"Back"},{"value":5,"description":"Stop"},{"value":10,"description":"Exit"}]}');
    this.addPropertyByString('sweep:consumable-index', '{"siid":7,"piid":17,"type":"urn:ijai-spec:property:consumable-index:00000010:ijai-v18:1","description":"consumable-index","format":"uint8","access":[],"valueList":[{"value":1,"description":"Main"},{"value":2,"description":"Side"},{"value":3,"description":"Hypa"},{"value":4,"description":"Cloth"}]}');
    this.addPropertyByString('sweep:time-zone', '{"siid":7,"piid":20,"type":"urn:ijai-spec:property:time-zone:00000013:ijai-v18:1","description":"time-zone","format":"int32","access":["read","notify","write"],"valueRange":[-99999,99999,1]}');
    this.addPropertyByString('sweep:cur-lang', '{"siid":7,"piid":21,"type":"urn:ijai-spec:property:cur-lang:00000011:ijai-v18:1","description":"cur-lang","format":"string","access":["read","notify","write"]}');
    this.addPropertyByString('sweep:cleaning-time', '{"siid":7,"piid":22,"type":"urn:ijai-spec:property:cleaning-time:00000012:ijai-v18:1","description":"cleaning-time","format":"uint32","access":["read","notify"],"valueRange":[0,360,1]}');
    this.addPropertyByString('sweep:cleaning-area', '{"siid":7,"piid":23,"type":"urn:ijai-spec:property:cleaning-area:00000014:ijai-v18:1","description":"cleaning-area","format":"uint32","access":["read","notify"],"valueRange":[0,1200,1]}');
    this.addPropertyByString('sweep:clean-room-ids', '{"siid":7,"piid":24,"type":"urn:ijai-spec:property:clean-room-ids:00000015:ijai-v18:1","description":"clean-room-ids","format":"string","access":[]}');
    this.addPropertyByString('sweep:clean-room-mode', '{"siid":7,"piid":25,"type":"urn:ijai-spec:property:clean-room-mode:00000016:ijai-v18:1","description":"clean-room-mode","format":"uint8","access":[],"valueList":[{"value":0,"description":"Global"},{"value":1,"description":"Edge"}]}');
    this.addPropertyByString('sweep:clean-room-oper', '{"siid":7,"piid":26,"type":"urn:ijai-spec:property:clean-room-oper:00000017:ijai-v18:1","description":"clean-room-oper","format":"uint8","access":[],"valueList":[{"value":0,"description":"Stop"},{"value":1,"description":"Start"},{"value":2,"description":"Pause"},{"value":3,"description":"Fake Pause"}]}');
    this.addPropertyByString('sweep:record-start-time', '{"siid":7,"piid":27,"type":"urn:ijai-spec:property:record-start-time:00000018:ijai-v18:1","description":"record-start-time","format":"uint32","access":[],"unit":"seconds","valueRange":[0,4294967295,1]}');
    this.addPropertyByString('sweep:record-use-time', '{"siid":7,"piid":28,"type":"urn:ijai-spec:property:record-use-time:00000019:ijai-v18:1","description":"record-use-time","format":"uint32","access":[],"unit":"seconds","valueRange":[0,99999,1]}');
    this.addPropertyByString('sweep:record-clean-area', '{"siid":7,"piid":29,"type":"urn:ijai-spec:property:record-clean-area:0000001a:ijai-v18:1","description":"record-clean-area","format":"uint32","access":[],"valueRange":[0,99999,1]}');
    this.addPropertyByString('sweep:record-map-url', '{"siid":7,"piid":30,"type":"urn:ijai-spec:property:record-map-url:0000001b:ijai-v18:1","description":"record-map-url","format":"string","access":[]}');
    this.addPropertyByString('sweep:record-clean-mode', '{"siid":7,"piid":31,"type":"urn:ijai-spec:property:record-clean-mode:0000001c:ijai-v18:1","description":"record-clean-mode","format":"uint8","access":[],"valueList":[{"value":0,"description":"Auto"},{"value":1,"description":"Mopping"},{"value":2,"description":"Edge"},{"value":3,"description":"Area"},{"value":4,"description":"Point"},{"value":5,"description":"Explore"},{"value":6,"description":"Room"},{"value":7,"description":"Material"}]}');
    this.addPropertyByString('sweep:record-clean-way', '{"siid":7,"piid":32,"type":"urn:ijai-spec:property:record-clean-way:0000001d:ijai-v18:1","description":"record-clean-way","format":"uint8","access":[],"valueList":[{"value":0,"description":"Sweep"},{"value":1,"description":"Sweep Mop"},{"value":2,"description":"Mop"}]}');
    this.addPropertyByString('sweep:clean-current-map', '{"siid":7,"piid":33,"type":"urn:ijai-spec:property:clean-current-map:0000001e:ijai-v18:1","description":"clean-current-map","format":"uint32","access":[],"valueRange":[0,4294967295,1]}');
    this.addPropertyByString('sweep:clean-preference', '{"siid":7,"piid":34,"type":"urn:ijai-spec:property:clean-preference:0000001f:ijai-v18:1","description":"clean-preference","format":"string","access":[]}');
    this.addPropertyByString('sweep:dirt-recognize', '{"siid":7,"piid":35,"type":"urn:ijai-spec:property:dirt-recognize:00000020:ijai-v18:1","description":"dirt-recognize","format":"uint8","access":["read","notify","write"],"valueList":[{"value":0,"description":"Close"},{"value":1,"description":"Open"}]}');
    this.addPropertyByString('sweep:pet-recognize', '{"siid":7,"piid":36,"type":"urn:ijai-spec:property:pet-recognize:00000021:ijai-v18:1","description":"pet-recognize","format":"int8","access":["read","notify","write"],"valueList":[{"value":0,"description":"Close"},{"value":1,"description":"Open"}]}');
    this.addPropertyByString('sweep:record-task-status', '{"siid":7,"piid":37,"type":"urn:ijai-spec:property:record-task-status:00000022:ijai-v18:1","description":"record-task-status","format":"uint32","access":[],"valueList":[{"value":1,"description":"Finish"},{"value":2,"description":"App Stop"},{"value":3,"description":"Button Stop"},{"value":4,"description":"Abnormal"},{"value":5,"description":"XXX"}]}');
    this.addPropertyByString('sweep:clean-prefer-type', '{"siid":7,"piid":38,"type":"urn:ijai-spec:property:clean-prefer-type:00000023:ijai-v18:1","description":"clean-prefer-type","format":"uint8","access":[],"valueList":[{"value":0,"description":"Auto"},{"value":1,"description":"Room"},{"value":2,"description":"Material"}]}');
    this.addPropertyByString('sweep:clean-prefer-on', '{"siid":7,"piid":39,"type":"urn:ijai-spec:property:clean-prefer-on:00000024:ijai-v18:1","description":"clean-prefer-on","format":"uint8","access":[],"valueList":[{"value":0,"description":"Close"},{"value":1,"description":"Open"}]}');
    this.addPropertyByString('sweep:clean-preference-ii', '{"siid":7,"piid":40,"type":"urn:ijai-spec:property:clean-preference-ii:00000025:ijai-v18:1","description":"clean-preference-ii","format":"string","access":[]}');
    this.addPropertyByString('sweep:clean-prefer-on-ii', '{"siid":7,"piid":41,"type":"urn:ijai-spec:property:clean-prefer-on-ii:00000026:ijai-v18:1","description":"clean-prefer-on-ii","format":"uint8","access":[],"valueList":[{"value":0,"description":"Close"},{"value":1,"description":"Open"}]}');
    this.addPropertyByString('sweep:ai-recognize', '{"siid":7,"piid":42,"type":"urn:ijai-spec:property:ai-recognize:00000027:ijai-v18:1","description":"ai-recognize","format":"uint8","access":["read","notify","write"],"valueList":[{"value":0,"description":"Close"},{"value":1,"description":"Open"}]}');
    this.addPropertyByString('sweep:go-charging', '{"siid":7,"piid":43,"type":"urn:ijai-spec:property:go-charging:00000028:ijai-v18:1","description":"go-charging","format":"int8","access":[],"valueList":[{"value":0,"description":"Stop"},{"value":1,"description":"Start"}]}');
    this.addPropertyByString('sweep:carpet-booster', '{"siid":7,"piid":44,"type":"urn:ijai-spec:property:carpet-booster:00000029:ijai-v18:1","description":"carpet-booster","format":"uint8","access":["read","notify","write"],"valueList":[{"value":0,"description":"Close"},{"value":1,"description":"Open"}]}');
    this.addPropertyByString('sweep:multi-prop-vacuum', '{"siid":7,"piid":45,"type":"urn:ijai-spec:property:multi-prop-vacuum:0000002a:ijai-v18:1","description":"multi-prop-vacuum","format":"string","access":["read","notify"]}');
    this.addPropertyByString('sweep:sd', '{"siid":7,"piid":46,"type":"urn:ijai-spec:property:sd:0000002b:ijai-v18:1","description":"sd","format":"bool","access":[]}');
    this.addPropertyByString('sweep:carpet-avoid', '{"siid":7,"piid":47,"type":"urn:ijai-spec:property:carpet-avoid:0000002c:ijai-v18:1","description":"carpet-avoid","format":"uint8","access":["write"],"valueList":[{"value":0,"description":"Close"},{"value":1,"description":"Open"}]}');
    this.addPropertyByString('sweep:tank-shake', '{"siid":7,"piid":48,"type":"urn:ijai-spec:property:tank-shake:0000002d:ijai-v18:1","description":"tank-shake","format":"uint8","access":["read","notify","write"],"valueList":[{"value":0,"description":"Close"},{"value":1,"description":"Open"}]}');
    this.addPropertyByString('sweep:shake-shift', '{"siid":7,"piid":50,"type":"urn:ijai-spec:property:shake-shift:0000002f:ijai-v18:1","description":"shake-shift","format":"uint8","access":["read","notify","write"],"valueList":[{"value":1,"description":"Low"},{"value":2,"description":"Mid"},{"value":3,"description":"High"}]}');
    this.addPropertyByString('sweep:map-encrypt', '{"siid":7,"piid":55,"type":"urn:ijai-spec:property:map-encrypt:00000030:ijai-v18:1","description":"map-encrypt","format":"uint8","access":["read","notify"],"valueList":[{"value":0,"description":"Close"},{"value":1,"description":"Open"}]}');
    this.addPropertyByString('order:order-id', '{"siid":8,"piid":1,"type":"urn:ijai-spec:property:order-id:00000001:ijai-v18:1","description":"order-id","format":"int64","access":["write"],"valueRange":[0,7258089600000,1]}');
    this.addPropertyByString('order:enable', '{"siid":8,"piid":2,"type":"urn:ijai-spec:property:enable:00000002:ijai-v18:1","description":"enable","format":"uint8","access":["write"],"valueList":[{"value":0,"description":"Disable"},{"value":1,"description":"Enable"}]}');
    this.addPropertyByString('order:day', '{"siid":8,"piid":3,"type":"urn:ijai-spec:property:day:00000003:ijai-v18:1","description":"day","format":"uint8","access":["write"],"valueRange":[0,255,1]}');
    this.addPropertyByString('order:hour', '{"siid":8,"piid":4,"type":"urn:ijai-spec:property:hour:00000004:ijai-v18:1","description":"hour","format":"uint8","access":["write"],"valueRange":[0,23,1]}');
    this.addPropertyByString('order:minute', '{"siid":8,"piid":5,"type":"urn:ijai-spec:property:minute:00000005:ijai-v18:1","description":"minute","format":"uint8","access":["write"],"valueRange":[0,59,1]}');
    this.addPropertyByString('order:repeat', '{"siid":8,"piid":6,"type":"urn:ijai-spec:property:repeat:00000006:ijai-v18:1","description":"repeat","format":"uint8","access":["write"],"valueList":[{"value":0,"description":"Disable"},{"value":1,"description":"Enable"}]}');
    this.addPropertyByString('order:clean-way', '{"siid":8,"piid":7,"type":"urn:ijai-spec:property:clean-way:00000007:ijai-v18:1","description":"clean-way","format":"uint8","access":["write"],"valueList":[{"value":0,"description":"Sweep"},{"value":1,"description":"Sweep Mop"},{"value":2,"description":"Mop"}]}');
    this.addPropertyByString('order:suction', '{"siid":8,"piid":8,"type":"urn:ijai-spec:property:suction:00000008:ijai-v18:1","description":"suction","format":"uint8","access":["write"],"valueList":[{"value":0,"description":"Slient"},{"value":1,"description":"Normal"},{"value":2,"description":"Medium"},{"value":3,"description":"Turbo"}]}');
    this.addPropertyByString('order:water', '{"siid":8,"piid":9,"type":"urn:ijai-spec:property:water:00000009:ijai-v18:1","description":"water","format":"uint8","access":["write"],"valueList":[{"value":0,"description":"Low"},{"value":1,"description":"Mid"},{"value":2,"description":"High"}]}');
    this.addPropertyByString('order:twice-clean', '{"siid":8,"piid":10,"type":"urn:ijai-spec:property:twice-clean:0000000a:ijai-v18:1","description":"twice-clean","format":"uint8","access":["write"],"valueList":[{"value":0,"description":"Disable"},{"value":1,"description":"Enable"}]}');
    this.addPropertyByString('order:mapid', '{"siid":8,"piid":11,"type":"urn:ijai-spec:property:mapid:0000000b:ijai-v18:1","description":"mapid","format":"uint32","access":["write"],"valueRange":[0,4294967295,1]}');
    this.addPropertyByString('order:room-count', '{"siid":8,"piid":12,"type":"urn:ijai-spec:property:room-count:0000000c:ijai-v18:1","description":"room-count","format":"uint8","access":["write"],"valueRange":[0,64,1]}');
    this.addPropertyByString('order:room-data', '{"siid":8,"piid":13,"type":"urn:ijai-spec:property:room-data:0000000d:ijai-v18:1","description":"room-data","format":"string","access":["write"]}');
    this.addPropertyByString('order:time-zone', '{"siid":8,"piid":14,"type":"urn:ijai-spec:property:time-zone:0000000e:ijai-v18:1","description":"time-zone","format":"int32","access":["write"],"valueRange":[-43200,43200,1]}');
    this.addPropertyByString('order:orderdata', '{"siid":8,"piid":15,"type":"urn:ijai-spec:property:orderdata:0000000f:ijai-v18:1","description":"orderdata","format":"string","access":[]}');
    this.addPropertyByString('order:room-preference', '{"siid":8,"piid":16,"type":"urn:ijai-spec:property:room-preference:00000010:ijai-v18:1","description":"room-preference","format":"string","access":[]}');
    this.addPropertyByString('order:prefer-type', '{"siid":8,"piid":17,"type":"urn:ijai-spec:property:prefer-type:00000011:ijai-v18:1","description":"prefer-type","format":"uint8","access":[],"valueList":[{"value":0,"description":"Empty"},{"value":1,"description":"Room"},{"value":2,"description":"Material"}]}');
    this.addPropertyByString('order:all-enable-count', '{"siid":8,"piid":18,"type":"urn:ijai-spec:property:all-enable-count:00000012:ijai-v18:1","description":"all-enable-count","format":"string","access":["read","notify"]}');
    this.addPropertyByString('order:is-global', '{"siid":8,"piid":19,"type":"urn:ijai-spec:property:is-global:00000013:ijai-v18:1","description":"is-global","format":"uint8","access":[],"valueList":[{"value":0,"description":"Area"},{"value":1,"description":"Global"}]}');
    this.addPropertyByString('order:now-order-count', '{"siid":8,"piid":20,"type":"urn:ijai-spec:property:now-order-count:00000014:ijai-v18:1","description":"now-order-count","format":"uint8","access":[],"valueRange":[0,10,1]}');
    this.addPropertyByString('point-zone:zone-points', '{"siid":9,"piid":2,"type":"urn:ijai-spec:property:zone-points:00000002:ijai-v18:1","description":"zone-points","format":"string","access":["write"]}');
    this.addPropertyByString('point-zone:restrict-points', '{"siid":9,"piid":3,"type":"urn:ijai-spec:property:restrict-points:00000001:ijai-v18:1","description":"restrict-points","format":"string","access":["write"]}');
    this.addPropertyByString('point-zone:pause-type', '{"siid":9,"piid":4,"type":"urn:ijai-spec:property:pause-type:00000003:ijai-v18:1","description":"pause-type","format":"uint8","access":[],"valueList":[{"value":0,"description":"Pause"},{"value":1,"description":"Fake Pause"}]}');
    this.addPropertyByString('point-zone:target-point', '{"siid":9,"piid":5,"type":"urn:ijai-spec:property:target-point:00000004:ijai-v18:1","description":"target-point","format":"string","access":["read","notify","write"]}');
    this.addPropertyByString('point-zone:beauty-point', '{"siid":9,"piid":6,"type":"urn:ijai-spec:property:beauty-point:00000005:ijai-v18:1","description":"beauty-point","format":"string","access":[]}');
    this.addPropertyByString('point-zone:map-id', '{"siid":9,"piid":7,"type":"urn:ijai-spec:property:map-id:00000006:ijai-v18:1","description":"map-id","format":"uint32","access":[],"valueRange":[0,4294967295,1]}');
    this.addPropertyByString('point-zone:map-type', '{"siid":9,"piid":8,"type":"urn:ijai-spec:property:map-type:00000007:ijai-v18:1","description":"map-type","format":"uint8","access":[],"valueList":[{"value":0,"description":"0"},{"value":1,"description":"1"},{"value":2,"description":"2"},{"value":3,"description":"3"}]}');
    this.addPropertyByString('point-zone:timestamp', '{"siid":9,"piid":9,"type":"urn:ijai-spec:property:timestamp:00000008:ijai-v18:1","description":"timestamp","format":"uint32","access":[],"valueRange":[0,4294967295,1]}');
    this.addPropertyByString('map:remember-state', '{"siid":10,"piid":1,"type":"urn:ijai-spec:property:remember-state:00000001:ijai-v18:1","description":"remember-state","format":"uint8","access":["read","notify","write"],"valueList":[{"value":0,"description":"Close"},{"value":1,"description":"Open"}]}');
    this.addPropertyByString('map:cur-map-id', '{"siid":10,"piid":2,"type":"urn:ijai-spec:property:cur-map-id:00000002:ijai-v18:1","description":"cur-map-id","format":"uint32","access":["read","notify"],"valueRange":[0,4294967295,1]}');
    this.addPropertyByString('map:map-num', '{"siid":10,"piid":3,"type":"urn:ijai-spec:property:map-num:00000003:ijai-v18:1","description":"map-num","format":"uint8","access":["read","notify"],"valueRange":[0,5,1]}');
    this.addPropertyByString('map:map-list', '{"siid":10,"piid":4,"type":"urn:ijai-spec:property:map-list:00000004:ijai-v18:1","description":"map-list","format":"string","access":[]}');
    this.addPropertyByString('map:cur-cleaning-path', '{"siid":10,"piid":5,"type":"urn:ijai-spec:property:cur-cleaning-path:00000005:ijai-v18:1","description":"cur-cleaning-path","format":"string","access":["read","notify"]}');
    this.addPropertyByString('map:upload-id', '{"siid":10,"piid":6,"type":"urn:ijai-spec:property:upload-id:00000006:ijai-v18:1","description":"upload-id","format":"uint32","access":[],"valueRange":[0,4294967295,1]}');
    this.addPropertyByString('map:upload-type', '{"siid":10,"piid":7,"type":"urn:ijai-spec:property:upload-type:00000007:ijai-v18:1","description":"upload-type","format":"uint8","access":[],"valueList":[{"value":0,"description":"Realtime"},{"value":1,"description":"Point"},{"value":2,"description":"Area"},{"value":3,"description":"Memory"}]}');
    this.addPropertyByString('map:map-name', '{"siid":10,"piid":8,"type":"urn:ijai-spec:property:map-name:00000008:ijai-v18:1","description":"map-name","format":"string","access":[]}');
    this.addPropertyByString('map:room-id', '{"siid":10,"piid":9,"type":"urn:ijai-spec:property:room-id:00000009:ijai-v18:1","description":"room-id","format":"uint8","access":[],"valueRange":[0,255,1]}');
    this.addPropertyByString('map:room-name', '{"siid":10,"piid":10,"type":"urn:ijai-spec:property:room-name:0000000a:ijai-v18:1","description":"room-name","format":"string","access":[]}');
    this.addPropertyByString('map:arrange-room-ids', '{"siid":10,"piid":11,"type":"urn:ijai-spec:property:arrange-room-ids:0000000b:ijai-v18:1","description":"arrange-room-ids","format":"string","access":[]}');
    this.addPropertyByString('map:split-points', '{"siid":10,"piid":12,"type":"urn:ijai-spec:property:split-points:0000000c:ijai-v18:1","description":"split-points","format":"string","access":[]}');
    this.addPropertyByString('map:lang', '{"siid":10,"piid":13,"type":"urn:ijai-spec:property:lang:0000000d:ijai-v18:1","description":"lang","format":"string","access":[]}');
    this.addPropertyByString('map:build-map', '{"siid":10,"piid":14,"type":"urn:ijai-spec:property:build-map:0000000e:ijai-v18:1","description":"build-map","format":"uint8","access":["read","notify"],"valueList":[{"value":0,"description":"None"},{"value":1,"description":"Build"},{"value":2,"description":"Clean"}]}');
    this.addPropertyByString('map:start-cleaning-point', '{"siid":10,"piid":15,"type":"urn:ijai-spec:property:start-cleaning-point:0000000f:ijai-v18:1","description":"start-cleaning-point","format":"uint32","access":[],"valueRange":[0,4294967295,1]}');
    this.addPropertyByString('map:end-cleaning-point', '{"siid":10,"piid":16,"type":"urn:ijai-spec:property:end-cleaning-point:00000010:ijai-v18:1","description":"end-cleaning-point","format":"uint32","access":[],"valueRange":[0,4294967295,1]}');
    this.addPropertyByString('map:room-id-name-list', '{"siid":10,"piid":17,"type":"urn:ijai-spec:property:room-id-name-list:00000011:ijai-v18:1","description":"room-id-name-list","format":"string","access":[]}');
    this.addPropertyByString('map:timestamp', '{"siid":10,"piid":18,"type":"urn:ijai-spec:property:timestamp:00000012:ijai-v18:1","description":"timestamp","format":"uint32","access":[],"valueRange":[0,4294967295,1]}');
    this.addPropertyByString('map:has-new-map', '{"siid":10,"piid":19,"type":"urn:ijai-spec:property:has-new-map:00000013:ijai-v18:1","description":"has-new-map","format":"uint8","access":["read","notify"],"valueList":[{"value":0,"description":"Without Map To Save"},{"value":1,"description":"Wait To Rename Map"}]}');
    this.addPropertyByString('map:test-for-upload-map', '{"siid":10,"piid":20,"type":"urn:ijai-spec:property:test-for-upload-map:00000014:ijai-v18:1","description":"test-for-upload-map","format":"uint8","access":[],"valueList":[{"value":0,"description":"RealMap"},{"value":1,"description":"MemoryMap"}]}');
    this.addPropertyByString('map:renew-map', '{"siid":10,"piid":21,"type":"urn:ijai-spec:property:renew-map:00000015:ijai-v18:1","description":"renew-map","format":"uint8","access":[],"valueList":[{"value":0,"description":"False"},{"value":1,"description":"True"}]}');
    this.addPropertyByString('map:mijia-room-list', '{"siid":10,"piid":22,"type":"urn:ijai-spec:property:mijia-room-list:00000016:ijai-v18:1","description":"mijia-room-list","format":"string","access":[]}');
    this.addPropertyByString('disturb:dnd-enable', '{"siid":12,"piid":1,"type":"urn:ijai-spec:property:dnd-enable:00000001:ijai-v18:1","description":"dnd-enable","format":"uint8","access":["read","notify"],"valueList":[{"value":0,"description":"Close"},{"value":1,"description":"Open"}]}');
    this.addPropertyByString('disturb:dnd-start-hour', '{"siid":12,"piid":2,"type":"urn:ijai-spec:property:dnd-start-hour:00000002:ijai-v18:1","description":"dnd-start-hour","format":"uint8","access":["read","notify"],"unit":"hours","valueRange":[0,23,1]}');
    this.addPropertyByString('disturb:dnd-start-minute', '{"siid":12,"piid":3,"type":"urn:ijai-spec:property:dnd-start-minute:00000003:ijai-v18:1","description":"dnd-start-minute","format":"uint8","access":["read","notify"],"unit":"minutes","valueRange":[0,59,1]}');
    this.addPropertyByString('disturb:dnd-end-hour', '{"siid":12,"piid":4,"type":"urn:ijai-spec:property:dnd-end-hour:00000004:ijai-v18:1","description":"dnd-end-hour","format":"uint8","access":["read","notify"],"unit":"hours","valueRange":[0,23,1]}');
    this.addPropertyByString('disturb:dnd-end-minute', '{"siid":12,"piid":5,"type":"urn:ijai-spec:property:dnd-end-minute:00000005:ijai-v18:1","description":"dnd-end-minute","format":"uint8","access":["read","notify"],"unit":"minutes","valueRange":[0,59,1]}');
    this.addPropertyByString('disturb:dnd-timezone', '{"siid":12,"piid":6,"type":"urn:ijai-spec:property:dnd-timezone:00000006:ijai-v18:1","description":"dnd-timezone","format":"int32","access":[],"valueRange":[-99999,99999,1]}');
    this.addPropertyByString('disturb:multi-prop-dnd', '{"siid":12,"piid":7,"type":"urn:ijai-spec:property:multi-prop-dnd:00000007:ijai-v18:1","description":"multi-prop-dnd","format":"string","access":["read","notify"]}');
    this.addPropertyByString('language:target-voice', '{"siid":14,"piid":1,"type":"urn:ijai-spec:property:target-voice:00000001:ijai-v18:1","description":"target-voice","format":"string","access":[]}');
    this.addPropertyByString('language:cur-voice', '{"siid":14,"piid":2,"type":"urn:ijai-spec:property:cur-voice:00000002:ijai-v18:1","description":"cur-voice","format":"string","access":[]}');
    this.addPropertyByString('language:download-status', '{"siid":14,"piid":3,"type":"urn:ijai-spec:property:download-status:00000003:ijai-v18:1","description":"download-status","format":"uint8","access":[],"valueRange":[0,22,1]}');
    this.addPropertyByString('language:download-progress', '{"siid":14,"piid":4,"type":"urn:ijai-spec:property:download-progress:00000004:ijai-v18:1","description":"download-progress","format":"uint8","access":[],"valueRange":[0,100,1]}');
    this.addPropertyByString('language:voice-url', '{"siid":14,"piid":5,"type":"urn:ijai-spec:property:voice-url:00000005:ijai-v18:1","description":"voice-url","format":"string","access":[]}');
    this.addPropertyByString('language:voice-mdfive', '{"siid":14,"piid":6,"type":"urn:ijai-spec:property:voice-mdfive:00000006:ijai-v18:1","description":"voice-mdfive","format":"string","access":[]}');
  }

  initDeviceActions() {
    this.addActionByString('vacuum:start-sweep', '{"siid":2,"aiid":1,"type":"urn:miot-spec-v2:action:start-sweep:00002804:ijai-v18:1","description":"Start Sweep","in":[],"out":[]}');
    this.addActionByString('vacuum:stop-sweeping', '{"siid":2,"aiid":2,"type":"urn:miot-spec-v2:action:stop-sweeping:00002805:ijai-v18:1","description":"Stop Sweeping","in":[],"out":[]}');
    this.addActionByString('vacuum:start-only-sweep', '{"siid":2,"aiid":3,"type":"urn:miot-spec-v2:action:start-only-sweep:0000283A:ijai-v18:1","description":"Start Only Sweep","in":[],"out":[]}');
    this.addActionByString('vacuum:start-sweep-mop', '{"siid":2,"aiid":5,"type":"urn:miot-spec-v2:action:start-sweep-mop:00002835:ijai-v18:1","description":"Start Sweep Mop","in":[],"out":[]}');
    this.addActionByString('vacuum:start-mop', '{"siid":2,"aiid":6,"type":"urn:miot-spec-v2:action:start-mop:00002834:ijai-v18:1","description":"Start Mop","in":[],"out":[]}');
    this.addActionByString('vacuum:start-room-sweep', '{"siid":2,"aiid":7,"type":"urn:miot-spec-v2:action:start-room-sweep:00002826:ijai-v18:1","description":"Start Room Sweep","in":[10],"out":[]}');
    this.addActionByString('battery:start-charge', '{"siid":3,"aiid":1,"type":"urn:miot-spec-v2:action:start-charge:00002802:ijai-v18:1","description":"Start Charge","in":[],"out":[]}');
    this.addActionByString('sweep:reset-consumable', '{"siid":7,"aiid":1,"type":"urn:ijai-spec:action:reset-consumable:00002801:ijai-v18:1","description":"reset-consumable","in":[17],"out":[]}');
    this.addActionByString('sweep:set-calibration', '{"siid":7,"aiid":2,"type":"urn:ijai-spec:action:set-calibration:00002802:ijai-v18:1","description":"set-calibration","in":[],"out":[]}');
    this.addActionByString('sweep:set-room-clean', '{"siid":7,"aiid":3,"type":"urn:ijai-spec:action:set-room-clean:00002803:ijai-v18:1","description":"set-room-clean","in":[24,25,26],"out":[]}');
    this.addActionByString('sweep:set-preference-clean', '{"siid":7,"aiid":4,"type":"urn:ijai-spec:action:set-preference-clean:00002804:ijai-v18:1","description":"set-preference-clean","in":[34,33],"out":[]}');
    this.addActionByString('sweep:get-preference-clean', '{"siid":7,"aiid":5,"type":"urn:ijai-spec:action:get-preference-clean:00002805:ijai-v18:1","description":"get-preference-clean","in":[33],"out":[34,39,40,41]}');
    this.addActionByString('sweep:set-preference-type', '{"siid":7,"aiid":6,"type":"urn:ijai-spec:action:set-preference-type:00002806:ijai-v18:1","description":"set-preference-type","in":[38],"out":[]}');
    this.addActionByString('sweep:set-go-charging', '{"siid":7,"aiid":7,"type":"urn:ijai-spec:action:set-go-charging:00002807:ijai-v18:1","description":"set-go-charging","in":[43],"out":[]}');
    this.addActionByString('sweep:erase-preference', '{"siid":7,"aiid":8,"type":"urn:ijai-spec:action:erase-preference:00002808:ijai-v18:1","description":"erase-preference","in":[24,33,38],"out":[]}');
    this.addActionByString('sweep:set-preference-ii', '{"siid":7,"aiid":9,"type":"urn:ijai-spec:action:set-preference-ii:00002809:ijai-v18:1","description":"set-preference-ii","in":[34,33],"out":[]}');
    this.addActionByString('sweep:get-preference-ii', '{"siid":7,"aiid":10,"type":"urn:ijai-spec:action:get-preference-ii:0000280a:ijai-v18:1","description":"get-preference-ii","in":[33],"out":[34,39,40,41]}');
    this.addActionByString('order:add', '{"siid":8,"aiid":1,"type":"urn:ijai-spec:action:add:00002801:ijai-v18:1","description":"add","in":[1,2,3,4,5,6,11,14,12,16],"out":[]}');
    this.addActionByString('order:del', '{"siid":8,"aiid":2,"type":"urn:ijai-spec:action:del:00002802:ijai-v18:1","description":"del","in":[1],"out":[]}');
    this.addActionByString('order:get', '{"siid":8,"aiid":3,"type":"urn:ijai-spec:action:get:00002803:ijai-v18:1","description":"get","in":[],"out":[15]}');
    this.addActionByString('order:add-ii', '{"siid":8,"aiid":4,"type":"urn:ijai-spec:action:add-ii:00002804:ijai-v18:1","description":"add-ii","in":[1,2,3,4,5,6,11,12,14,16,17,19],"out":[]}');
    this.addActionByString('order:get-map-order-count', '{"siid":8,"aiid":5,"type":"urn:ijai-spec:action:get-map-order-count:00002805:ijai-v18:1","description":"get-map-order-count","in":[11],"out":[18]}');
    this.addActionByString('order:add-iii', '{"siid":8,"aiid":6,"type":"urn:ijai-spec:action:add-iii:00002806:ijai-v18:1","description":"add-iii","in":[1,2,3,4,5,6,11,12,14,16,17,19],"out":[20]}');
    this.addActionByString('point-zone:start-point-clean', '{"siid":9,"aiid":1,"type":"urn:ijai-spec:action:start-point-clean:00002801:ijai-v18:1","description":"start-point-clean","in":[],"out":[]}');
    this.addActionByString('point-zone:pause-point-clean', '{"siid":9,"aiid":2,"type":"urn:ijai-spec:action:pause-point-clean:00002802:ijai-v18:1","description":"pause-point-clean","in":[4],"out":[]}');
    this.addActionByString('point-zone:start-zone-clean', '{"siid":9,"aiid":3,"type":"urn:ijai-spec:action:start-zone-clean:00002803:ijai-v18:1","description":"start-zone-clean","in":[],"out":[]}');
    this.addActionByString('point-zone:pause-zone-clean', '{"siid":9,"aiid":4,"type":"urn:ijai-spec:action:pause-zone-clean:00002804:ijai-v18:1","description":"pause-zone-clean","in":[4],"out":[]}');
    this.addActionByString('point-zone:set-beauty-wall', '{"siid":9,"aiid":5,"type":"urn:ijai-spec:action:set-beauty-wall:00002805:ijai-v18:1","description":"set-beauty-wall","in":[6],"out":[7,8,9]}');
    this.addActionByString('point-zone:set-virtual-wall', '{"siid":9,"aiid":6,"type":"urn:ijai-spec:action:set-virtual-wall:00002806:ijai-v18:1","description":"set-virtual-wall","in":[3],"out":[7,8,9]}');
    this.addActionByString('point-zone:set-zone-point', '{"siid":9,"aiid":8,"type":"urn:ijai-spec:action:set-zone-point:00002808:ijai-v18:1","description":"set-zone-point","in":[2],"out":[7,8,9]}');
    this.addActionByString('point-zone:start-point-clean-ii', '{"siid":9,"aiid":9,"type":"urn:ijai-spec:action:start-point-clean-ii:00002809:ijai-v18:1","description":"start-point-clean-ii","in":[5],"out":[7,8,9]}');
    this.addActionByString('map:get-map-list', '{"siid":10,"aiid":1,"type":"urn:ijai-spec:action:get-map-list:00002801:ijai-v18:1","description":"get-map-list","in":[],"out":[4]}');
    this.addActionByString('map:upload-by-mapid', '{"siid":10,"aiid":2,"type":"urn:ijai-spec:action:upload-by-mapid:00002802:ijai-v18:1","description":"upload-by-mapid","in":[6],"out":[6,7,18]}');
    this.addActionByString('map:set-cur-map', '{"siid":10,"aiid":3,"type":"urn:ijai-spec:action:set-cur-map:00002803:ijai-v18:1","description":"set-cur-map","in":[6],"out":[]}');
    this.addActionByString('map:del-map', '{"siid":10,"aiid":4,"type":"urn:ijai-spec:action:del-map:00002804:ijai-v18:1","description":"del-map","in":[6],"out":[]}');
    this.addActionByString('map:rename-map', '{"siid":10,"aiid":5,"type":"urn:ijai-spec:action:rename-map:00002805:ijai-v18:1","description":"rename-map","in":[6,8],"out":[]}');
    this.addActionByString('map:upload-by-maptype', '{"siid":10,"aiid":6,"type":"urn:ijai-spec:action:upload-by-maptype:00002806:ijai-v18:1","description":"upload-by-maptype","in":[7],"out":[6,7,18]}');
    this.addActionByString('map:rename-room', '{"siid":10,"aiid":7,"type":"urn:ijai-spec:action:rename-room:00002807:ijai-v18:1","description":"rename-room","in":[6,9,10],"out":[6,7,18]}');
    this.addActionByString('map:arrange-room', '{"siid":10,"aiid":8,"type":"urn:ijai-spec:action:arrange-room:00002808:ijai-v18:1","description":"arrange-room","in":[6,11,13],"out":[6,7,18]}');
    this.addActionByString('map:split-room', '{"siid":10,"aiid":9,"type":"urn:ijai-spec:action:split-room:00002809:ijai-v18:1","description":"split-room","in":[6,9,12,13],"out":[6,7,18]}');
    this.addActionByString('map:reset-map', '{"siid":10,"aiid":10,"type":"urn:ijai-spec:action:reset-map:0000280a:ijai-v18:1","description":"reset-map","in":[],"out":[]}');
    this.addActionByString('map:build-new-map', '{"siid":10,"aiid":11,"type":"urn:ijai-spec:action:build-new-map:0000280b:ijai-v18:1","description":"build-new-map","in":[14],"out":[]}');
    this.addActionByString('map:get-cur-path', '{"siid":10,"aiid":12,"type":"urn:ijai-spec:action:get-cur-path:0000280c:ijai-v18:1","description":"get-cur-path","in":[15,16],"out":[5]}');
    this.addActionByString('map:get-map-room-list', '{"siid":10,"aiid":13,"type":"urn:ijai-spec:action:get-map-room-list:0000280d:ijai-v18:1","description":"get-map-room-list","in":[2],"out":[17]}');
    this.addActionByString('map:upload-by-mapid-ii', '{"siid":10,"aiid":14,"type":"urn:ijai-spec:action:upload-by-mapid-ii:0000280e:ijai-v18:1","description":"upload-by-mapid-ii","in":[6],"out":[6,7,18,21]}');
    this.addActionByString('map:upload-by-maptype-ii', '{"siid":10,"aiid":15,"type":"urn:ijai-spec:action:upload-by-maptype-ii:0000280f:ijai-v18:1","description":"upload-by-maptype-ii","in":[7],"out":[6,7,18,21]}');
    this.addActionByString('map:reset-map-ii', '{"siid":10,"aiid":16,"type":"urn:ijai-spec:action:reset-map-ii:00002810:ijai-v18:1","description":"reset-map-ii","in":[],"out":[18]}');
    this.addActionByString('map:build-map-ii', '{"siid":10,"aiid":17,"type":"urn:ijai-spec:action:build-map-ii:00002811:ijai-v18:1","description":"build-map-ii","in":[14],"out":[18]}');
    this.addActionByString('map:set-mijia-room-list', '{"siid":10,"aiid":18,"type":"urn:ijai-spec:action:set-mijia-room-list:00002812:ijai-v18:1","description":"set-mijia-room-list","in":[6,22],"out":[]}');
    this.addActionByString('disturb:set-notdisturb', '{"siid":12,"aiid":1,"type":"urn:ijai-spec:action:set-notdisturb:00002801:ijai-v18:1","description":"set-notdisturb","in":[1,2,3,4,5,6],"out":[]}');
    this.addActionByString('language:download-voice', '{"siid":14,"aiid":1,"type":"urn:ijai-spec:action:download-voice:00002801:ijai-v18:1","description":"download-voice","in":[1,5,6],"out":[]}');
    this.addActionByString('language:get-download-status', '{"siid":14,"aiid":2,"type":"urn:ijai-spec:action:get-download-status:00002802:ijai-v18:1","description":"get-download-status","in":[],"out":[1,2,3,4]}');
  }

  initDeviceEvents() {
    this.addEventByString('battery:low-battery', '{"siid":3,"eiid":1,"type":"urn:miot-spec-v2:event:low-battery:00005003:ijai-v18:1","description":"Low Battery","arguments":[]}');
    this.addEventByString('sweep:clean-end', '{"siid":7,"eiid":1,"type":"urn:ijai-spec:event:clean-end:00005001:ijai-v18:1","description":"clean-end","arguments":[27,28,29,30,31,32,33,34,37]}');
    this.addEventByString('sweep:clean-end-lite', '{"siid":7,"eiid":2,"type":"urn:ijai-spec:event:clean-end-lite:00005002:ijai-v18:1","description":"clean-end-lite","arguments":[]}');
    this.addEventByString('sweep:build-end-lite', '{"siid":7,"eiid":3,"type":"urn:ijai-spec:event:build-end-lite:00005003:ijai-v18:1","description":"build-end-lite","arguments":[]}');
    this.addEventByString('sweep:clean-end-ii', '{"siid":7,"eiid":4,"type":"urn:ijai-spec:event:clean-end-ii:00005004:ijai-v18:1","description":"clean-end-ii","arguments":[27,28,29,30,31,32,33,34,37,55]}');
    this.addEventByString('order:start-order', '{"siid":8,"eiid":1,"type":"urn:ijai-spec:event:start-order:00005001:ijai-v18:1","description":"start-order","arguments":[]}');
    this.addEventByString('order:low-power-start', '{"siid":8,"eiid":2,"type":"urn:ijai-spec:event:low-power-start:00005002:ijai-v18:1","description":"low-power-start","arguments":[]}');
    this.addEventByString('map:map-change', '{"siid":10,"eiid":1,"type":"urn:ijai-spec:event:map-change:00005001:ijai-v18:1","description":"map-change","arguments":[2]}');
    this.addEventByString('map:global-push', '{"siid":10,"eiid":2,"type":"urn:ijai-spec:event:global-push:00005002:ijai-v18:1","description":"global-push","arguments":[]}');
    this.addEventByString('map:arrange-end', '{"siid":10,"eiid":3,"type":"urn:ijai-spec:event:arrange-end:00005003:ijai-v18:1","description":"arrange-end","arguments":[2]}');
    this.addEventByString('map:upload-verify', '{"siid":10,"eiid":4,"type":"urn:ijai-spec:event:upload-verify:00005004:ijai-v18:1","description":"upload-verify","arguments":[6,7,18]}');
    this.addEventByString('map:cleaning-path', '{"siid":10,"eiid":5,"type":"urn:ijai-spec:event:cleaning-path:00005005:ijai-v18:1","description":"cleaning-path","arguments":[5]}');
    this.addEventByString('map:test-upload-map', '{"siid":10,"eiid":6,"type":"urn:ijai-spec:event:test-upload-map:00005006:ijai-v18:1","description":"test-upload-map","arguments":[20,18]}');
    this.addEventByString('map:clear-path', '{"siid":10,"eiid":7,"type":"urn:ijai-spec:event:clear-path:00005007:ijai-v18:1","description":"clear-path","arguments":[]}');
  }

  /*----------========== VALUES OVERRIDES ==========----------*/

  statusSweepingValue() {
    return 5;
  }

  statusIdleValue() {
    return 1;
  }

  statusPausedValue() {
    return 2;
  }

  statusGoChargingValue() {
    return 3;
  }

  statusChargingValue() {
    return 4;
  }

  statusMoppingValue() {
    return 7;
  }

  statusUpgradingValue() {
    return 8;
  }

  statusSleepValue() {
    return 0;
  }

  statusSweepingAndMoppingValue() {
    return 6;
  }

  /*----------========== PROPERTY OVERRIDES ==========----------*/

  mainBrushLeftTimeProp() {
    return this.getProperty('sweep:main-brush-hours');
  }

  mainBrushLifeLevelProp() {
    return this.getProperty('sweep:main-brush-life');
  }

  sideBrushLeftTimeProp() {
    return this.getProperty('sweep:side-brush-hours');
  }

  sideBrushLifeLevelProp() {
    return this.getProperty('sweep:side-brush-life');
  }

  filterLeftTimeProp() {
    return this.getProperty('sweep:hypa-hours');
  }

  filterLifeLevelProp() {
    return this.getProperty('sweep:hypa-life');
  }

  cleanTimeProp() {
    return this.getProperty('sweep:cleaning-time');
  }

  cleanAreaProp() {
    return this.getProperty('sweep:cleaning-area');
  }

  /*----------========== ACTION OVERRIDES ==========----------*/

  getMatterCleaningPresets() {
    return getV18MatterCleaningPresets();
  }

  async applyCleaningSettings({ vacuum = true, mop = false, suction, water } = {}) {
    if (typeof vacuum !== 'boolean' || typeof mop !== 'boolean' || (!vacuum && !mop)) {
      throw new Error('Select vacuum, mop, or combined cleaning.');
    }
    if (suction !== undefined && ![0, 1, 2, 3].includes(suction)) throw new Error('Invalid suction level.');
    if (water !== undefined && ![0, 1, 2].includes(water)) throw new Error('Invalid water level.');
    const mode = mop ? (vacuum ? 1 : 2) : 0;
    await this.setPropertyValueStrict('vacuum:mode', mode);
    if (suction !== undefined) await this.setPropertyValueStrict('sweep:suction-state', suction);
    if (water !== undefined) await this.setPropertyValueStrict('sweep:water-state', water);
    return mode;
  }

  async startCleaning(options = {}) {
    const mode = await this.applyCleaningSettings(options);
    const actions = [this.startOnlySweepAction(), this.startSweepMopAction(), this.startMopAction()];
    return this.fireActionStrict(actions[mode]);
  }

  async startRoomCleaning(roomIds, options = {}) {
    const roomInput = this._roomInput(roomIds);
    const { rooms = [] } = options;
    const mapIds = new Set(roomIds.map(id => rooms.find(room => String(room?.vendorId) === String(id))?.mapId));
    if (mapIds.size !== 1) throw new Error('The selected rooms must be on the same map.');
    const [mapId] = mapIds;

    await this._checkActiveMap(mapId);
    await this.applyCleaningSettings(options);
    await this._checkActiveMap(mapId);
    return this._runLocalRoomAction(roomInput, 1);
  }

  async pauseCleaning({ roomIds = [], mapId } = {}) {
    if (!roomIds.length && !this.isLocallyConnected()) return super.pauseCleaning();
    const state = await this._readControlState();
    if (![5, 6, 7].includes(state.status)) throw new Error('The robot is not cleaning.');
    const rooms = roomIds.length ? this._roomInput(roomIds) : '';
    if (rooms) {
      this._assertActiveMap(mapId, state.mapId);
    } else if (![0, 1].includes(state.sweepType)) {
      throw new Error('The robot is not running a global job.');
    }
    return this._runLocalRoomAction(rooms, 2);
  }

  async resumeCleaning(options = {}) {
    const { roomIds = [], mapId } = options;
    // The base implementation restarts whole-home cleaning when there is no resume action.
    if (!roomIds.length && !this.isLocallyConnected()) return super.startCleaning(options);
    const state = await this._readControlState();
    if (state.status !== 2) throw new Error('The robot is not paused.');
    if (roomIds.length) {
      this._assertActiveMap(mapId, state.mapId);
      return this._runLocalRoomAction(this._roomInput(roomIds), 1);
    }
    return this.fireActionStrict(this.startSweepAction());
  }

  _runLocalRoomAction(rooms, operation) {
    if (!this.isLocallyConnected()) throw new Error('The robot is not connected locally.');
    return this.fireActionStrict(this.ijaiRoomCleanAction(), [rooms, 0, operation]);
  }

  async _readControlState() {
    const [status, sweepType, mapId] = await this._readLocalProperties('vacuum:status', 'vacuum:sweep-type', 'map:cur-map-id');
    return { status, sweepType, mapId };
  }

  // the control state is only read over the local network, the room commands need it
  async _readLocalProperties(...names) {
    if (!this.isLocallyConnected()) throw new Error('The robot is not connected locally.');
    const params = names.map(name => this.getProperty(name).getReadProtocolObjForDid(this.getMiotDevice().getDeviceId()));
    const response = await this.getMiotDevice().executeMethod('get_properties', params);
    if (!Array.isArray(response)) throw new Error('Could not read the IJAI robot state.');
    return params.map(({ siid, piid }) =>
      response.find(value => value.siid === siid && value.piid === piid && value.code === 0)?.value);
  }

  async _checkActiveMap(mapId) {
    const [currentMap] = await this._readLocalProperties('map:cur-map-id');
    this._assertActiveMap(mapId, currentMap);
  }

  _assertActiveMap(mapId, currentMap) {
    if (!Number.isInteger(Number(mapId)) || Number(mapId) < 1 || String(mapId) !== String(currentMap)) {
      throw new Error('The selected rooms belong to a different or unknown map.');
    }
  }

  _roomInput(roomIds) {
    if (!Array.isArray(roomIds) || !roomIds.length || roomIds.some(id => !Number.isInteger(Number(id)) || Number(id) < 1 || Number(id) > 255)) {
      throw new Error('Select valid room IDs.');
    }
    return [...new Set(roomIds.map(Number))].join(',');
  }

  /*----------========== OVERRIDES ==========----------*/

  getMatterAccessoryClass() {
    return require('./IjaiV18MatterAccessory.js');
  }

  supportsRoomDiscovery({ useMiCloud = false } = {}) {
    return useMiCloud === true;
  }

  async discoverRooms({ useMiCloud = false } = {}) {
    if (!useMiCloud) throw new Error('Enable matterRoomDiscoveryMiCloud for IJAI room discovery.');
    const miot = this.getMiotDevice();
    return miot.withMiCloudSession(cloud => getIjaiRooms(
      cloud, String(miot.getDeviceId()), (method, params) => miot.executeMethod(method, params), this.logger
    ));
  }

  getOperationalStateFlags() {
    const flags = super.getOperationalStateFlags();
    const code = Number(this.getFault());
    // The return-to-dock notice can remain set for a few seconds after charging starts.
    if (code === 2105 || (code === 2103 && flags.isCharging) ||
        (code === 2104 && (flags.isGoCharging || flags.isCharging)) || (code === 2110 && this.isStatusSweeping()) ||
        (code === 2108 && (this.isStatusSweeping() || this.isStatusSweepingAndMopping()))) flags.hasFault = false;
    if (code === 2105 && (flags.isCharging || flags.isDocked)) flags.isFullyCharged = true;
    return flags;
  }

  getMatterBatteryState() {
    const known = this.hasKnownBatteryLevel();
    const percent = this.getBatteryLevel();
    const { isFullyCharged, isCharging } = this.getOperationalStateFlags();
    return {
      batPercentRemaining: known ? batteryPercentToMatter(percent) : null,
      batChargeLevel: known ? batteryChargeLevel(percent) : 0,
      batChargeState: isFullyCharged ? 2 : isCharging ? 1 : known ? 3 : 0
    };
  }

  hasKnownBatteryLevel() {
    return super.hasKnownBatteryLevel() && this.getBatteryLevel() >= 0 && this.getBatteryLevel() <= 100;
  }

  // The room clean action (7.3) needs named inputs over LAN. Over MiCloud, and for the other actions,
  // the values are sent as they are.
  encodeActionParams(action, paramValues, transport) {
    if (transport === Transport.LOCAL && action.getServiceId() === 7 && action.getId() === 3) {
      return super.encodeActionParams(action, paramValues, transport);
    }
    return paramValues;
  }
}

module.exports = IjaiVacuumV18;