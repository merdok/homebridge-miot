const assert = require('node:assert/strict');
const test = require('node:test');

const MiotDevice = require('../lib/protocol/MiotDevice.js');
const RobotCleanerDevice = require('../lib/modules/robotcleaner/RobotCleanerDevice.js');
const RoidmiVacuumV60 = require('../lib/modules/robotcleaner/devices/roidmi.vacuum.v60.js');
const RobotCleanerMatterAccessory = require('../lib/modules/robotcleaner/RobotCleanerMatterAccessory.js');
const {
  MATTER_RVC_RUN_MODES,
  MATTER_RVC_OPERATIONAL_STATES,
  MATTER_RVC_ERROR_STATES,
  truncateMatterString,
  normalizeMatterOperationalError,
  matterOperationalErrorFromFault
} = require('../lib/modules/robotcleaner/RobotCleanerMatterUtils.js');

const logger = { info() {}, warn() {}, error() {}, debug() {}, deepDebug() {}, table() {} };

async function createAccessory({ deviceOverrides = {}, restored = null } = {}) {
  const state = {
    flags: {},
    reachable: true,
    fault: 0,
    faultDescription: null
  };
  const updates = [];
  const device = {
    getModel: () => 'test.vacuum.v1',
    getType: () => 'RobotCleaner',
    getMiotDevice: () => ({ getDeviceId: () => '1001' }),
    supportsMopCleaning: () => false,
    supportsCombinedCleaning: () => false,
    supportsRoomCleaning: () => false,
    supportsRoomDiscovery: () => false,
    supportsIdentify: () => false,
    supportsFaultReporting: () => true,
    getFault: () => state.fault,
    getFaultDescription: () => state.faultDescription,
    getMatterOperationalError(opts) {
      return RobotCleanerDevice.prototype.getMatterOperationalError.call(this, opts);
    },
    startCleaning: async () => {},
    pauseCleaning: async () => {},
    resumeCleaning: async () => {},
    goHome: async () => {},
    isConnected: () => true,
    isLocallyConnected: () => true,
    isReachable: async () => state.reachable,
    isVacuumWorking: () => !!state.flags.isWorking,
    getOperationalStateFlags: () => state.flags,
    hasKnownBatteryLevel: () => true,
    getBatteryLevel: () => 85,
    ...deviceOverrides
  };
  const api = {
    matter: {
      deviceTypes: { RoboticVacuumCleaner: {} },
      updateAccessoryState: async (_id, cluster, values) => updates.push([cluster, values])
    }
  };
  const wrapper = new RobotCleanerMatterAccessory('Robot', device, 'test-uuid', {}, api, logger, {}, restored);
  await wrapper.init();
  return { wrapper, state, device, updates };
}

test('normalizeMatterOperationalError enforces ErrorStateLabel conformance and key order', () => {
  const standardWithLabel = normalizeMatterOperationalError({
    errorStateLabel: 'Clean water tank empty',
    errorStateId: MATTER_RVC_ERROR_STATES.WATER_TANK_EMPTY,
    errorStateDetails: 'Clean water tank is empty'
  });
  assert.deepEqual(standardWithLabel, {
    errorStateId: MATTER_RVC_ERROR_STATES.WATER_TANK_EMPTY,
    errorStateDetails: 'Clean water tank is empty'
  });
  assert.equal('errorStateLabel' in standardWithLabel, false);

  const customReversedKeys = normalizeMatterOperationalError({
    errorStateDetails: 'Vendor specific detail',
    errorStateLabel: 'Custom vendor fault',
    errorStateId: 128
  });
  assert.deepEqual(Object.keys(customReversedKeys), ['errorStateId', 'errorStateLabel', 'errorStateDetails']);
  assert.deepEqual(customReversedKeys, {
    errorStateId: 128,
    errorStateLabel: 'Custom vendor fault',
    errorStateDetails: 'Vendor specific detail'
  });

  const cleared = normalizeMatterOperationalError({ errorStateId: 0 }, { includeClears: true });
  assert.deepEqual(Object.keys(cleared), ['errorStateId', 'errorStateLabel', 'errorStateDetails']);
  assert.equal(cleared.errorStateId, 0);
  assert.equal(cleared.errorStateLabel, undefined);
  assert.equal(cleared.errorStateDetails, undefined);
});

test('truncateMatterString respects the 64-byte UTF-8 Matter limit without splitting characters', () => {
  const ascii = truncateMatterString('a'.repeat(80));
  assert.equal(Buffer.byteLength(ascii, 'utf8'), 64);

  const korean = truncateMatterString('물통이비어있습니다'.repeat(10));
  assert.ok(Buffer.byteLength(korean, 'utf8') <= 64);
  assert.equal(korean.includes('\uFFFD'), false);

  assert.equal(truncateMatterString('   '), undefined);
});

test('matterOperationalErrorFromFault maps standard fault descriptions and fallbacks', () => {
  assert.deepEqual(matterOperationalErrorFromFault({ reachable: false }), {
    errorStateId: MATTER_RVC_ERROR_STATES.UNABLE_TO_START_OR_RESUME,
    errorStateDetails: 'Robot cleaner is not reachable'
  });

  for (const [faultDescription, expectedId] of [
    ['Clean water tank is empty', MATTER_RVC_ERROR_STATES.WATER_TANK_EMPTY],
    ['Waterbox Empty', MATTER_RVC_ERROR_STATES.WATER_TANK_EMPTY],
    ['Dirty water tank full', MATTER_RVC_ERROR_STATES.DIRTY_WATER_TANK_FULL],
    ['Garbage Full', MATTER_RVC_ERROR_STATES.DUST_BIN_FULL],
    ['Garbage Out', MATTER_RVC_ERROR_STATES.DUST_BIN_MISSING],
    ['Trapped', MATTER_RVC_ERROR_STATES.STUCK],
    ['Find Charge Failed', MATTER_RVC_ERROR_STATES.FAILED_TO_FIND_CHARGING_DOCK],
    ['Low Battery Cant Clean', MATTER_RVC_ERROR_STATES.LOW_BATTERY],
    ['Cannot Arrive', MATTER_RVC_ERROR_STATES.CANNOT_REACH_TARGET_AREA],
    ['Mid Brush Err', MATTER_RVC_ERROR_STATES.BRUSH_JAMMED],
    ['Lidar Cover', MATTER_RVC_ERROR_STATES.NAVIGATION_SENSOR_OBSCURED]
  ]) {
    const mapped = matterOperationalErrorFromFault({ fault: 1, faultDescription });
    assert.equal(mapped.errorStateId, expectedId, `expected ${faultDescription} -> ${expectedId}`);
    assert.equal(mapped.errorStateDetails, faultDescription);
  }

  assert.deepEqual(matterOperationalErrorFromFault({ fault: 210030 }), {
    errorStateId: MATTER_RVC_ERROR_STATES.UNABLE_TO_START_OR_RESUME,
    errorStateDetails: 'Fault code 210030'
  });
  assert.deepEqual(matterOperationalErrorFromFault({ fault: 0 }), {
    errorStateId: MATTER_RVC_ERROR_STATES.UNABLE_TO_START_OR_RESUME
  });
});

test('RobotCleanerDevice maps MIOT fault valueList descriptions to Matter operational errors', async () => {
  const miot = new MiotDevice('192.0.2.20', 'token', '999', 'roidmi.vacuum.v60', 'Robot', logger);
  const vacuum = new RoidmiVacuumV60(miot, 'Robot', logger);
  await vacuum.initDevice();

  vacuum.faultProp().updateInternalValue(13); // Garbage Box Full
  assert.equal(vacuum.getFaultDescription(), 'Garbage Box Full');
  assert.deepEqual(vacuum.getMatterOperationalError(), {
    errorStateId: MATTER_RVC_ERROR_STATES.DUST_BIN_FULL,
    errorStateDetails: 'Garbage Box Full'
  });

  vacuum.faultProp().updateInternalValue(16); // Physical Trapped
  assert.deepEqual(vacuum.getMatterOperationalError(), {
    errorStateId: MATTER_RVC_ERROR_STATES.STUCK,
    errorStateDetails: 'Physical Trapped'
  });
});

test('RobotCleanerMatterAccessory sanitizes restored operationalError and clears stale details on recovery', async () => {
  const restored = {
    UUID: 'test-uuid',
    displayName: 'Robot',
    clusters: {
      rvcOperationalState: {
        operationalState: MATTER_RVC_OPERATIONAL_STATES.ERROR,
        operationalError: {
          errorStateId: MATTER_RVC_ERROR_STATES.WATER_TANK_EMPTY,
          errorStateLabel: 'Invalid label on standard error',
          errorStateDetails: 'Stale error'
        }
      }
    }
  };

  const { wrapper, state, updates } = await createAccessory({ restored });
  // Initial build replaces the stale restored operationalError cleanly
  assert.deepEqual(wrapper.accessory.clusters.rvcOperationalState.operationalError, {
    errorStateId: MATTER_RVC_ERROR_STATES.NO_ERROR
  });

  // Transition into error
  state.flags = { hasFault: true };
  state.fault = 210030;
  state.faultDescription = 'Clean water tank is empty';
  await wrapper._syncMatterState();

  const errorUpdate = updates.find(([cluster]) => cluster === 'rvcOperationalState');
  assert.ok(errorUpdate);
  assert.equal(errorUpdate[1].operationalState, MATTER_RVC_OPERATIONAL_STATES.ERROR);
  assert.equal(errorUpdate[1].operationalError.errorStateId, MATTER_RVC_ERROR_STATES.WATER_TANK_EMPTY);
  assert.equal(errorUpdate[1].operationalError.errorStateLabel, undefined);
  assert.equal(errorUpdate[1].operationalError.errorStateDetails, 'Clean water tank is empty');

  // Polling again with the same error does not emit duplicate updates
  updates.length = 0;
  await wrapper._syncMatterState();
  assert.equal(updates.some(([cluster]) => cluster === 'rvcOperationalState'), false);

  // Recover to docked -> clears errorStateDetails and errorStateLabel explicitly
  state.flags = { isDocked: true };
  state.fault = 0;
  state.faultDescription = null;
  await wrapper._syncMatterState();

  const recoveryUpdate = updates.find(([cluster]) => cluster === 'rvcOperationalState');
  assert.ok(recoveryUpdate);
  assert.equal(recoveryUpdate[1].operationalState, MATTER_RVC_OPERATIONAL_STATES.DOCKED);
  assert.equal(recoveryUpdate[1].operationalError.errorStateId, MATTER_RVC_ERROR_STATES.NO_ERROR);
  assert.equal('errorStateLabel' in recoveryUpdate[1].operationalError, true);
  assert.equal(recoveryUpdate[1].operationalError.errorStateLabel, undefined);
  assert.equal('errorStateDetails' in recoveryUpdate[1].operationalError, true);
  assert.equal(recoveryUpdate[1].operationalError.errorStateDetails, undefined);

  // Next poll in recovered state does not emit duplicate updates
  updates.length = 0;
  await wrapper._syncMatterState();
  assert.equal(updates.some(([cluster]) => cluster === 'rvcOperationalState'), false);
});

test('device getMatterOperationalError hook is always normalized for Matter conformance', async () => {
  const { wrapper, state, updates } = await createAccessory({
    deviceOverrides: {
      getMatterOperationalError: () => ({
        errorStateLabel: 'Disallowed on standard ID',
        errorStateId: MATTER_RVC_ERROR_STATES.WATER_TANK_EMPTY,
        errorStateDetails: 'Clean water tank is empty'
      })
    }
  });

  state.flags = { hasFault: true };
  await wrapper._syncMatterState();

  const update = updates.find(([cluster]) => cluster === 'rvcOperationalState');
  assert.ok(update);
  assert.equal(update[1].operationalError.errorStateId, MATTER_RVC_ERROR_STATES.WATER_TANK_EMPTY);
  assert.equal(update[1].operationalError.errorStateLabel, undefined);
  assert.equal(update[1].operationalError.errorStateDetails, 'Clean water tank is empty');
});

test('RobotCleanerMatterAccessory clears stale operationalError immediately after commands', async () => {
  const { wrapper, state, updates } = await createAccessory();

  const enterError = async () => {
    state.flags = { hasFault: true };
    state.fault = 210030;
    state.faultDescription = 'Clean water tank is empty';
    await wrapper._syncMatterState();
    updates.length = 0;
  };

  for (const [label, runCommand, expectedState] of [
    ['start (run mode cleaning)', () => wrapper.handleRunModeChange(MATTER_RVC_RUN_MODES.CLEANING), MATTER_RVC_OPERATIONAL_STATES.RUNNING],
    ['go home (run mode idle)', () => wrapper.handleRunModeChange(MATTER_RVC_RUN_MODES.IDLE), MATTER_RVC_OPERATIONAL_STATES.SEEKING_CHARGER],
    ['pause', () => wrapper.handlePause(), MATTER_RVC_OPERATIONAL_STATES.PAUSED],
    ['resume', () => wrapper.handleResume(), MATTER_RVC_OPERATIONAL_STATES.RUNNING],
    ['goHome', () => wrapper.handleGoHome(), MATTER_RVC_OPERATIONAL_STATES.SEEKING_CHARGER]
  ]) {
    await enterError();
    await runCommand();

    const update = updates.find(([cluster]) => cluster === 'rvcOperationalState');
    assert.ok(update, `expected rvcOperationalState update after ${label}`);
    assert.equal(update[1].operationalState, expectedState, `expected state ${expectedState} after ${label}`);
    assert.ok(update[1].operationalError, `expected operationalError clear after ${label}`);
    assert.equal(update[1].operationalError.errorStateId, MATTER_RVC_ERROR_STATES.NO_ERROR);
    assert.equal('errorStateLabel' in update[1].operationalError, true);
    assert.equal(update[1].operationalError.errorStateLabel, undefined);
    assert.equal('errorStateDetails' in update[1].operationalError, true);
    assert.equal(update[1].operationalError.errorStateDetails, undefined);
  }
});
