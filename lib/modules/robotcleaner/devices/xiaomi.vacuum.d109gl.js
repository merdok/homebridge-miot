const RobotCleanerDevice = require('../RobotCleanerDevice.js');
const Constants = require('../../../constants/Constants.js');
const PropFormat = require('../../../constants/PropFormat.js');
const PropUnit = require('../../../constants/PropUnit.js');
const PropAccess = require('../../../constants/PropAccess.js');
const { MATTER_RVC_ERROR_STATES } = require('../RobotCleanerMatterUtils.js');

const FAULT_ERROR_MAP = {
  210030: {
    errorStateId: MATTER_RVC_ERROR_STATES.WATER_TANK_EMPTY,
    errorStateDetails: 'Clean water tank is empty'
  }
};


class XiaomiVacuumD109gl extends RobotCleanerDevice {
  constructor(miotDevice, name, logger) {
    super(miotDevice, name, logger);
  }


  /*----------========== DEVICE INFO ==========----------*/

  getDeviceName() {
    return 'Xiaomi Robot Vacuum X20 Max';
  }

  getMiotSpecUrl() {
    return 'https://miot-spec.org/miot-spec-v2/instance?type=urn:miot-spec-v2:device:vacuum:0000A006:xiaomi-d109gl:2';
  }


  /*----------========== CONFIG ==========----------*/

  requiresMiCloud() {
    return false;
  }

  propertiesToMonitor() {
    return [
      'vacuum:status', 'vacuum:mode', 'vacuum:fault', 'battery:battery-level', 'battery:charging-state',
      'brush-cleaner:brush-left-time', 'brush-cleaner:brush-life-level',
      'brush-cleaner13:brush-left-time', 'brush-cleaner13:brush-life-level',
      'filter:filter-life-level', 'filter:filter-left-time'
    ];
  }


  /*----------========== METADATA ==========----------*/

  initDeviceServices() {
    this.createServiceByString('{"siid":2,"type":"urn:miot-spec-v2:service:vacuum:00007810:xiaomi-d109gl:1","description":"Robot Cleaner"}');
    this.createServiceByString('{"siid":3,"type":"urn:miot-spec-v2:service:battery:00007805:xiaomi-d109gl:1","description":"Battery"}');
    this.createServiceByString('{"siid":4,"type":"urn:miot-spec-v2:service:alarm:00007804:xiaomi-d109gl:1","description":"Alarm"}');
    this.createServiceByString('{"siid":5,"type":"urn:miot-spec-v2:service:physical-controls-locked:00007807:xiaomi-d109gl:1","description":"Physical Control Locked"}');
    this.createServiceByString('{"siid":6,"type":"urn:miot-spec-v2:service:identify:0000782C:xiaomi-d109gl:1","description":"Identify"}');
    this.createServiceByString('{"siid":9,"type":"urn:miot-spec-v2:service:mop:000078C2:xiaomi-d109gl:1","description":"Mop"}');
    this.createServiceByString('{"siid":10,"type":"urn:miot-spec-v2:service:vacuum-map:000078E2:xiaomi-d109gl:1","description":"Vacuum Map"}');
    this.createServiceByString('{"siid":11,"type":"urn:miot-spec-v2:service:no-disturb:000078BC:xiaomi-d109gl:1","description":"No Disturb"}');
    this.createServiceByString('{"siid":12,"type":"urn:miot-spec-v2:service:brush-cleaner:0000784C:xiaomi-d109gl:1","description":"Main Cleaning Brush"}');
    this.createServiceByString('{"siid":13,"type":"urn:miot-spec-v2:service:brush-cleaner:0000784C:xiaomi-d109gl:1","description":"Side Cleaning Brush"}');
    this.createServiceByString('{"siid":14,"type":"urn:miot-spec-v2:service:filter:0000780B:xiaomi-d109gl:1","description":"Filter"}');
    this.createServiceByString('{"siid":15,"type":"urn:miot-spec-v2:service:voice-management:000078F3:xiaomi-d109gl:1","description":"Voice Management"}');
    this.createServiceByString('{"siid":18,"type":"urn:miot-spec-v2:service:detergent-management:0000788B:xiaomi-d109gl:1","description":"Detergent Management"}');
    this.createServiceByString('{"siid":19,"type":"urn:miot-spec-v2:service:dust-bag:000078F9:xiaomi-d109gl:1","description":"Dust Bag"}');
    this.createServiceByString('{"siid":20,"type":"urn:xiaomi-spec:service:custom:00007801:xiaomi-d109gl:1","description":"custom"}');
  }

  initDeviceProperties() {
    this.addPropertyByString('vacuum:vacuum-frameware-version', '{"siid":2,"piid":1,"type":"urn:miot-spec-v2:property:vacuum-frameware-version:0000026D:xiaomi-d109gl:1","description":"Vacuum Frameware Version","format":"string","access":["read","notify"]}');
    this.addPropertyByString('vacuum:status', '{"siid":2,"piid":2,"type":"urn:miot-spec-v2:property:status:00000007:xiaomi-d109gl:1","description":"Status","format":"uint8","access":["read","notify"],"valueList":[{"value":1,"description":"Idle"},{"value":2,"description":"Charging"},{"value":3,"description":"BreakCharging"},{"value":4,"description":"Sweeping"},{"value":5,"description":"Paused"},{"value":6,"description":"Go Charging"},{"value":7,"description":"GoWash"},{"value":8,"description":"Remote"},{"value":9,"description":"Charged"},{"value":10,"description":"BuildingMap"},{"value":11,"description":"Updating"},{"value":12,"description":"MultiTaskStationWorking"},{"value":13,"description":"MultiTaskRecharge"},{"value":14,"description":"StationWorking"},{"value":15,"description":"Error"},{"value":16,"description":"Sweeping and Mopping"},{"value":17,"description":"Mopping"},{"value":18,"description":"MappingPause"},{"value":19,"description":"GoChargeBreak"},{"value":20,"description":"WashBreak"},{"value":21,"description":"GoChargeBuildingMap"}]}');
    this.addPropertyByString('vacuum:fault', '{"siid":2,"piid":3,"type":"urn:miot-spec-v2:property:fault:00000009:xiaomi-d109gl:1","description":"Device Fault","format":"uint32","access":["read","notify"],"valueRange":[0,420000,1]}');
    this.addPropertyByString('vacuum:sweep-mop-type', '{"siid":2,"piid":4,"type":"urn:miot-spec-v2:property:sweep-mop-type:00000135:xiaomi-d109gl:1","description":"Sweep Mop Type","format":"uint8","access":["read","write","notify"],"valueList":[{"value":1,"description":"Sweep"},{"value":2,"description":"Mop"},{"value":3,"description":"Sweep Mop"},{"value":4,"description":"Sweep Before Mopping"}]}');
    this.addPropertyByString('vacuum:sweep-type', '{"siid":2,"piid":5,"type":"urn:miot-spec-v2:property:sweep-type:000000D3:xiaomi-d109gl:1","description":"Sweep Type","format":"uint8","access":["read","write","notify"],"valueList":[{"value":1,"description":"Global"},{"value":2,"description":"Zone"},{"value":3,"description":"Area"},{"value":4,"description":"Edge"},{"value":5,"description":"Costum"},{"value":6,"description":"Point"},{"value":7,"description":"Custom Area"}]}');
    this.addPropertyByString('vacuum:cleaning-area', '{"siid":2,"piid":6,"type":"urn:miot-spec-v2:property:cleaning-area:0000013A:xiaomi-d109gl:1","description":"Cleaning Area","format":"uint32","access":["read","notify"],"valueRange":[0,4294967295,1]}');
    this.addPropertyByString('vacuum:cleaning-time', '{"siid":2,"piid":7,"type":"urn:miot-spec-v2:property:cleaning-time:00000139:xiaomi-d109gl:1","description":"Cleaning Time","format":"uint32","access":["read","notify"],"unit":"seconds","valueRange":[0,4294967295,1]}');
    this.addPropertyByString('vacuum:clean-times', '{"siid":2,"piid":8,"type":"urn:miot-spec-v2:property:clean-times:00000136:xiaomi-d109gl:1","description":"Clean Times","format":"uint8","access":["read","write","notify"],"valueList":[{"value":1,"description":"One Time"},{"value":2,"description":"Two Time"},{"value":3,"description":"Three Time"}]}');
    this.addPropertyByString('vacuum:mode', '{"siid":2,"piid":9,"type":"urn:miot-spec-v2:property:mode:00000008:xiaomi-d109gl:1","description":"Mode","format":"uint8","access":["read","write","notify"],"valueList":[{"value":1,"description":"Silent"},{"value":2,"description":"Basic"},{"value":3,"description":"Strong"},{"value":4,"description":"Full Speed"}]}');
    this.addPropertyByString('vacuum:mop-water-output-level', '{"siid":2,"piid":10,"type":"urn:miot-spec-v2:property:mop-water-output-level:00000140:xiaomi-d109gl:1","description":"Mop Water Output Level","format":"uint8","access":["read","write","notify"],"valueList":[{"value":0,"description":"Off"},{"value":1,"description":"Level1"},{"value":2,"description":"Level2"},{"value":3,"description":"Level3"}]}');
    this.addPropertyByString('vacuum:mop-status', '{"siid":2,"piid":11,"type":"urn:miot-spec-v2:property:mop-status:0000026C:xiaomi-d109gl:1","description":"Mop Status","format":"bool","access":["read","notify"]}');
    this.addPropertyByString('vacuum:zone-ids', '{"siid":2,"piid":12,"type":"urn:miot-spec-v2:property:zone-ids:00000137:xiaomi-d109gl:1","description":"Zone IDs","format":"string","access":["read","notify"]}');
    this.addPropertyByString('vacuum:restricted-sweep-areas', '{"siid":2,"piid":13,"type":"urn:miot-spec-v2:property:restricted-sweep-areas:0000013B:xiaomi-d109gl:1","description":"Restricted Sweep Areas","format":"string","access":["read","write","notify"]}');
    this.addPropertyByString('vacuum:restricted-walls', '{"siid":2,"piid":14,"type":"urn:miot-spec-v2:property:restricted-walls:0000013D:xiaomi-d109gl:1","description":"Restricted Walls","format":"string","access":["read","write","notify"]}');
    this.addPropertyByString('vacuum:vacuum-room-ids', '{"siid":2,"piid":15,"type":"urn:miot-spec-v2:property:vacuum-room-ids:0000013E:xiaomi-d109gl:1","description":"Vacuum Room IDs","format":"string","access":[]}');
    this.addPropertyByString('vacuum:room-information', '{"siid":2,"piid":16,"type":"urn:miot-spec-v2:property:room-information:0000026B:xiaomi-d109gl:1","description":"Room Information","format":"string","access":["read","notify"]}');
    this.addPropertyByString('vacuum:last-clean-time', '{"siid":2,"piid":17,"type":"urn:miot-spec-v2:property:last-clean-time:00000280:xiaomi-d109gl:1","description":"Last Clean Time","format":"uint32","access":["notify","read"],"valueRange":[0,4294967295,1]}');
    this.addPropertyByString('vacuum:base-station-working-status', '{"siid":2,"piid":18,"type":"urn:miot-spec-v2:property:base-station-working-status:00000281:xiaomi-d109gl:1","description":"Base Station Working Status","format":"string","access":["read","notify"]}');
    this.addPropertyByString('vacuum:order-clean', '{"siid":2,"piid":19,"type":"urn:miot-spec-v2:property:order-clean:0000027C:xiaomi-d109gl:1","description":"Order Clean","format":"string","access":["read","notify"]}');
    this.addPropertyByString('vacuum:carpet-boost', '{"siid":2,"piid":20,"type":"urn:miot-spec-v2:property:carpet-boost:0000026E:xiaomi-d109gl:1","description":"Carpet Boost","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('vacuum:carpet-avoidance', '{"siid":2,"piid":21,"type":"urn:miot-spec-v2:property:carpet-avoidance:0000026F:xiaomi-d109gl:1","description":"Carpet Avoidance","format":"bool","access":["read","notify","write"]}');
    this.addPropertyByString('vacuum:carpet-display', '{"siid":2,"piid":22,"type":"urn:miot-spec-v2:property:carpet-display:00000270:xiaomi-d109gl:1","description":"Carpet Display","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('vacuum:sweep-break-switch', '{"siid":2,"piid":23,"type":"urn:miot-spec-v2:property:sweep-break-switch:00000271:xiaomi-d109gl:1","description":"Sweep Break Switch","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('vacuum:common-params', '{"siid":2,"piid":24,"type":"urn:miot-spec-v2:property:common-params:00000278:xiaomi-d109gl:1","description":"Common Params","format":"string","access":[]}');
    this.addPropertyByString('vacuum:sleep-status', '{"siid":2,"piid":25,"type":"urn:miot-spec-v2:property:sleep-status:000002BE:xiaomi-d109gl:1","description":"Sleep Status","format":"bool","access":["read","notify"]}');
    this.addPropertyByString('vacuum:location-status', '{"siid":2,"piid":26,"type":"urn:miot-spec-v2:property:location-status:000002BD:xiaomi-d109gl:1","description":"Location Status","format":"bool","access":["read","notify"]}');
    this.addPropertyByString('vacuum:map-complete-dialog', '{"siid":2,"piid":27,"type":"urn:miot-spec-v2:property:map-complete-dialog:000002BF:xiaomi-d109gl:1","description":"Map Complete Dialog","format":"int32","access":["read","notify","write"],"valueRange":[-1,2147483647,1]}');
    this.addPropertyByString('vacuum:enable-mop-wash', '{"siid":2,"piid":28,"type":"urn:miot-spec-v2:property:enable-mop-wash:000002C0:xiaomi-d109gl:1","description":"Enable Mop Wash","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('vacuum:frequency-mop-wash', '{"siid":2,"piid":29,"type":"urn:miot-spec-v2:property:frequency-mop-wash:000002C1:xiaomi-d109gl:1","description":"Frequency Mop Wash","format":"uint8","access":["read","write","notify"],"valueList":[{"value":0,"description":"By Room"},{"value":1,"description":"By Area"},{"value":2,"description":"By Time"}]}');
    this.addPropertyByString('vacuum:water-output-for-washing-mop', '{"siid":2,"piid":30,"type":"urn:miot-spec-v2:property:water-output-for-washing-mop:000002C2:xiaomi-d109gl:1","description":"Water Output For Washing Mop","format":"uint8","access":["read","write","notify"],"valueList":[{"value":0,"description":"Deep"},{"value":1,"description":"Daily"},{"value":2,"description":"Save Water"}]}');
    this.addPropertyByString('vacuum:drying-time', '{"siid":2,"piid":31,"type":"urn:miot-spec-v2:property:drying-time:0000006A:xiaomi-d109gl:1","description":"Drying Time","format":"uint8","access":["read","write","notify"],"valueList":[{"value":1,"description":"2 Hours"},{"value":2,"description":"3 Hours"},{"value":3,"description":"4 Hours"}]}');
    this.addPropertyByString('vacuum:auto-dust-arrest', '{"siid":2,"piid":32,"type":"urn:miot-spec-v2:property:auto-dust-arrest:000002CB:xiaomi-d109gl:1","description":"Auto Dust Arrest","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('vacuum:dust-arrest-frequency', '{"siid":2,"piid":33,"type":"urn:miot-spec-v2:property:dust-arrest-frequency:000002CA:xiaomi-d109gl:1","description":"Dust Arrest Frequency","format":"uint8","access":["read","write","notify"],"valueList":[{"value":1,"description":"Once"},{"value":2,"description":"Twice"},{"value":3,"description":"Triple"}]}');
    this.addPropertyByString('vacuum:auto-mop-dry', '{"siid":2,"piid":34,"type":"urn:miot-spec-v2:property:auto-mop-dry:000002C5:xiaomi-d109gl:1","description":"Auto Mop Dry","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('vacuum:auto-water-change', '{"siid":2,"piid":35,"type":"urn:miot-spec-v2:property:auto-water-change:000002C6:xiaomi-d109gl:1","description":"Auto Water Change","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('vacuum:use-detergent', '{"siid":2,"piid":36,"type":"urn:miot-spec-v2:property:use-detergent:000002C7:xiaomi-d109gl:1","description":"Use Detergent","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('vacuum:exit-remote-dialog', '{"siid":2,"piid":38,"type":"urn:miot-spec-v2:property:exit-remote-dialog:000002E0:xiaomi-d109gl:1","description":"Exit Remote Dialog","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('vacuum:button-type', '{"siid":2,"piid":39,"type":"urn:miot-spec-v2:property:button-type:0000011F:xiaomi-d109gl:1","description":"Button Type","format":"uint8","access":[],"valueList":[{"value":1,"description":"Press Up"},{"value":2,"description":"Lift Up"},{"value":3,"description":"Press Left"},{"value":4,"description":"Lift Left"},{"value":5,"description":"Press Right"},{"value":6,"description":"Lift Right"}]}');
    this.addPropertyByString('vacuum:current-cleaning-config', '{"siid":2,"piid":40,"type":"urn:miot-spec-v2:property:current-cleaning-config:000002ED:xiaomi-d109gl:1","description":"Current Cleaning Config","format":"string","access":["read","notify"]}');
    this.addPropertyByString('vacuum:user-define-sweep-cfg', '{"siid":2,"piid":42,"type":"urn:miot-spec-v2:property:user-define-sweep-cfg:000002FD:xiaomi-d109gl:1","description":"User Define Sweep Cfg","format":"string","access":["read","notify"]}');
    this.addPropertyByString('vacuum:user-define-sweep-id', '{"siid":2,"piid":43,"type":"urn:miot-spec-v2:property:user-define-sweep-id:000002FE:xiaomi-d109gl:1","description":"User Define Sweep Id","format":"uint16","access":["read","notify"],"valueRange":[0,65535,1]}');
    this.addPropertyByString('vacuum:water-check-list', '{"siid":2,"piid":53,"type":"urn:miot-spec-v2:property:water-check-list:00000320:xiaomi-d109gl:1","description":"Water Check List","format":"string","access":["read","notify"]}');
    this.addPropertyByString('vacuum:water-check-status', '{"siid":2,"piid":54,"type":"urn:miot-spec-v2:property:water-check-status:00000321:xiaomi-d109gl:1","description":"Water Check Status","format":"uint8","access":["read","notify"],"valueList":[{"value":0,"description":"Uncheck"},{"value":1,"description":"Checking"},{"value":2,"description":"Check Success"},{"value":3,"description":"Check Fail"}]}');
    this.addPropertyByString('vacuum:sweep-furniture', '{"siid":2,"piid":57,"type":"urn:miot-spec-v2:property:sweep-furniture:00000325:xiaomi-d109gl:1","description":"Sweep Furniture","format":"string","access":["read","write","notify"]}');
    this.addPropertyByString('vacuum:carpet-object', '{"siid":2,"piid":58,"type":"urn:miot-spec-v2:property:carpet-object:00000326:xiaomi-d109gl:1","description":"Carpet Object","format":"string","access":["read","notify","write"]}');
    this.addPropertyByString('vacuum:detergent-self-delivery', '{"siid":2,"piid":59,"type":"urn:miot-spec-v2:property:detergent-self-delivery:000000D0:xiaomi-d109gl:1","description":"Detergent Self Delivery","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('vacuum:mop-water-output-level-no-tank', '{"siid":2,"piid":60,"type":"urn:miot-spec-v2:property:mop-water-output-level-no-tank:0000032D:xiaomi-d109gl:1","description":"Mop Water Output Level No Tank","format":"uint8","access":["read","write","notify"],"valueList":[{"value":0,"description":"Daily"},{"value":1,"description":"Deep"}]}');
    this.addPropertyByString('vacuum:frequency-mop-wash-no-tank', '{"siid":2,"piid":61,"type":"urn:miot-spec-v2:property:frequency-mop-wash-no-tank:00000338:xiaomi-d109gl:1","description":"Frequency Mop Wash No Tank","format":"uint8","access":["read","write","notify"],"valueList":[{"value":0,"description":"Five Square  Meters"},{"value":1,"description":"Ten Square  Meters"},{"value":2,"description":"Eight Square  Meters"},{"value":3,"description":"Fifteen Square  Meters"},{"value":4,"description":"Twenty Square  Meters"},{"value":5,"description":"Twenty Five Square  Meters"}]}');
    this.addPropertyByString('vacuum:auto-water-change-installed', '{"siid":2,"piid":62,"type":"urn:miot-spec-v2:property:auto-water-change-installed:00000339:xiaomi-d109gl:1","description":"Auto Water Change Installed","format":"bool","access":["read","notify"]}');
    this.addPropertyByString('vacuum:vacuum-route', '{"siid":2,"piid":65,"type":"urn:miot-spec-v2:property:vacuum-route:00000347:xiaomi-d109gl:1","description":"Vacuum Route","format":"string","access":[]}');
    this.addPropertyByString('vacuum:fault-ids', '{"siid":2,"piid":66,"type":"urn:miot-spec-v2:property:fault-ids:00000346:xiaomi-d109gl:1","description":"Fault Ids","format":"string","access":["read","notify"]}');
    this.addPropertyByString('vacuum:action-result', '{"siid":2,"piid":67,"type":"urn:miot-spec-v2:property:action-result:00000353:xiaomi-d109gl:1","description":"Action Result","format":"string","access":["read","notify"]}');
    this.addPropertyByString('vacuum:plugin-info-remind', '{"siid":2,"piid":70,"type":"urn:miot-spec-v2:property:plugin-info-remind:0000037C:xiaomi-d109gl:1","description":"Plugin Info Remind","format":"string","access":["read","write","notify"]}');
    this.addPropertyByString('vacuum:detergent-depletion-reminder', '{"siid":2,"piid":71,"type":"urn:miot-spec-v2:property:detergent-depletion-reminder:000003B7:xiaomi-d109gl:1","description":"Detergent Depletion Reminder","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('vacuum:notice', '{"siid":2,"piid":72,"type":"urn:miot-spec-v2:property:notice:000003C8:xiaomi-d109gl:1","description":"Notice","format":"string","access":["read","notify"]}');
    this.addPropertyByString('vacuum:carpet-cleaning-method', '{"siid":2,"piid":73,"type":"urn:miot-spec-v2:property:carpet-cleaning-method:000003CA:xiaomi-d109gl:1","description":"Carpet Cleaning Method","format":"uint8","access":["read","write","notify"],"valueList":[{"value":0,"description":"Self Adaption"},{"value":1,"description":"Avoid"},{"value":2,"description":"Ignore"},{"value":3,"description":"Span"}]}');
    this.addPropertyByString('vacuum:sweep-route', '{"siid":2,"piid":74,"type":"urn:miot-spec-v2:property:sweep-route:000003E1:xiaomi-d109gl:1","description":"Sweep Route","format":"uint8","access":["read","write","notify"],"valueList":[{"value":1,"description":"Quick"},{"value":2,"description":"Daily"},{"value":3,"description":"Careful"}]}');
    this.addPropertyByString('vacuum:obstacle-avoidance-strategy', '{"siid":2,"piid":75,"type":"urn:miot-spec-v2:property:obstacle-avoidance-strategy:00000413:xiaomi-d109gl:1","description":"Obstacle Avoidance Strategy","format":"uint8","access":["read","write","notify"],"valueList":[{"value":0,"description":"Less Collisions"},{"value":1,"description":"High Coverage"}]}');
    this.addPropertyByString('vacuum:carpet-deep-cleaning', '{"siid":2,"piid":76,"type":"urn:miot-spec-v2:property:carpet-deep-cleaning:00000414:xiaomi-d109gl:1","description":"Carpet Deep Cleaning","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('vacuum:carpet-discriminate', '{"siid":2,"piid":77,"type":"urn:miot-spec-v2:property:carpet-discriminate:000003CC:xiaomi-d109gl:1","description":"Carpet Discriminate","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('vacuum:sweep-carpet-first', '{"siid":2,"piid":78,"type":"urn:miot-spec-v2:property:sweep-carpet-first:00000430:xiaomi-d109gl:1","description":"Sweep Carpet First","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('vacuum:mop-outer-swing', '{"siid":2,"piid":79,"type":"urn:miot-spec-v2:property:mop-outer-swing:0000042D:xiaomi-d109gl:1","description":"Mop Outer Swing","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('vacuum:mop-outer-swing-frequency', '{"siid":2,"piid":80,"type":"urn:miot-spec-v2:property:mop-outer-swing-frequency:00000431:xiaomi-d109gl:1","description":"Mop Outer Swing Frequency","format":"uint8","access":["read","write","notify"],"valueList":[{"value":1,"description":"Every Time"},{"value":2,"description":"7 Sweeps"}]}');
    this.addPropertyByString('vacuum:frequency-mop-wash-by-time', '{"siid":2,"piid":81,"type":"urn:miot-spec-v2:property:frequency-mop-wash-by-time:0000042C:xiaomi-d109gl:1","description":"Frequency Mop Wash By Time","format":"uint8","access":["read","write","notify"],"valueRange":[0,255,1]}');
    this.addPropertyByString('vacuum:auto-dust-arrest-power-level', '{"siid":2,"piid":82,"type":"urn:miot-spec-v2:property:auto-dust-arrest-power-level:0000042E:xiaomi-d109gl:1","description":"Auto Dust Arrest Power Level","format":"uint8","access":["read","write","notify"],"valueList":[{"value":0,"description":"Silent"},{"value":1,"description":"Normal"},{"value":2,"description":"Strong"}]}');
    this.addPropertyByString('vacuum:worry-free-clean-mode', '{"siid":2,"piid":83,"type":"urn:miot-spec-v2:property:worry-free-clean-mode:0000042F:xiaomi-d109gl:1","description":"Worry Free Clean Mode","format":"uint8","access":["read","write","notify"],"valueList":[{"value":0,"description":"Silent"},{"value":1,"description":"Deep Clean"},{"value":2,"description":"Standard"}]}');
    this.addPropertyByString('vacuum:wash-mop-water-temperature', '{"siid":2,"piid":84,"type":"urn:miot-spec-v2:property:wash-mop-water-temperature:00000444:xiaomi-d109gl:1","description":"Wash Mop Water Temperature","format":"uint8","access":["read","write","notify"],"valueList":[{"value":0,"description":"Ordinary Temperature"},{"value":1,"description":"Warm"},{"value":2,"description":"Hot"},{"value":3,"description":"Smart"}]}');
    this.addPropertyByString('battery:battery-level', '{"siid":3,"piid":1,"type":"urn:miot-spec-v2:property:battery-level:00000014:xiaomi-d109gl:1","description":"Battery Level","format":"uint8","access":["read","notify"],"unit":"percentage","valueRange":[0,100,1]}');
    this.addPropertyByString('battery:charging-state', '{"siid":3,"piid":2,"type":"urn:miot-spec-v2:property:charging-state:00000015:xiaomi-d109gl:1","description":"Charging State","format":"uint8","access":["read","notify"],"valueList":[{"value":1,"description":"Charging"},{"value":2,"description":"Not Charging"},{"value":3,"description":"Not Chargeable"}]}');
    this.addPropertyByString('battery:voltage', '{"siid":3,"piid":3,"type":"urn:miot-spec-v2:property:voltage:00000031:xiaomi-d109gl:1","description":"Voltage","format":"uint16","access":["read","notify"],"valueRange":[0,65535,1]}');
    this.addPropertyByString('alarm:alarm', '{"siid":4,"piid":1,"type":"urn:miot-spec-v2:property:alarm:00000012:xiaomi-d109gl:1","description":"Alarm","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('alarm:volume', '{"siid":4,"piid":2,"type":"urn:miot-spec-v2:property:volume:00000013:xiaomi-d109gl:1","description":"Volume","format":"uint8","access":["read","write","notify"],"unit":"percentage","valueRange":[0,100,1]}');
    this.addPropertyByString('physical-controls-locked:physical-controls-locked', '{"siid":5,"piid":1,"type":"urn:miot-spec-v2:property:physical-controls-locked:0000001D:xiaomi-d109gl:1","description":"Physical Control Locked","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('physical-controls-locked:current-physical-control-lock', '{"siid":5,"piid":2,"type":"urn:miot-spec-v2:property:current-physical-control-lock:00000099:xiaomi-d109gl:1","description":"Current Physical Control Lock","format":"bool","access":["read","notify"]}');
    this.addPropertyByString('mop:mop-life-level', '{"siid":9,"piid":1,"type":"urn:miot-spec-v2:property:mop-life-level:00000175:xiaomi-d109gl:1","description":"Mop Life Level","format":"uint8","access":["read","notify"],"unit":"percentage","valueRange":[0,100,1]}');
    this.addPropertyByString('mop:mop-left-time', '{"siid":9,"piid":2,"type":"urn:miot-spec-v2:property:mop-left-time:00000176:xiaomi-d109gl:1","description":"Mop Left Time","format":"uint16","access":["notify","read"],"unit":"hours","valueRange":[0,9999,1]}');
    this.addPropertyByString('vacuum-map:map-obj-name', '{"siid":10,"piid":1,"type":"urn:miot-spec-v2:property:map-obj-name:00000272:xiaomi-d109gl:1","description":"Map Obj Name","format":"string","access":["read","notify"]}');
    this.addPropertyByString('vacuum-map:trajectory-obj-name', '{"siid":10,"piid":2,"type":"urn:miot-spec-v2:property:trajectory-obj-name:00000273:xiaomi-d109gl:1","description":"Trajectory Obj Name","format":"string","access":["read","notify"]}');
    this.addPropertyByString('vacuum-map:clean-record', '{"siid":10,"piid":3,"type":"urn:miot-spec-v2:property:clean-record:00000274:xiaomi-d109gl:1","description":"Clean Record","format":"string","access":["read","notify"]}');
    this.addPropertyByString('vacuum-map:vacuum-position', '{"siid":10,"piid":4,"type":"urn:miot-spec-v2:property:vacuum-position:00000275:xiaomi-d109gl:1","description":"Vacuum Position","format":"string","access":["read","notify"]}');
    this.addPropertyByString('vacuum-map:map-management', '{"siid":10,"piid":5,"type":"urn:miot-spec-v2:property:map-management:00000279:xiaomi-d109gl:1","description":"Map Management","format":"string","access":["read","notify"]}');
    this.addPropertyByString('vacuum-map:current-map-id', '{"siid":10,"piid":6,"type":"urn:miot-spec-v2:property:current-map-id:0000027A:xiaomi-d109gl:1","description":"Current Map Id","format":"uint32","access":["read","notify"],"valueRange":[0,4294967295,1]}');
    this.addPropertyByString('vacuum-map:carpet-obj-name', '{"siid":10,"piid":7,"type":"urn:miot-spec-v2:property:carpet-obj-name:0000027B:xiaomi-d109gl:1","description":"Carpet Obj Name","format":"string","access":["read","notify"]}');
    this.addPropertyByString('vacuum-map:common-params', '{"siid":10,"piid":8,"type":"urn:miot-spec-v2:property:common-params:00000278:xiaomi-d109gl:1","description":"Common Params","format":"string","access":[]}');
    this.addPropertyByString('vacuum-map:map-3d-info', '{"siid":10,"piid":9,"type":"urn:miot-spec-v2:property:map-3d-info:0000032E:xiaomi-d109gl:1","description":"Map Three Dimensional Info","format":"string","access":["read","notify"]}');
    this.addPropertyByString('vacuum-map:map-switch-method', '{"siid":10,"piid":10,"type":"urn:miot-spec-v2:property:map-switch-method:00000433:xiaomi-d109gl:1","description":"Map Switch Method","format":"uint8","access":["read","write","notify"],"valueList":[{"value":0,"description":"Manual"},{"value":1,"description":"Auto"}]}');
    this.addPropertyByString('vacuum-map:map-upload-stop', '{"siid":10,"piid":11,"type":"urn:miot-spec-v2:property:map-upload-stop:00000432:xiaomi-d109gl:1","description":"Map Upload Stop","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('vacuum-map:map-upload-stop-action-result', '{"siid":10,"piid":12,"type":"urn:miot-spec-v2:property:map-upload-stop-action-result:00000434:xiaomi-d109gl:1","description":"Map Upload Stop Action Result","format":"string","access":["read","notify"]}');
    this.addPropertyByString('vacuum-map:backup-map-list', '{"siid":10,"piid":13,"type":"urn:miot-spec-v2:property:backup-map-list:00000438:xiaomi-d109gl:1","description":"Backup Map List","format":"string","access":["read","notify"]}');
    this.addPropertyByString('vacuum-map:restore-map-result', '{"siid":10,"piid":14,"type":"urn:miot-spec-v2:property:restore-map-result:00000439:xiaomi-d109gl:1","description":"Restore Map Result","format":"string","access":["read","notify"]}');
    this.addPropertyByString('no-disturb:no-disturb', '{"siid":11,"piid":1,"type":"urn:miot-spec-v2:property:no-disturb:00000152:xiaomi-d109gl:1","description":"No Disturb","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('no-disturb:enable-time-period', '{"siid":11,"piid":2,"type":"urn:miot-spec-v2:property:enable-time-period:00000153:xiaomi-d109gl:1","description":"Enable Time Period","format":"uint32","access":["read","write","notify"],"valueRange":[0,4294967295,1]}');
    this.addPropertyByString('no-disturb:current-no-disturb', '{"siid":11,"piid":3,"type":"urn:miot-spec-v2:property:current-no-disturb:00000300:xiaomi-d109gl:1","description":"Current No Disturb","format":"bool","access":["read","notify"]}');
    this.addPropertyByString('brush-cleaner:brush-life-level', '{"siid":12,"piid":1,"type":"urn:miot-spec-v2:property:brush-life-level:00000085:xiaomi-d109gl:1","description":"Brush Life Level","format":"uint8","access":["read","notify"],"unit":"percentage","valueRange":[0,100,1]}');
    this.addPropertyByString('brush-cleaner:brush-left-time', '{"siid":12,"piid":2,"type":"urn:miot-spec-v2:property:brush-left-time:00000086:xiaomi-d109gl:1","description":"Brush Left Time","format":"uint16","access":["read","notify"],"unit":"hours","valueRange":[0,9999,1]}');
    this.addPropertyByString('brush-cleaner13:brush-life-level', '{"siid":13,"piid":1,"type":"urn:miot-spec-v2:property:brush-life-level:00000085:xiaomi-d109gl:1","description":"Brush Life Level","format":"uint8","access":["read","notify"],"unit":"percentage","valueRange":[0,100,1]}');
    this.addPropertyByString('brush-cleaner13:brush-left-time', '{"siid":13,"piid":2,"type":"urn:miot-spec-v2:property:brush-left-time:00000086:xiaomi-d109gl:1","description":"Brush Left Time","format":"uint16","access":["read","notify"],"unit":"hours","valueRange":[0,9999,1]}');
    this.addPropertyByString('filter:filter-life-level', '{"siid":14,"piid":1,"type":"urn:miot-spec-v2:property:filter-life-level:0000001E:xiaomi-d109gl:1","description":"Filter Life Level","format":"uint8","access":["read","notify"],"unit":"percentage","valueRange":[0,100,1]}');
    this.addPropertyByString('filter:filter-left-time', '{"siid":14,"piid":2,"type":"urn:miot-spec-v2:property:filter-left-time:0000001F:xiaomi-d109gl:1","description":"Filter Left Time","format":"uint16","access":["read","notify"],"unit":"hours","valueRange":[0,1000,1]}');
    this.addPropertyByString('voice-management:target-voice', '{"siid":15,"piid":1,"type":"urn:miot-spec-v2:property:target-voice:0000032F:xiaomi-d109gl:1","description":"Target Voice","format":"string","access":["read","notify","write"]}');
    this.addPropertyByString('voice-management:cur-voice', '{"siid":15,"piid":2,"type":"urn:miot-spec-v2:property:cur-voice:00000330:xiaomi-d109gl:1","description":"Cur Voice","format":"string","access":["read","notify"]}');
    this.addPropertyByString('voice-management:download-status', '{"siid":15,"piid":3,"type":"urn:miot-spec-v2:property:download-status:00000331:xiaomi-d109gl:1","description":"Download Status","format":"uint8","access":["read","notify"],"valueList":[{"value":0,"description":"Not Downloaded"},{"value":1,"description":"Downloading"},{"value":2,"description":"Downloaded"},{"value":3,"description":"Download Fail"},{"value":4,"description":"Apply Success"},{"value":5,"description":"Apply Fail"}]}');
    this.addPropertyByString('voice-management:download-progress', '{"siid":15,"piid":4,"type":"urn:miot-spec-v2:property:download-progress:00000332:xiaomi-d109gl:1","description":"Download Progress","format":"uint8","access":["read","notify"],"unit":"percentage","valueRange":[0,100,1]}');
    this.addPropertyByString('voice-management:voice-url', '{"siid":15,"piid":5,"type":"urn:miot-spec-v2:property:voice-url:00000362:xiaomi-d109gl:1","description":"Voice Url","format":"string","access":[]}');
    this.addPropertyByString('voice-management:common-params', '{"siid":15,"piid":6,"type":"urn:miot-spec-v2:property:common-params:00000278:xiaomi-d109gl:1","description":"Common Params","format":"string","access":[]}');
    this.addPropertyByString('detergent-management:detergent-left-level', '{"siid":18,"piid":1,"type":"urn:miot-spec-v2:property:detergent-left-level:000000D1:xiaomi-d109gl:1","description":"Detergent Left Level","format":"uint8","access":["read","notify"],"unit":"percentage","valueRange":[0,100,1]}');
    this.addPropertyByString('detergent-management:detergent-self-delivery', '{"siid":18,"piid":2,"type":"urn:miot-spec-v2:property:detergent-self-delivery:000000D0:xiaomi-d109gl:1","description":"Detergent Self Delivery","format":"bool","access":["read","write","notify"]}');
    this.addPropertyByString('detergent-management:detergent-self-delivery-level', '{"siid":18,"piid":3,"type":"urn:miot-spec-v2:property:detergent-self-delivery-level:00000184:xiaomi-d109gl:1","description":"Detergent Self Delivery Level","format":"uint8","access":["read","write","notify"],"valueList":[{"value":0,"description":"Few"},{"value":1,"description":"Standard"},{"value":2,"description":"Many"},{"value":3,"description":"Lots Of"}]}');
    this.addPropertyByString('dust-bag:dust-bag-life-level', '{"siid":19,"piid":1,"type":"urn:miot-spec-v2:property:dust-bag-life-level:00000384:xiaomi-d109gl:1","description":"Dust Bag Life Level","format":"uint8","access":["read","notify"],"unit":"percentage","valueRange":[0,100,1]}');
    this.addPropertyByString('dust-bag:dust-bag-left-time', '{"siid":19,"piid":2,"type":"urn:miot-spec-v2:property:dust-bag-left-time:00000385:xiaomi-d109gl:1","description":"Dust Bag Left Time","format":"uint16","access":["read","notify"],"unit":"hours","valueRange":[0,9999,1]}');
    this.addPropertyByString('custom:common-params', '{"siid":20,"piid":1,"type":"urn:xiaomi-spec:property:common-params:00000001:xiaomi-d109gl:1","description":"","format":"string","access":[]}');
    this.addPropertyByString('custom:query-id', '{"siid":20,"piid":2,"type":"urn:xiaomi-spec:property:query-id:00000002:xiaomi-d109gl:1","description":"","format":"uint32","access":[],"valueRange":[0,4294967295,1]}');
    this.addPropertyByString('custom:updata-difference', '{"siid":20,"piid":3,"type":"urn:xiaomi-spec:property:updata-difference:00000003:xiaomi-d109gl:1","description":"","format":"string","access":["read","notify"]}');
    this.addPropertyByString('custom:sewage-self-cleaning', '{"siid":20,"piid":7,"type":"urn:xiaomi-spec:property:sewage-self-cleaning:00000007:xiaomi-d109gl:2","description":"","format":"bool","access":["read","notify","write"]}');
    this.addPropertyByString('custom:self-cleaning-time', '{"siid":20,"piid":8,"type":"urn:xiaomi-spec:property:self-cleaning-time:00000004:xiaomi-d109gl:2","description":"","format":"uint32","access":["read","notify","write"],"valueRange":[0,4294967295,1]}');
  }

  initDeviceActions() {
    this.addActionByString('vacuum:start-sweep', '{"siid":2,"aiid":1,"type":"urn:miot-spec-v2:action:start-sweep:00002804:xiaomi-d109gl:1","description":"Start Sweep","in":[],"out":[]}');
    this.addActionByString('vacuum:stop-sweeping', '{"siid":2,"aiid":2,"type":"urn:miot-spec-v2:action:stop-sweeping:00002805:xiaomi-d109gl:1","description":"Stop Sweeping","in":[],"out":[]}');
    this.addActionByString('vacuum:stop-and-gocharge', '{"siid":2,"aiid":3,"type":"urn:miot-spec-v2:action:stop-and-gocharge:000028B4:xiaomi-d109gl:1","description":"Stop And Gocharge","in":[],"out":[]}');
    this.addActionByString('vacuum:start-only-sweep', '{"siid":2,"aiid":4,"type":"urn:miot-spec-v2:action:start-only-sweep:0000283A:xiaomi-d109gl:1","description":"Start Only Sweep","in":[],"out":[]}');
    this.addActionByString('vacuum:start-mop', '{"siid":2,"aiid":5,"type":"urn:miot-spec-v2:action:start-mop:00002834:xiaomi-d109gl:1","description":"Start Mop","in":[],"out":[]}');
    this.addActionByString('vacuum:start-sweep-mop', '{"siid":2,"aiid":6,"type":"urn:miot-spec-v2:action:start-sweep-mop:00002835:xiaomi-d109gl:1","description":"Start Sweep Mop","in":[],"out":[]}');
    this.addActionByString('vacuum:pause-sweeping', '{"siid":2,"aiid":7,"type":"urn:miot-spec-v2:action:pause-sweeping:00002863:xiaomi-d109gl:1","description":"Pause Sweeping","in":[],"out":[]}');
    this.addActionByString('vacuum:continue-sweep', '{"siid":2,"aiid":8,"type":"urn:miot-spec-v2:action:continue-sweep:000028AA:xiaomi-d109gl:1","description":"Continue Sweep","in":[],"out":[]}');
    this.addActionByString('vacuum:start-custom-sweep', '{"siid":2,"aiid":9,"type":"urn:miot-spec-v2:action:start-custom-sweep:000028AF:xiaomi-d109gl:1","description":"Start Custom Sweep","in":[],"out":[]}');
    this.addActionByString('vacuum:get-room-configs', '{"siid":2,"aiid":11,"type":"urn:miot-spec-v2:action:get-room-configs:00002862:xiaomi-d109gl:1","description":"Get Room Configs","in":[15],"out":[]}');
    this.addActionByString('vacuum:set-zone', '{"siid":2,"aiid":12,"type":"urn:miot-spec-v2:action:set-zone:0000285D:xiaomi-d109gl:1","description":"Set Zone","in":[12],"out":[]}');
    this.addActionByString('vacuum:set-room-clean-configs', '{"siid":2,"aiid":13,"type":"urn:miot-spec-v2:action:set-room-clean-configs:00002861:xiaomi-d109gl:1","description":"Set Room Clean Configs","in":[16],"out":[]}');
    this.addActionByString('vacuum:split-room', '{"siid":2,"aiid":14,"type":"urn:miot-spec-v2:action:split-room:0000285C:xiaomi-d109gl:1","description":"Split Room","in":[24],"out":[24]}');
    this.addActionByString('vacuum:merge-rooms', '{"siid":2,"aiid":15,"type":"urn:miot-spec-v2:action:merge-rooms:0000285B:xiaomi-d109gl:1","description":"Merge Rooms","in":[15],"out":[24]}');
    this.addActionByString('vacuum:start-vacuum-room-sweep', '{"siid":2,"aiid":16,"type":"urn:miot-spec-v2:action:start-vacuum-room-sweep:00002856:xiaomi-d109gl:1","description":"Start Vacuum Room Sweep","in":[15],"out":[]}');
    this.addActionByString('vacuum:start-build-map', '{"siid":2,"aiid":17,"type":"urn:miot-spec-v2:action:start-build-map:00002859:xiaomi-d109gl:1","description":"Start Build Map","in":[],"out":[]}');
    this.addActionByString('vacuum:start-dust-arrest', '{"siid":2,"aiid":18,"type":"urn:miot-spec-v2:action:start-dust-arrest:00002873:xiaomi-d109gl:1","description":"Start Dust Arrest","in":[],"out":[24]}');
    this.addActionByString('vacuum:start-mop-wash', '{"siid":2,"aiid":19,"type":"urn:miot-spec-v2:action:start-mop-wash:00002875:xiaomi-d109gl:1","description":"Start Mop Wash","in":[],"out":[]}');
    this.addActionByString('vacuum:start-dry', '{"siid":2,"aiid":20,"type":"urn:miot-spec-v2:action:start-dry:00002877:xiaomi-d109gl:1","description":"Start Dry","in":[],"out":[]}');
    this.addActionByString('vacuum:start-eject', '{"siid":2,"aiid":21,"type":"urn:miot-spec-v2:action:start-eject:00002879:xiaomi-d109gl:1","description":"Start Eject","in":[],"out":[]}');
    this.addActionByString('vacuum:add-order-clean', '{"siid":2,"aiid":23,"type":"urn:miot-spec-v2:action:add-order-clean:000028AC:xiaomi-d109gl:1","description":"Add Order Clean","in":[24],"out":[24]}');
    this.addActionByString('vacuum:modify-order-clean', '{"siid":2,"aiid":24,"type":"urn:miot-spec-v2:action:modify-order-clean:000028AD:xiaomi-d109gl:1","description":"Modify Order Clean","in":[24],"out":[24]}');
    this.addActionByString('vacuum:delete-order-clean', '{"siid":2,"aiid":25,"type":"urn:miot-spec-v2:action:delete-order-clean:000028AE:xiaomi-d109gl:1","description":"Delete Order Clean","in":[24],"out":[24]}');
    this.addActionByString('vacuum:remote-control', '{"siid":2,"aiid":26,"type":"urn:miot-spec-v2:action:remote-control:000028AB:xiaomi-d109gl:1","description":"Remote Control","in":[39],"out":[]}');
    this.addActionByString('vacuum:try-listen', '{"siid":2,"aiid":27,"type":"urn:miot-spec-v2:action:try-listen:000028B0:xiaomi-d109gl:1","description":"Try Listen","in":[],"out":[]}');
    this.addActionByString('vacuum:enter-remote', '{"siid":2,"aiid":28,"type":"urn:miot-spec-v2:action:enter-remote:000028B3:xiaomi-d109gl:1","description":"Enter Remote","in":[],"out":[]}');
    this.addActionByString('vacuum:exit-remote', '{"siid":2,"aiid":29,"type":"urn:miot-spec-v2:action:exit-remote:000028B1:xiaomi-d109gl:1","description":"Exit Remote","in":[],"out":[]}');
    this.addActionByString('vacuum:get-system-info', '{"siid":2,"aiid":30,"type":"urn:miot-spec-v2:action:get-system-info:000028B2:xiaomi-d109gl:1","description":"Get System Info","in":[],"out":[]}');
    this.addActionByString('vacuum:stop-mop-wash', '{"siid":2,"aiid":31,"type":"urn:miot-spec-v2:action:stop-mop-wash:00002876:xiaomi-d109gl:1","description":"Stop Mop Wash","in":[],"out":[]}');
    this.addActionByString('vacuum:stop-dry', '{"siid":2,"aiid":32,"type":"urn:miot-spec-v2:action:stop-dry:00002878:xiaomi-d109gl:1","description":"Stop Dry","in":[],"out":[]}');
    this.addActionByString('vacuum:continue-build-map', '{"siid":2,"aiid":33,"type":"urn:miot-spec-v2:action:continue-build-map:000028BC:xiaomi-d109gl:1","description":"Continue Build Map","in":[],"out":[]}');
    this.addActionByString('vacuum:stop-build-map-and-gocharge', '{"siid":2,"aiid":34,"type":"urn:miot-spec-v2:action:stop-build-map-and-gocharge:000028BD:xiaomi-d109gl:1","description":"Stop Build Map And Gocharge","in":[],"out":[]}');
    this.addActionByString('vacuum:pause-build-map', '{"siid":2,"aiid":35,"type":"urn:miot-spec-v2:action:pause-build-map:000028BE:xiaomi-d109gl:1","description":"Pause Build Map","in":[],"out":[]}');
    this.addActionByString('vacuum:back-mop-wash', '{"siid":2,"aiid":36,"type":"urn:miot-spec-v2:action:back-mop-wash:000028BF:xiaomi-d109gl:1","description":"Back Mop Wash","in":[],"out":[]}');
    this.addActionByString('vacuum:start-zone-sweep', '{"siid":2,"aiid":37,"type":"urn:miot-spec-v2:action:start-zone-sweep:00002857:xiaomi-d109gl:1","description":"Start Zone Sweep","in":[12],"out":[]}');
    this.addActionByString('vacuum:add-user-sweep-setting', '{"siid":2,"aiid":38,"type":"urn:miot-spec-v2:action:add-user-sweep-setting:000028CB:xiaomi-d109gl:1","description":"Add User Sweep Setting","in":[42],"out":[24]}');
    this.addActionByString('vacuum:del-user-sweep-setting', '{"siid":2,"aiid":39,"type":"urn:miot-spec-v2:action:del-user-sweep-setting:000028CA:xiaomi-d109gl:1","description":"Del User Sweep Setting","in":[43],"out":[24]}');
    this.addActionByString('vacuum:modify-user-sweep-setting', '{"siid":2,"aiid":40,"type":"urn:miot-spec-v2:action:modify-user-sweep-setting:000028CC:xiaomi-d109gl:1","description":"Modify User Sweep Setting","in":[42],"out":[24]}');
    this.addActionByString('vacuum:start-user-define-sweep', '{"siid":2,"aiid":42,"type":"urn:miot-spec-v2:action:start-user-define-sweep:000028CE:xiaomi-d109gl:1","description":"Start User Define Sweep","in":[43],"out":[]}');
    this.addActionByString('vacuum:start-water-self-check', '{"siid":2,"aiid":45,"type":"urn:miot-spec-v2:action:start-water-self-check:000028D2:xiaomi-d109gl:1","description":"Start Water Self Check","in":[],"out":[]}');
    this.addActionByString('vacuum:cancel-water-self-check', '{"siid":2,"aiid":46,"type":"urn:miot-spec-v2:action:cancel-water-self-check:000028D3:xiaomi-d109gl:1","description":"Cancel Water Self Check","in":[],"out":[]}');
    this.addActionByString('vacuum:get-vacuum-route', '{"siid":2,"aiid":47,"type":"urn:miot-spec-v2:action:get-vacuum-route:000028D4:xiaomi-d109gl:1","description":"Get Vacuum Route","in":[24],"out":[24]}');
    this.addActionByString('vacuum:close-abnormal-card', '{"siid":2,"aiid":48,"type":"urn:miot-spec-v2:action:close-abnormal-card:000028E6:xiaomi-d109gl:1","description":"Close Abnormal Card","in":[24],"out":[]}');
    this.addActionByString('battery:start-charge', '{"siid":3,"aiid":1,"type":"urn:miot-spec-v2:action:start-charge:00002802:xiaomi-d109gl:1","description":"Start Charge","in":[],"out":[]}');
    this.addActionByString('identify:identify', '{"siid":6,"aiid":1,"type":"urn:miot-spec-v2:action:identify:00002801:xiaomi-d109gl:1","description":"Identify","in":[],"out":[]}');
    this.addActionByString('mop:reset-mop-life', '{"siid":9,"aiid":1,"type":"urn:miot-spec-v2:action:reset-mop-life:0000287B:xiaomi-d109gl:1","description":"Reset Mop Life","in":[],"out":[]}');
    this.addActionByString('vacuum-map:clear-map', '{"siid":10,"aiid":1,"type":"urn:miot-spec-v2:action:clear-map:000028A5:xiaomi-d109gl:1","description":"Clear Map","in":[],"out":[]}');
    this.addActionByString('vacuum-map:delete-map', '{"siid":10,"aiid":2,"type":"urn:miot-spec-v2:action:delete-map:0000285A:xiaomi-d109gl:1","description":"Delete Map","in":[6],"out":[]}');
    this.addActionByString('vacuum-map:set-map', '{"siid":10,"aiid":3,"type":"urn:miot-spec-v2:action:set-map:000028A6:xiaomi-d109gl:1","description":"Set Map","in":[6],"out":[]}');
    this.addActionByString('vacuum-map:save-map', '{"siid":10,"aiid":4,"type":"urn:miot-spec-v2:action:save-map:000028A7:xiaomi-d109gl:1","description":"Save Map","in":[],"out":[]}');
    this.addActionByString('vacuum-map:auto-room-partition', '{"siid":10,"aiid":5,"type":"urn:miot-spec-v2:action:auto-room-partition:000028A8:xiaomi-d109gl:1","description":"Auto Room Partition","in":[],"out":[]}');
    this.addActionByString('vacuum-map:set-map-name', '{"siid":10,"aiid":6,"type":"urn:miot-spec-v2:action:set-map-name:000028A9:xiaomi-d109gl:1","description":"Set Map Name","in":[8],"out":[]}');
    this.addActionByString('vacuum-map:update-properties-data', '{"siid":10,"aiid":7,"type":"urn:miot-spec-v2:action:update-properties-data:000028D7:xiaomi-d109gl:1","description":"Update Properties Data","in":[],"out":[]}');
    this.addActionByString('vacuum-map:restore-map', '{"siid":10,"aiid":8,"type":"urn:miot-spec-v2:action:restore-map:000028F7:xiaomi-d109gl:1","description":"Restore Map","in":[6],"out":[]}');
    this.addActionByString('brush-cleaner:reset-brush-life', '{"siid":12,"aiid":1,"type":"urn:miot-spec-v2:action:reset-brush-life:00002830:xiaomi-d109gl:1","description":"Reset Brush Life","in":[],"out":[]}');
    this.addActionByString('brush-cleaner13:reset-brush-life', '{"siid":13,"aiid":1,"type":"urn:miot-spec-v2:action:reset-brush-life:00002830:xiaomi-d109gl:1","description":"Reset Brush Life","in":[],"out":[]}');
    this.addActionByString('filter:reset-filter-life', '{"siid":14,"aiid":1,"type":"urn:miot-spec-v2:action:reset-filter-life:00002803:xiaomi-d109gl:1","description":"Reset Filter Life","in":[],"out":[]}');
    this.addActionByString('voice-management:download-voice', '{"siid":15,"aiid":1,"type":"urn:miot-spec-v2:action:download-voice:000028D6:xiaomi-d109gl:1","description":"Download Voice","in":[1,5,6],"out":[]}');
    this.addActionByString('voice-management:get-download-status', '{"siid":15,"aiid":2,"type":"urn:miot-spec-v2:action:get-download-status:000028D8:xiaomi-d109gl:1","description":"Get Download Status","in":[],"out":[1,2,3,4]}');
    this.addActionByString('detergent-management:reset-detergent-management-level', '{"siid":18,"aiid":1,"type":"urn:miot-spec-v2:action:reset-detergent-management-level:000028DC:xiaomi-d109gl:1","description":"Reset Detergent Management Level","in":[],"out":[]}');
    this.addActionByString('dust-bag:reset-dust-bag-life', '{"siid":19,"aiid":1,"type":"urn:miot-spec-v2:action:reset-dust-bag-life:000028DB:xiaomi-d109gl:1","description":"Reset Dust Bag Life","in":[],"out":[]}');
    this.addActionByString('custom:get-history-obj', '{"siid":20,"aiid":1,"type":"urn:xiaomi-spec:action:get-history-obj:00002801:xiaomi-d109gl:1","description":"get-history-obj","in":[2],"out":[1]}');
    this.addActionByString('custom:get-user-define', '{"siid":20,"aiid":2,"type":"urn:xiaomi-spec:action:get-user-define:00002802:xiaomi-d109gl:1","description":"get-user-define","in":[2],"out":[1]}');
    this.addActionByString('custom:set-stop-upload-map', '{"siid":20,"aiid":3,"type":"urn:xiaomi-spec:action:set-stop-upload-map:00002803:xiaomi-d109gl:1","description":"set-stop-upload-map","in":[2],"out":[]}');
  }

  initDeviceEvents() {
    this.addEventByString('vacuum:build-map-complete', '{"siid":2,"eiid":1,"type":"urn:miot-spec-v2:event:build-map-complete:0000503B:xiaomi-d109gl:1","description":"Build Map Complete","arguments":[]}');
    this.addEventByString('vacuum:sweep-complete', '{"siid":2,"eiid":2,"type":"urn:miot-spec-v2:event:sweep-complete:0000503A:xiaomi-d109gl:1","description":"Sweep Complete","arguments":[]}');
    this.addEventByString('vacuum:dust-arrest-complete', '{"siid":2,"eiid":3,"type":"urn:miot-spec-v2:event:dust-arrest-complete:0000503D:xiaomi-d109gl:1","description":"Dust Arrest Complete","arguments":[]}');
    this.addEventByString('vacuum:mop-wash-complete', '{"siid":2,"eiid":4,"type":"urn:miot-spec-v2:event:mop-wash-complete:0000503E:xiaomi-d109gl:1","description":"Mop Wash Complete","arguments":[]}');
    this.addEventByString('vacuum:dry-complete', '{"siid":2,"eiid":5,"type":"urn:miot-spec-v2:event:dry-complete:0000503F:xiaomi-d109gl:1","description":"Dry Complete","arguments":[]}');
  }


  /*----------========== VALUES OVERRIDES ==========----------*/

  statusChargingValue() {
    return [2, 3]; // Charging, BreakCharging
  }

  statusChargingCompletedValue() {
    return [9]; // Charged
  }


  /*----------========== PROPERTY OVERRIDES ==========----------*/

  sideBrushLeftTimeProp() {
    return this.getProperty('brush-cleaner13:brush-left-time');
  }

  sideBrushLifeLevelProp() {
    return this.getProperty('brush-cleaner13:brush-life-level');
  }


  /*----------========== ACTION OVERRIDES ==========----------*/

  resumeSweepAction() {
    return this.getAction('vacuum:continue-sweep');
  }


  /*----------========== OVERRIDES ==========----------*/

  // d109gl keeps non-zero 100xxx event/notice codes (e.g. 100008, 100030, 100031)
  // in vacuum:fault even during normal charging or cleaning. Only report a fault when
  // status is Error (15) or a 200000+ warning code (e.g. 210030) is active while not working.
  getOperationalStateFlags() {
    const flags = super.getOperationalStateFlags();
    const fault = this.supportsFaultReporting() ? Number(this.getFault()) : 0;
    const hasActiveFault = flags.isError || (!flags.isWorking && Number.isFinite(fault) && fault >= 200000);
    return {
      ...flags,
      hasFault: hasActiveFault
    };
  }

  // PowerSource.BatChargeState: 0 unknown, 1 charging, 2 fully charged, 3 not charging
  getMatterBatChargeState() {
    if (!this.hasKnownBatteryLevel()) {
      return 0;
    }
    const { isFullyCharged, isCharging } = this.getOperationalStateFlags();
    const chargingState = Number(this.getPropertyValue(this.batteryStateProp()));
    const actuallyCharging = isCharging || chargingState === 1;
    return isFullyCharged ? 2 : actuallyCharging ? 1 : 3;
  }

  getMatterOperationalError({ reachable = true } = {}) {
    if (reachable && this.supportsFaultReporting()) {
      const mapped = FAULT_ERROR_MAP[Number(this.getFault())];
      if (mapped) {
        return { ...mapped };
      }
    }
    return super.getMatterOperationalError({ reachable });
  }


}

module.exports = XiaomiVacuumD109gl;