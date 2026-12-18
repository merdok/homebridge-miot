const assert = require('node:assert/strict');
const test = require('node:test');

const MiCloudConfig = require('../lib/protocol/micloud/MiCloudConfig.js');

// The MiCloud settings of a device: the device part wins over the global one, also when it is
// set to false or empty.

test('a device setting wins over the global one', () => {
  const config = new MiCloudConfig({
    global: { username: 'global-user', password: 'pw', country: 'de', forceMiCloud: true, timeout: 5000 },
    device: { username: 'device-user', forceMiCloud: false }
  });
  assert.equal(config.getUsername(), 'device-user');
  assert.equal(config.getPassword(), 'pw', 'from the global config');
  assert.equal(config.getCountry(), 'de');
  assert.equal(config.getTimeout(), 5000);
  assert.equal(config.isForced(), false, 'false in the device config wins');
});

test('without settings there are defaults and no login', () => {
  for (const config of [new MiCloudConfig(), new MiCloudConfig(null), new MiCloudConfig({})]) {
    assert.equal(config.getUsername(), null);
    assert.equal(config.getCountry(), 'cn');
    assert.equal(config.isForced(), false);
    assert.equal(config.hasCredentials(), false);
    assert.equal(config.canLogIn(), false);
  }
});

test('a cached session can only be used when the user opted in', () => {
  const session = { serviceToken: 'token' };
  assert.equal(new MiCloudConfig({ cachedSession: session }).hasUsableCachedSession(), false);
  const config = new MiCloudConfig({ global: { useCachedSession: true }, cachedSession: session });
  assert.equal(config.hasUsableCachedSession(), true);
  assert.equal(config.canLogIn(), true, 'without credentials');
  assert.equal(new MiCloudConfig({ device: { username: 'u', password: 'p' } }).canLogIn(), true, 'with credentials');
});

test('a new session is written into the config object it was given', () => {
  const raw = { cachedSessionFile: '/prefs/.miot_micloud/cachedSession' };
  const config = new MiCloudConfig(raw);
  config.setCachedSession({ serviceToken: 'fresh' });
  assert.deepEqual(raw.cachedSession, { serviceToken: 'fresh' });
  assert.equal(config.getCachedSessionFile(), '/prefs/.miot_micloud/cachedSession');
});
