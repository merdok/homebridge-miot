const assert = require('node:assert/strict');
const test = require('node:test');
const MiotDevice = require('../lib/protocol/MiotDevice.js');
const Vacuum = require('../lib/modules/robotcleaner/devices/ijai.vacuum.v3.js');
const RobotCleanerMatterAccessory = require('../lib/modules/robotcleaner/RobotCleanerMatterAccessory.js');

const logger = { info() {}, warn() {}, error() {}, debug() {}, deepDebug() {}, table() {} };
const roomAction = (rooms, operation) => ['action', { did: '12345', siid: 7, aiid: 3, in: [
  { piid: 24, value: rooms }, { piid: 25, value: 0 }, { piid: 26, value: operation }
] }];
const actions = calls => calls.filter(([method]) => method === 'action');

async function setup() {
  const miot = new MiotDevice('192.0.2.18', 'token', '12345', 'ijai.vacuum.v3', 'Robot', logger);
  const calls = [];
  miot.connection.localConnected = true;
  miot.pollProperties = async () => {};
  miot.connection.miioProtocol.send = async (_ip, method, params) => {
    calls.push([method, params]);
    return method === 'action' ? { code: 0 } : params.map(p => ({ ...p, code: 0 }));
  };
  miot.withMiCloudSession = async () => assert.fail('Room control must not require MiCloud.');
  const vacuum = new Vacuum(miot, 'Robot', logger);
  await vacuum.initDevice();
  miot.setConnection('local');
  return { vacuum, miot, calls };
}

test('room cleaning uses set-room-clean with named inputs over LAN', async () => {
  const { vacuum, calls } = await setup();
  await vacuum.startRoomCleaning(['16', 12, '16']);
  assert.deepEqual(actions(calls), [roomAction('16,12', 1)]);
});

test('pause and resume use set-room-clean and resume the last rooms', async () => {
  const { vacuum, calls } = await setup();
  await vacuum.startRoomCleaning(['16']);
  await vacuum.pauseCleaning();
  await vacuum.resumeCleaning();
  assert.deepEqual(actions(calls), [roomAction('16', 1), roomAction('', 2), roomAction('16', 1)]);
});

test('resume after whole-home cleaning or docking does not start a room job', async () => {
  for (const before of [v => v.startCleaning(), v => v.goHome()]) {
    const { vacuum, calls } = await setup();
    await vacuum.startRoomCleaning(['16']);
    await before(vacuum);
    calls.length = 0;
    await vacuum.resumeCleaning();
    assert.equal(actions(calls).length, 1);
    assert.notEqual(actions(calls)[0][1].siid, 7);
  }
});

test('an empty selection starts whole-home cleaning and invalid room IDs are rejected', async () => {
  const { vacuum, calls } = await setup();
  await vacuum.startRoomCleaning([]);
  assert.equal(actions(calls).length, 1);
  assert.notEqual(actions(calls)[0][1].siid, 7);
  calls.length = 0;
  for (const ids of [['kitchen'], ['0'], ['-1'], ['1.5']]) {
    await assert.rejects(vacuum.startRoomCleaning(ids), /valid room IDs/);
  }
  assert.equal(actions(calls).length, 0);
});

test('set-room-clean keeps positional inputs over MiCloud', async () => {
  const { vacuum, miot } = await setup();
  const cloudCalls = [];
  miot.connection.localConnected = false;
  miot.connection.shouldUseMiCloud = () => true; // a robot that is set up for the MiCloud
  miot.connection.isConnectedToCloud = () => true;
  miot.connection.miCloud = { miotAction: async params => { cloudCalls.push(params); return { code: 0 }; } };
  await vacuum.startRoomCleaning(['16']);
  assert.deepEqual(cloudCalls, [{ did: '12345', siid: 7, aiid: 3, in: ['16', 0, 1] }]);
});

test('informational fault codes are not reported while the robot is active or docked', async () => {
  const { vacuum } = await setup();
  const flagsFor = (status, fault) => {
    vacuum.statusProp().updateInternalValue(status);
    vacuum.faultProp().updateInternalValue(fault);
    return vacuum.getOperationalStateFlags();
  };
  assert.equal(flagsFor(vacuum.statusChargingValue(), 2105).hasFault, false);
  assert.equal(flagsFor(vacuum.statusSweepingValue(), 2108).hasFault, false);
  assert.equal(flagsFor(vacuum.statusIdleValue(), 2108).hasFault, true);
});

test('the Matter battery charge state follows the charging status', async () => {
  const { vacuum } = await setup();
  const chargeStateFor = (status, battery) => {
    vacuum.statusProp().updateInternalValue(status);
    vacuum.batteryLevelProp().updateInternalValue(battery);
    return vacuum.getMatterBatChargeState();
  };
  assert.equal(chargeStateFor(vacuum.statusChargingValue(), 80), 1);
  assert.equal(chargeStateFor(vacuum.statusChargingValue(), 100), 2);
  assert.equal(chargeStateFor(vacuum.statusSweepingValue(), 80), 3);
});

test('the Matter power source publishes the charge state only when the device provides it', () => {
  const powerSourceFor = device => new RobotCleanerMatterAccessory('Robot', {
    getModel: () => 'test.vacuum',
    hasKnownBatteryLevel: () => true,
    getBatteryLevel: () => 80,
    ...device
  }, 'test-robot', {}, { matter: { clusterNames: {} } }, logger)._buildPowerSourceCluster();
  assert.equal(powerSourceFor({ getMatterBatChargeState: () => 1 }).batChargeState, 1);
  assert.equal(powerSourceFor({}).batChargeState, undefined);
});

test('a room job is forgotten once the robot is back on the dock, so resume does not restart it', async () => {
  const { vacuum, calls } = await setup();
  const poll = status => {
    vacuum.statusProp().updateInternalValue(status);
    vacuum.allPropertiesUpdated();
  };
  await vacuum.startRoomCleaning(['16']);
  poll(vacuum.statusChargingValue()); // still on the dock right after the start command
  poll(vacuum.statusSweepingValue());
  poll(vacuum.statusChargingValue()); // the room job finished and the robot docked on its own
  calls.length = 0;
  await vacuum.resumeCleaning(); // e.g. a whole-home job started from the Mi Home app and paused
  assert.equal(actions(calls).length, 1);
  assert.notEqual(actions(calls)[0][1].siid, 7);
});

test('a paused room job is still resumed after the status polls', async () => {
  const { vacuum, calls } = await setup();
  const poll = status => {
    vacuum.statusProp().updateInternalValue(status);
    vacuum.allPropertiesUpdated();
  };
  await vacuum.startRoomCleaning(['16']);
  poll(vacuum.statusChargingValue());
  poll(vacuum.statusSweepingValue());
  await vacuum.pauseCleaning();
  poll(vacuum.statusPausedValue());
  await vacuum.resumeCleaning();
  assert.deepEqual(actions(calls).slice(-1), [roomAction('16', 1)]);
});
