const assert = require('node:assert/strict');
const test = require('node:test');
const RobotCleanerMatterAccessory = require('../lib/modules/robotcleaner/RobotCleanerMatterAccessory.js');
const RobotCleanerDevice = require('../lib/modules/robotcleaner/RobotCleanerDevice.js');
const RoidmiVacuumV60 = require('../lib/modules/robotcleaner/devices/roidmi.vacuum.v60.js');
const MiotDevice = require('../lib/protocol/MiotDevice.js');
const {
  MATTER_RVC_RUN_MODES,
  MATTER_RVC_OPERATIONAL_STATES,
  MATTER_RVC_ERROR_STATES
} = require('../lib/modules/robotcleaner/RobotCleanerMatterUtils.js');

const noopLogger = { info() {}, warn() {}, error() {}, debug() {}, deepDebug() {}, table() {} };

// Build a real RoidmiVacuumV60 device with fireActionStrict / startCleaning
// stubbed to record calls, so the device-level room-cleaning override is
// exercised directly (the vendor sweep:start-sweep payload must be exact).
function makeV60(calls) {
  const md = new MiotDevice('127.0.0.1', 'token', 'devid', 'roidmi.vacuum.v60', 'Robot', noopLogger);
  const d = new RoidmiVacuumV60(md, 'Robot', noopLogger);
  d.fireActionStrict = async (...args) => { calls.push(['action', ...args]); };
  d.startCleaning = async (...args) => { calls.push(['whole', ...args]); };
  return d;
}

// Accessory fixture whose device forwards startRoomCleaning to a real V60 device
// (for the end-to-end Matter path) while recording the resulting vendor calls.
function fixture(model = 'roidmi.vacuum.v60') {
  const calls = [];
  const v60 = makeV60(calls);
  const device = {
    getModel: () => model,
    isConnected: () => true,
    isLocallyConnected: () => true,
    fireActionStrict: async (...args) => { calls.push(['action', ...args]); },
    startRoomCleaning: model === 'roidmi.vacuum.v60'
      ? (ids, options) => v60.startRoomCleaning(ids, options)
      : async (...args) => { calls.push(['generic', ...args]); },
    startCleaning: async (...args) => { calls.push(['whole', ...args]); }
  };
  const config = { matterRooms: [
    { id: '10', name: 'Hall', mapId: 123456 },
    { id: '2', name: 'Kitchen', mapId: 123456 },
    { id: '3', name: 'Other floor', mapId: 654321 }
  ] };
  const accessory = new RobotCleanerMatterAccessory('Robot', device, 'test-robot', config, { matter: { clusterNames: {} } }, { info() {} });
  accessory.normalizedRooms = accessory._getNormalizedRooms();
  accessory.areaIdToRoom = accessory._createAreaIdRoomMap(accessory.normalizedRooms);
  accessory._updateClusterState = async (_cluster, state) => { calls.push(['state', state]); };
  return { accessory, device, calls };
}

async function selectRooms(accessory, ids) {
  await accessory.handleSelectAreas({ newAreas: ids.map(id => accessory.normalizedRooms.find(room => room.vendorId === id).areaId) });
}


test('Matter selection starts V60 room cleaning with the vendor action and map payload', async () => {
  const { accessory, calls } = fixture();
  await selectRooms(accessory, ['10']);
  calls.length = 0;
  await accessory.handleRunModeChange(MATTER_RVC_RUN_MODES.CLEANING);
  assert.deepEqual(calls, [
    ['action', 'sweep:start-sweep', ['2', '{"mapId":123456,"segmentId":[10]}']],
    ['state', {
      operationalState: MATTER_RVC_OPERATIONAL_STATES.RUNNING,
      operationalError: {
        errorStateId: MATTER_RVC_ERROR_STATES.NO_ERROR,
        errorStateLabel: undefined,
        errorStateDetails: undefined
      }
    }]
  ]);
});

test('multiple rooms from the same map are sent in one action', async () => {
  const { accessory, calls } = fixture();
  await selectRooms(accessory, ['10', '2']);
  calls.length = 0;
  await accessory.handleRunModeChange(MATTER_RVC_RUN_MODES.CLEANING);
  assert.deepEqual(JSON.parse(calls[0][2][1]), { mapId: 123456, segmentId: [10, 2] });
});

test('rejects missing maps, mixed maps and invalid room IDs before sending commands', async () => {
  for (const rooms of [
    [{ vendorId: '10', mapId: null }],
    [{ vendorId: '10', mapId: '' }],
    [{ vendorId: '10', mapId: 'abc' }],
    [{ vendorId: '10', mapId: '9007199254740992' }],
    [{ vendorId: '10', mapId: '123456' }, { vendorId: '2', mapId: '654321' }],
    [{ vendorId: 'bad', mapId: '123456' }],
    [{ vendorId: '0', mapId: '123456' }]
  ]) {
    const calls = [];
    const device = makeV60(calls);
    await assert.rejects(device.startRoomCleaning(rooms.map(room => room.vendorId), { vacuum: true, mop: false, rooms }));
    assert.deepEqual(calls, []);
  }
});

test('does not silently substitute vacuum for a requested mopping mode', async () => {
  const calls = [];
  const device = makeV60(calls);
  const rooms = [{ vendorId: '10', mapId: '123456' }];
  for (const vacuum of [true, false]) {
    await assert.rejects(device.startRoomCleaning(['10'], { vacuum, mop: true, rooms }), /vacuum mode only/);
  }
  assert.deepEqual(calls, []);
});

test('other models retain generic room cleaning', async () => {
  const { accessory, calls } = fixture('other.vacuum.model');
  await selectRooms(accessory, ['10']);
  calls.length = 0;
  await accessory.handleRunModeChange(MATTER_RVC_RUN_MODES.CLEANING);
  // generic call still happens; the extra rooms metadata rides in options and is ignored by the base device
  assert.equal(calls[0][0], 'generic');
  assert.deepEqual(calls[0][1], ['10']);
  assert.equal(calls[0][2].vacuum, true);
  assert.equal(calls[0][2].mop, false);
});

test('the generic device startRoomCleaning ignores the extra options.rooms metadata', async () => {
  const md = new MiotDevice('127.0.0.1', 'token', 'devid', 'test.vacuum.x', 'Robot', noopLogger);
  const base = new RobotCleanerDevice(md, 'Robot', noopLogger);
  const calls = [];
  base.executeMethodStrict = async (...args) => { calls.push(args); return {}; };
  // no vendor room-sweep actions declared -> falls through to app_segment_clean; rooms is ignored
  await base.startRoomCleaning(['10', '2'], { vacuum: true, mop: false, rooms: [{ vendorId: '10', mapId: 123456 }] });
  assert.equal(calls[0][0], 'app_segment_clean');
  assert.deepEqual(calls[0][1][0].segments, [10, 2]);
});

test('an empty selection retains whole-home cleaning', async () => {
  const { accessory, calls } = fixture();
  await accessory.handleRunModeChange(MATTER_RVC_RUN_MODES.CLEANING);
  assert.deepEqual(calls[0], ['whole', { vacuum: true, mop: false }]);
});

test('a rejected vendor command does not report the robot as running or fall back to whole-home cleaning', async () => {
  const { accessory, device, calls } = fixture();
  await selectRooms(accessory, ['10']);
  calls.length = 0;
  const failure = new Error('MIOT rejected command');
  device.startRoomCleaning = async () => { throw failure; };
  await assert.rejects(accessory.handleRunModeChange(MATTER_RVC_RUN_MODES.CLEANING), error => error === failure);
  assert.deepEqual(calls, []);
});
