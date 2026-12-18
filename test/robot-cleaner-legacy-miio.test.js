const assert = require('node:assert/strict');
const test = require('node:test');

const MiotDevice = require('../lib/protocol/MiotDevice.js');
const RobotCleanerDevice = require('../lib/modules/robotcleaner/RobotCleanerDevice.js');

// Older Roborock robots do not answer MIoT property requests over the local network. The robot
// cleaner then reads its state with the legacy miIO get_status method, finds rooms with
// get_room_mapping and locates itself with find_me. These tests pin that behaviour.

const noopLogger = { info() {}, warn() {}, error() {}, debug() {}, deepDebug() {}, table() {} };

const STATUS = { idle: 1, sweeping: 2, paused: 3, goCharging: 4, charging: 5, error: 6 };

// miio answers: method name -> result, or a function(params) returning a result or throwing
function makeLegacyRobot(miio = {}) {
  const md = new MiotDevice('192.0.2.60', 'token', 'devid', 'roborock.vacuum.s5', 'Robot', noopLogger);
  md.createServiceByString('{"siid":2,"type":"urn:miot-spec-v2:service:vacuum:00007810:roborock-s5:1","description":"Robot Cleaner"}');
  md.addPropertyByString('vacuum:status', JSON.stringify({
    siid: 2, piid: 1, type: 'urn:miot-spec-v2:property:status:00000007:roborock-s5:1', description: 'Status', format: 'uint8', access: ['read', 'notify'],
    valueList: [
      { value: STATUS.idle, description: 'Idle' }, { value: STATUS.sweeping, description: 'Sweeping' },
      { value: STATUS.paused, description: 'Paused' }, { value: STATUS.goCharging, description: 'Go Charging' },
      { value: STATUS.charging, description: 'Charging' }, { value: STATUS.error, description: 'Error' }
    ]
  }));
  md.addPropertyByString('vacuum:mode', '{"siid":2,"piid":2,"type":"urn:miot-spec-v2:property:mode:00000008:roborock-s5:1","description":"Mode","format":"uint8","access":["read","write","notify"],"valueList":[{"value":101,"description":"Quiet"},{"value":102,"description":"Balanced"}]}');
  md.addPropertyByString('vacuum:fault', '{"siid":2,"piid":3,"type":"urn:miot-spec-v2:property:fault:00000009:roborock-s5:1","description":"Fault","format":"uint8","access":["read","notify"]}');
  md.createServiceByString('{"siid":3,"type":"urn:miot-spec-v2:service:battery:00007805:roborock-s5:1","description":"Battery"}');
  md.addPropertyByString('battery:battery-level', '{"siid":3,"piid":1,"type":"urn:miot-spec-v2:property:battery-level:00000014:roborock-s5:1","description":"Battery Level","format":"uint8","access":["read","notify"],"valueRange":[0,100,1]}');
  md.addPropertyByString('battery:charging-state', '{"siid":3,"piid":2,"type":"urn:miot-spec-v2:property:charging-state:00000015:roborock-s5:1","description":"Charging State","format":"uint8","access":["read","notify"],"valueList":[{"value":1,"description":"Charging"},{"value":2,"description":"Not Charging"}]}');

  const sent = [];
  md.localConnected = true;
  md.shouldUseMiCloud = () => false;
  md.miioProtocol = {
    devices: {},
    async send(ip, method, params) {
      sent.push([ip, method, params]);
      const answer = miio[method];
      if (answer === undefined) throw { code: -32601, message: 'unknown_method' }; // like MiioProtocol for an error answer
      return typeof answer === 'function' ? answer(params) : answer;
    },
    async getInfo() {
      if (miio['miIO.info']) return miio['miIO.info'];
      throw new Error('miIO.info timed out');
    },
    getDevice(ip) { return this.devices[ip] || (this.devices[ip] = {}); }
  };

  const robot = new RobotCleanerDevice(md, 'Robot', noopLogger);
  return { md, robot, sent };
}

const props = md => ['vacuum:status', 'vacuum:mode', 'vacuum:fault', 'battery:battery-level', 'battery:charging-state']
  .map(name => md.getProperty(name).getReadProtocolObjForDid('devid'));

test('robot cleaners register the legacy readers on the MiotDevice', async t => {
  const { md, robot } = makeLegacyRobot();
  t.mock.method(Object.getPrototypeOf(RobotCleanerDevice.prototype), 'initDevice', async () => {});
  await robot.initDevice(10);
  assert.equal(typeof md.localPropertyReader, 'function');
  assert.equal(typeof md.localDeviceInfoReader, 'function');
});

test('when get_properties is unknown, the properties are read with get_status', async t => {
  const { md, robot, sent } = makeLegacyRobot({
    get_properties: 'unknown_method',
    get_status: [{ state: 5, fan_power: 102, battery: 87 }]
  });
  t.mock.method(Object.getPrototypeOf(RobotCleanerDevice.prototype), 'initDevice', async () => {});
  await robot.initDevice(10);

  const result = await md.getMiotProperties(props(md));
  assert.deepEqual(sent.map(call => call[1]), ['get_properties', 'get_status']);
  assert.deepEqual(result, [
    { code: 0, value: STATUS.sweeping },
    { code: 0, value: 102 },
    { code: -1 }, // no legacy value for the fault
    { code: 0, value: 87 },
    { code: 0, value: 2 } // not charging
  ]);
  assert.equal(robot.legacyMiioSupported, true);
});

test('a failing get_properties also falls back to get_status', async t => {
  const { md, robot } = makeLegacyRobot({
    get_properties: () => { throw new Error('timeout'); },
    get_status: [{ state: 8, battery: 100 }]
  });
  t.mock.method(Object.getPrototypeOf(RobotCleanerDevice.prototype), 'initDevice', async () => {});
  await robot.initDevice(10);
  const [status, , , , charging] = await md.getMiotProperties(props(md));
  assert.deepEqual(status, { code: 0, value: STATUS.charging });
  assert.deepEqual(charging, { code: 0, value: 1 });
});

test('a device that answers get_properties is not asked for get_status', async t => {
  const answer = [{ siid: 2, piid: 1, code: 0, value: STATUS.idle }];
  const { md, robot, sent } = makeLegacyRobot({ get_properties: answer, get_status: [{ state: 5 }] });
  t.mock.method(Object.getPrototypeOf(RobotCleanerDevice.prototype), 'initDevice', async () => {});
  await robot.initDevice(10);
  assert.deepEqual(await md.getMiotProperties(props(md)), answer);
  assert.deepEqual(sent.map(call => call[1]), ['get_properties']);
});

test('the legacy states map to the robot status values', () => {
  const { robot } = makeLegacyRobot();
  const cases = [[5, 'sweeping'], [11, 'sweeping'], [17, 'sweeping'], [18, 'sweeping'], [10, 'paused'],
    [6, 'goCharging'], [8, 'charging'], [12, 'error'], [3, 'idle'], [undefined, 'idle']];
  for (const [state, status] of cases) {
    assert.equal(robot._mapLegacyMiioState(state), STATUS[status], `state ${state}`);
  }
});

test('when miIO.info fails, get_status identifies the robot with the known model', async t => {
  const { md, robot } = makeLegacyRobot({ get_status: [{ state: 8 }] });
  t.mock.method(Object.getPrototypeOf(RobotCleanerDevice.prototype), 'initDevice', async () => {});
  await robot.initDevice(10);
  const info = await md._getLocalDeviceInfo();
  assert.deepEqual(info, { model: 'roborock.vacuum.s5', fw_ver: 'unknown' });
  assert.equal(md.miioProtocol.getDevice('192.0.2.60').deviceInfo, info, 'cached for getDeviceInfo()');
});

test('when miIO.info and get_status fail, identifying fails with the get_status error', async t => {
  const { md, robot } = makeLegacyRobot({ get_status: () => { throw new Error('no status'); } });
  t.mock.method(Object.getPrototypeOf(RobotCleanerDevice.prototype), 'initDevice', async () => {});
  await robot.initDevice(10);
  await assert.rejects(() => md._getLocalDeviceInfo(), /no status/);
});

test('detectLocalCapabilities finds get_status and get_room_mapping', async () => {
  const { robot } = makeLegacyRobot({ get_status: [{ state: 8 }], get_room_mapping: [[16, '1'], [17, '2']] });
  assert.equal(robot.supportsIdentify(), false);
  await robot.detectLocalCapabilities();
  assert.equal(robot.legacyMiioSupported, true);
  assert.equal(robot.legacyRoomMappingSupported, true);
  assert.equal(robot.supportsIdentify(), true, 'find_me can be used');
  assert.equal(robot.supportsRoomCleaning(), true);
});

test('detectLocalCapabilities finds nothing on a robot without the legacy methods', async () => {
  const { robot } = makeLegacyRobot();
  await robot.detectLocalCapabilities();
  assert.equal(robot.legacyMiioSupported, false);
  assert.equal(robot.legacyRoomMappingSupported, false);
});

test('detectLocalCapabilities does nothing without a local connection', async () => {
  const { md, robot, sent } = makeLegacyRobot({ get_status: [{ state: 8 }] });
  md.localConnected = false;
  await robot.detectLocalCapabilities();
  assert.deepEqual(sent, []);
  assert.equal(robot.legacyMiioSupported, false);
});

test('identify falls back to find_me', async () => {
  const { robot, sent } = makeLegacyRobot({ find_me: ['ok'] });
  assert.deepEqual(await robot.identify(), ['ok']);
  assert.deepEqual(sent.map(call => call[1]), ['find_me']);
});

test('rooms are discovered with get_room_mapping over the local network', async () => {
  const { robot, sent } = makeLegacyRobot({ get_room_mapping: [[16, '1'], [17, '2']] });
  const rooms = await robot._tryDiscoverLegacyRooms();
  assert.deepEqual(sent.map(call => call[1]), ['get_room_mapping']);
  assert.deepEqual(rooms.map(room => String(room.id)), ['16', '17']);
  assert.equal(robot.legacyRoomMappingSupported, true);
});

test('a MiCloud robot that also has a local connection sends its commands through the MiCloud', { todo: 'the robot cleaner sends locally first; fixed when it uses the MiotDevice routing' }, async () => {
  const { md, robot, sent } = makeLegacyRobot();
  md.addActionByString('vacuum:start-sweep', '{"siid":2,"aiid":1,"type":"urn:miot-spec-v2:action:start-sweep:00002804:roborock-s5:1","description":"Start Sweep","in":[],"out":[]}');
  const cloudCalls = [];
  md.shouldUseMiCloud = () => true;
  md.isConnectedToCloud = () => true;
  md.miCloud = { miotAction: async params => { cloudCalls.push(params); return { code: 0 }; } };
  await robot.fireActionStrict(robot.startSweepAction());
  assert.deepEqual(sent, []);
  assert.equal(cloudCalls.length, 1);
});
