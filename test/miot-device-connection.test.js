const assert = require('node:assert/strict');
const test = require('node:test');

const Connection = require('../lib/constants/Connection.js');
const MiotDevice = require('../lib/protocol/MiotDevice.js');

// The connection of a device is chosen once, before it starts, with setConnection. Without it the
// device decides: the MiCloud when the model requires it or forceMiCloud is set.

const noopLogger = { info() {}, warn() {}, error() {}, debug() {}, deepDebug() {} };

function makeDevice({ requiresMiCloud = false, forceMiCloud = false } = {}) {
  const md = new MiotDevice('192.0.2.80', 'token', '4242', 'test.vacuum.v1', 'Robot', noopLogger);
  md.setMiCloudConfig({ device: { forceMiCloud } });
  md.setRequiresMiCloud(requiresMiCloud);
  const connects = [];
  md.connection._connectToLocalDevice = async () => {
    connects.push('local');
    if (md.localFails) throw new Error('local timeout');
    md.connection.localConnected = true;
  };
  md.connection._connectToCloudDevice = async () => { connects.push('cloud'); };
  return { md, connects };
}

test('without a connection the device decides', () => {
  assert.equal(makeDevice().md.shouldUseMiCloud(), false);
  assert.equal(makeDevice({ requiresMiCloud: true }).md.shouldUseMiCloud(), true);
  assert.equal(makeDevice({ forceMiCloud: true }).md.shouldUseMiCloud(), true);
});

test('a local or cloud connection is always used', () => {
  const { md } = makeDevice({ requiresMiCloud: true, forceMiCloud: true });
  md.setConnection(Connection.LOCAL);
  assert.equal(md.shouldUseMiCloud(), false);
  md.setConnection(Connection.CLOUD);
  assert.equal(md.shouldUseMiCloud(), true);
  assert.throws(() => md.setConnection('bluetooth'), /Unknown connection/);
});

test('connect() connects the chosen way', async () => {
  const local = makeDevice({ requiresMiCloud: true });
  local.md.setConnection(Connection.LOCAL);
  await local.md.connect();
  assert.deepEqual(local.connects, ['local']);

  const cloud = makeDevice();
  cloud.md.setConnection(Connection.CLOUD);
  await cloud.md.connect();
  assert.deepEqual(cloud.connects, ['cloud']);
});

test('auto stays local when the local connection works', async () => {
  const { md, connects } = makeDevice({ requiresMiCloud: true });
  md.setConnection(Connection.AUTO);
  assert.equal(md.shouldUseMiCloud(), true, 'not tried yet: the usual way');
  await md.connect();
  assert.equal(md.shouldUseMiCloud(), false);
  await md.connect();
  assert.deepEqual(connects, ['local', 'local'], 'and stays local afterwards');
});

test('auto uses the usual way when the local connection fails', async () => {
  const { md, connects } = makeDevice({ requiresMiCloud: true });
  md.localFails = true;
  md.setConnection(Connection.AUTO);
  await assert.rejects(() => md.connect(), /local timeout/);
  assert.equal(md.shouldUseMiCloud(), true);
  await md.connect();
  assert.deepEqual(connects, ['local', 'cloud']);
});

test('a device is reachable when its requests go to the connected local device, else the MiCloud decides', async () => {
  const { md } = makeDevice();
  md.connection.localConnected = true;
  md.connection._isReachableThroughMiCloud = async () => assert.fail('not asked');
  assert.equal(await md.isReachable(), true);

  md.setConnection(Connection.CLOUD);
  md.connection.isConnectedToCloud = () => true;
  md.connection._isReachableThroughMiCloud = async () => false;
  assert.equal(await md.isReachable(), false, 'a leftover local connection does not count');
});
