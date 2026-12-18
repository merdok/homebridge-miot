const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const MiCloud = require('../lib/protocol/micloud/MiCloud.js');
const MiCloudConfig = require('../lib/protocol/micloud/MiCloudConfig.js');
const MiCloudReachability = require('../lib/protocol/micloud/MiCloudReachability.js');
const MiCloudSession = require('../lib/protocol/micloud/MiCloudSession.js');

const logger = { info() {}, warn() {}, error() {}, debug() {}, deepDebug() {} };
const session = serviceToken => ({ ssecurity: 'security', userId: '1', serviceToken });

// a session that answers getDevice with the given result, counting the checks
function fakeSession(answer) {
  const session = { checks: 0 };
  session.run = async operation => {
    session.checks++;
    return operation({ getDevice: async () => (typeof answer === 'function' ? answer() : answer) });
  };
  return session;
}

test('the reachability answer is kept for 30 seconds unless forced', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000000 });
  const reachability = new MiCloudReachability(logger);
  const session = fakeSession({ isOnline: true });
  assert.equal(await reachability.isReachable('42', session), true);
  assert.equal(await reachability.isReachable('42', session), true);
  assert.equal(session.checks, 1, 'kept');

  t.mock.timers.tick(30001);
  assert.equal(await reachability.isReachable('42', session), true);
  assert.equal(session.checks, 2, 'checked again after 30 seconds');
  assert.equal(await reachability.isReachable('42', session, true), true);
  assert.equal(session.checks, 3, 'forced');
});

test('checks at the same time share one request', async () => {
  const reachability = new MiCloudReachability(logger);
  let answer;
  const pending = new Promise(resolve => { answer = resolve; });
  const session = fakeSession(() => pending);
  const both = Promise.all([reachability.isReachable('42', session), reachability.isReachable('42', session)]);
  answer({ isOnline: true });
  assert.deepEqual(await both, [true, true]);
  assert.equal(session.checks, 1);
});

test('an offline, missing or failing device is not reachable', async () => {
  assert.equal(await new MiCloudReachability(logger).isReachable('42', fakeSession({ isOnline: false })), false);
  assert.equal(await new MiCloudReachability(logger).isReachable('42', fakeSession(null)), false);
  assert.equal(await new MiCloudReachability(logger).isReachable('42', fakeSession(() => { throw new Error('offline'); })), false);
});

test('a refreshed session is saved to the session file when the user opted in', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'miot-session-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const cachedSessionFile = path.join(dir, 'cachedSession');
  const config = new MiCloudConfig({
    device: { useCachedSession: true, username: 'u', password: 'p' },
    cachedSession: session('expired'),
    cachedSessionFile
  });
  t.mock.method(MiCloud.prototype, 'login', async function () { this.setServiceToken(session('fresh')); });
  let calls = 0;
  const result = await new MiCloudSession(config, logger).run(async miCloud => {
    calls++;
    if (miCloud.serviceToken === 'expired') throw new Error('expired session');
    return 'done';
  });
  assert.equal(result, 'done');
  assert.equal(calls, 2);
  assert.equal(JSON.parse(await fs.readFile(cachedSessionFile, 'utf8')).serviceToken, 'fresh');
  assert.equal(config.getCachedSession().serviceToken, 'fresh');
});
