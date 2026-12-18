const assert = require('node:assert/strict');
const test = require('node:test');

const MiotDevice = require('../lib/protocol/MiotDevice.js');
const XiaomiVacuumD109gl = require('../lib/modules/robotcleaner/devices/xiaomi.vacuum.d109gl.js');
const RobotCleanerMatterAccessory = require('../lib/modules/robotcleaner/RobotCleanerMatterAccessory.js');
const {
  MATTER_RVC_OPERATIONAL_STATES,
  MATTER_RVC_ERROR_STATES
} = require('../lib/modules/robotcleaner/RobotCleanerMatterUtils.js');

const logger = { info() {}, warn() {}, error() {}, debug() {}, deepDebug() {}, table() {} };

async function setup() {
  const miot = new MiotDevice('192.0.2.55', 'token', '1150595923', 'xiaomi.vacuum.d109gl', 'X20 Max', logger);
  const calls = [];
  miot.connection.localConnected = true;
  miot.pollProperties = async () => {};
  miot.connection.miioProtocol.send = async (_ip, method, params) => {
    calls.push([method, params]);
    return method === 'action' ? { code: 0 } : params.map(p => ({ ...p, code: 0 }));
  };
  const vacuum = new XiaomiVacuumD109gl(miot, 'X20 Max', logger);
  await vacuum.initDevice();
  miot.setConnection('local');
  return { vacuum, miot, calls };
}

test('xiaomi.vacuum.d109gl maps fault 210030 to Matter WaterTankEmpty and falls back for unknown faults', async () => {
  const { vacuum } = await setup();

  vacuum.faultProp().updateInternalValue(210030);
  assert.deepEqual(vacuum.getMatterOperationalError(), {
    errorStateId: MATTER_RVC_ERROR_STATES.WATER_TANK_EMPTY,
    errorStateDetails: 'Clean water tank is empty'
  });

  vacuum.faultProp().updateInternalValue(999999);
  assert.deepEqual(vacuum.getMatterOperationalError(), {
    errorStateId: MATTER_RVC_ERROR_STATES.UNABLE_TO_START_OR_RESUME,
    errorStateDetails: 'Fault code 999999'
  });

  assert.deepEqual(vacuum.getMatterOperationalError({ reachable: false }), {
    errorStateId: MATTER_RVC_ERROR_STATES.UNABLE_TO_START_OR_RESUME,
    errorStateDetails: 'Robot cleaner is not reachable'
  });
});

test('xiaomi.vacuum.d109gl maps Charged status to DOCKED and uses continue-sweep on resume', async () => {
  const { vacuum, calls } = await setup();

  vacuum.statusProp().updateInternalValue(9); // Charged
  vacuum.faultProp().updateInternalValue(0);
  const flags = vacuum.getOperationalStateFlags();
  assert.equal(flags.isDocked, true);
  assert.equal(flags.isFullyCharged, true);

  await vacuum.resumeCleaning();
  const resumeAction = calls.find(([method]) => method === 'action');
  assert.ok(resumeAction);
  assert.equal(resumeAction[1].siid, 2);
  assert.equal(resumeAction[1].aiid, 8); // vacuum:continue-sweep
});

test('RobotCleanerMatterAccessory publishes WaterTankEmpty (68) for d109gl fault 210030 and clears on recovery', async () => {
  const { vacuum } = await setup();
  const updates = [];
  const api = {
    matter: {
      deviceTypes: { RoboticVacuumCleaner: {} },
      updateAccessoryState: async (_id, cluster, values) => updates.push([cluster, values])
    }
  };
  const wrapper = new RobotCleanerMatterAccessory('X20 Max', vacuum, 'uuid-d109gl', {}, api, logger);
  await wrapper.init();

  vacuum.statusProp().updateInternalValue(15); // Error
  vacuum.faultProp().updateInternalValue(210030);
  await wrapper._syncMatterState();

  const errUpdate = updates.find(([cluster]) => cluster === 'rvcOperationalState');
  assert.ok(errUpdate);
  assert.equal(errUpdate[1].operationalState, MATTER_RVC_OPERATIONAL_STATES.ERROR);
  assert.equal(errUpdate[1].operationalError.errorStateId, MATTER_RVC_ERROR_STATES.WATER_TANK_EMPTY);
  assert.equal(errUpdate[1].operationalError.errorStateLabel, undefined);
  assert.equal(errUpdate[1].operationalError.errorStateDetails, 'Clean water tank is empty');

  updates.length = 0;
  vacuum.statusProp().updateInternalValue(9); // Charged
  vacuum.faultProp().updateInternalValue(0);
  await wrapper._syncMatterState();

  const recUpdate = updates.find(([cluster]) => cluster === 'rvcOperationalState');
  assert.ok(recUpdate);
  assert.equal(recUpdate[1].operationalState, MATTER_RVC_OPERATIONAL_STATES.DOCKED);
  assert.equal(recUpdate[1].operationalError.errorStateId, MATTER_RVC_ERROR_STATES.NO_ERROR);
  assert.equal(recUpdate[1].operationalError.errorStateDetails, undefined);
});
