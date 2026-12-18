const assert = require('node:assert/strict');
const test = require('node:test');

const {
  getMatterConnection,
  looksLikeRobotCleaner,
  canUseMatterTransport,
  getAccessoryExposure
} = require('../lib/matter/MatterExposure.js');

const HAP_ONLY = { hap: true, matter: false };
const MATTER_ONLY = { hap: false, matter: true };
const BOTH = { hap: true, matter: true };

test('devices without a Matter accessory are always exposed through HomeKit only', () => {
  assert.deepEqual(getAccessoryExposure('Fan', 'matter', true, true), HAP_ONLY);
  assert.deepEqual(getAccessoryExposure('AirPurifier', 'both', true, true), HAP_ONLY);
});

test('a robot cleaner uses the configured Matter mode when Matter can be used', () => {
  assert.deepEqual(getAccessoryExposure('RobotCleaner', 'hap', true, true), HAP_ONLY);
  assert.deepEqual(getAccessoryExposure('RobotCleaner', 'matter', true, false), MATTER_ONLY);
  assert.deepEqual(getAccessoryExposure('RobotCleaner', 'auto', true, false), MATTER_ONLY);
  assert.deepEqual(getAccessoryExposure('RobotCleaner', 'both', true, false), BOTH);
});

test('a robot cleaner falls back to HomeKit when Matter cannot be used', () => {
  assert.deepEqual(getAccessoryExposure('RobotCleaner', 'matter', false, true), HAP_ONLY, 'Homebridge Matter not ready');
  assert.deepEqual(getAccessoryExposure('RobotCleaner', 'matter', true, false, false), HAP_ONLY, 'no local connection and no MiCloud');
  assert.deepEqual(getAccessoryExposure('RobotCleaner', 'both', false, true), HAP_ONLY, 'both keeps HomeKit');
});

test('the Matter connection setting decides which connection must work', () => {
  assert.equal(canUseMatterTransport('cloud', true, false), true);
  assert.equal(canUseMatterTransport('cloud', false, true), false);
  assert.equal(canUseMatterTransport('local', false, true), true);
  assert.equal(canUseMatterTransport('local', true, false), false);
  assert.equal(canUseMatterTransport('auto', true, false), true);
  assert.equal(canUseMatterTransport('auto', false, true), true);
  assert.equal(canUseMatterTransport('auto', false, false), false);
  assert.deepEqual(getAccessoryExposure('RobotCleaner', 'matter', true, true, false, 'local'), HAP_ONLY);
  assert.deepEqual(getAccessoryExposure('RobotCleaner', 'matter', true, false, true, 'cloud'), HAP_ONLY);
});

test('an unknown Matter connection falls back to auto with a warning', () => {
  const warnings = [];
  assert.equal(getMatterConnection({}), 'auto');
  assert.equal(getMatterConnection({ matterConnection: 'cloud' }), 'cloud');
  assert.equal(getMatterConnection({ matterConnection: 'wifi' }, { warn: msg => warnings.push(msg) }), 'auto');
  assert.deepEqual(warnings, ['Unknown matterConnection "wifi". Falling back to "auto".']);
});

test('robot cleaners are recognised by their model or type name', () => {
  assert.equal(looksLikeRobotCleaner('dreame.vacuum.p2009'), true);
  assert.equal(looksLikeRobotCleaner('Robot Cleaner'), true);
  assert.equal(looksLikeRobotCleaner('zhimi.fan.za5'), false);
  assert.equal(looksLikeRobotCleaner(undefined), false);
});
