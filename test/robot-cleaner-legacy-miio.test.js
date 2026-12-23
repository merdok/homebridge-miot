const assert = require('node:assert/strict');
const test = require('node:test');

const Events = require('../lib/constants/Events.js');
const MiotDevice = require('../lib/protocol/MiotDevice.js');
const RobotCleanerDevice = require('../lib/modules/robotcleaner/RobotCleanerDevice.js');

// Older Roborock robots do not answer MIoT property requests over the local network. The robot
// cleaner then reads its state with the legacy miIO get_status method, finds rooms with
// get_room_mapping and locates itself with find_me. These tests pin that behaviour.

const noopLogger = { info() {}, warn() {}, error() {}, debug() {}, deepDebug() {}, table() {} };
const makeLogger = warnings => ({ ...noopLogger, warn: message => warnings.push(String(message)) });

const STATUS = { idle: 1, sweeping: 2, paused: 3, goCharging: 4, charging: 5, error: 6 };

// miio answers: method name -> result, or a function(params) returning a result or throwing
function makeLegacyRobot(miio = {}) {
  const warnings = [];
  const md = new MiotDevice('192.0.2.60', 'token', 'devid', 'roborock.vacuum.s5', 'Robot', makeLogger(warnings));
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
  md.connection.localConnected = true;
  md.connection.shouldUseMiCloud = () => false;
  md.connection.miioProtocol = {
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

  const robot = new RobotCleanerDevice(md, 'Robot', makeLogger(warnings));
  return { md, robot, sent, warnings };
}

// sets the robot up like the plugin and starts the polling; the timers are mocked
async function startPolling(t, robot, md) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  t.after(() => md.stop());
  await robot.initDevice();
  md.started = true; // as after startPropertyPolling()
  await md._startPropertyPolling();
  await flush(); // the robot answers the event and the polling starts again with get_status
}

const flush = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); };

test('the robot cleaner does not hook into the MiotDevice', () => {
  const { md } = makeLegacyRobot();
  assert.equal(md.setLocalPropertyReader, undefined);
  assert.equal(md.setLocalDeviceInfoReader, undefined);
});

test('when get_properties is unknown, the robot reads its state with get_status', async t => {
  const { md, robot, sent, warnings } = makeLegacyRobot({
    get_properties: 'unknown_method',
    get_status: [{ state: 5, fan_power: 102, battery: 87 }]
  });
  let initialFetch = 0;
  md.on(Events.MIOT_DEVICE_INITIAL_PROPERTY_FETCH_DONE, () => initialFetch++);
  await startPolling(t, robot, md);

  assert.deepEqual(sent.map(call => call[1]), ['get_properties', 'get_status']);
  assert.equal(md.getProperty('vacuum:status').getValue(), STATUS.sweeping);
  assert.equal(md.getProperty('vacuum:mode').getValue(), 102);
  assert.equal(md.getProperty('battery:battery-level').getValue(), 87);
  assert.equal(md.getProperty('battery:charging-state').getValue(), 2, 'not charging');
  assert.equal(md.getProperty('vacuum:fault').isValueInitial, true, 'no legacy value for the fault');
  assert.equal(initialFetch, 1, 'reported like the initial property fetch');
  assert.equal(robot.legacyMiioSupported, true);
  assert.deepEqual(warnings, []);
});

test('an unknown_method error answer to get_properties also falls back to get_status', async t => {
  const { md, robot } = makeLegacyRobot({ get_status: [{ state: 8, battery: 100 }] }); // get_properties throws unknown_method
  await startPolling(t, robot, md);
  assert.equal(md.getProperty('vacuum:status').getValue(), STATUS.charging);
  assert.equal(md.getProperty('battery:charging-state').getValue(), 1);
});

test('get_status is read again with the polling interval until the device is stopped', async t => {
  let state = 8;
  const { md, robot, sent } = makeLegacyRobot({ get_properties: 'unknown_method', get_status: () => [{ state }] });
  let polls = 0;
  md.on(Events.MIOT_DEVICE_ALL_PROPERTIES_UPDATED, () => polls++);
  await startPolling(t, robot, md);

  state = 5;
  t.mock.timers.tick(md.getPollingInterval());
  await flush();
  assert.equal(md.getProperty('vacuum:status').getValue(), STATUS.sweeping);
  assert.equal(polls, 1);

  md.stop();
  t.mock.timers.tick(md.getPollingInterval());
  t.mock.timers.tick(md.getPollingInterval());
  await flush();
  assert.equal(sent.filter(call => call[1] === 'get_status').length, 2, 'no reads after stop()');
  assert.equal(md.updateDevicePropertiesInterval, undefined);
});

test('a robot that stops answering get_status is disconnected and polled again once it answers', async t => {
  let online = true;
  const { md, robot } = makeLegacyRobot({
    get_properties: 'unknown_method',
    get_status: () => { if (!online) throw new Error('Call to device timed out'); return [{ state: 8 }]; }
  });
  md.connection._connectToLocalDevice = async () => { md.connection.localConnected = true; };
  let disconnected = 0;
  md.on(Events.MIOT_DEVICE_DISCONNECTED, () => disconnected++);
  await startPolling(t, robot, md);

  online = false;
  for (let i = 0; i < 4; i++) {
    t.mock.timers.tick(md.getPollingInterval());
    await flush();
  }
  assert.equal(disconnected, 1, 'shown as not reachable');
  assert.equal(md.isConnected(), false);

  online = true;
  t.mock.timers.tick(md.connection.getReconnectInterval());
  await flush();
  assert.equal(md.isConnected(), true);
  assert.ok(md.updateDevicePropertiesInterval, 'polled with get_status again');
});

test('a device that answers get_properties is not asked for get_status', async t => {
  const { md, robot, sent } = makeLegacyRobot({
    get_properties: params => params.map(p => ({ ...p, code: 0, value: 1 })),
    get_status: [{ state: 5 }]
  });
  await startPolling(t, robot, md);
  assert.deepEqual(sent.map(call => call[1]), ['get_properties']);
  assert.equal(md.propertyReader, null);
});

test('a robot that answers neither warns and reports that it cannot be polled', async t => {
  const { md, robot, warnings } = makeLegacyRobot({ get_properties: 'unknown_method' });
  const unavailable = [];
  robot.on(Events.PROPERTY_POLLING_UNAVAILABLE, err => unavailable.push(err));
  await startPolling(t, robot, md);
  assert.equal(unavailable.length, 1);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Stopping property polling for this device/);
  assert.equal(robot.legacyMiioSupported, false);
});

test('the legacy states map to the robot status values', () => {
  const { robot } = makeLegacyRobot();
  const cases = [[5, 'sweeping'], [11, 'sweeping'], [17, 'sweeping'], [18, 'sweeping'], [10, 'paused'],
    [6, 'goCharging'], [8, 'charging'], [12, 'error'], [3, 'idle'], [undefined, 'idle']];
  for (const [state, status] of cases) {
    assert.equal(robot.legacyMiioStatus.mapState(state), STATUS[status], `state ${state}`);
  }
});

test('connecting needs miIO.info, get_status does not replace it', async () => {
  const { md, sent } = makeLegacyRobot({ get_status: [{ state: 8 }] });
  await assert.rejects(() => md.connection._getLocalDeviceInfo(), /miIO.info timed out/);
  assert.deepEqual(sent, []);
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
  md.connection.localConnected = false;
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

test('a MiCloud robot that also has a local connection sends its commands through the MiCloud', async () => {
  const { md, robot, sent } = makeLegacyRobot();
  md.addActionByString('vacuum:start-sweep', '{"siid":2,"aiid":1,"type":"urn:miot-spec-v2:action:start-sweep:00002804:roborock-s5:1","description":"Start Sweep","in":[],"out":[]}');
  const cloudCalls = [];
  md.connection.shouldUseMiCloud = () => true;
  md.connection.isConnectedToCloud = () => true;
  md.connection.miCloud = { miotAction: async params => { cloudCalls.push(params); return { code: 0 }; } };
  await robot.fireActionStrict(robot.startSweepAction());
  assert.deepEqual(sent, []);
  assert.equal(cloudCalls.length, 1);
});
