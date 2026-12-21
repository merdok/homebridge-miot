const assert = require('node:assert/strict');
const test = require('node:test');

const DeviceConfig = require('../lib/platform/DeviceConfig.js');

// DeviceConfig applies the defaults of a device entry and derives its files. It needs no Homebridge.

const base = { name: 'Fan', ip: '192.168.1.20', token: 'ab'.repeat(16) };
const make = (config = {}, options = {}) => new DeviceConfig({ ...base, ...config }, { storagePath: '/hb', ...options });

test('the device identity comes from the config', () => {
  const config = make({ deviceId: '42', model: 'zhimi.fan.za5' });
  assert.equal(config.getName(), 'Fan');
  assert.equal(config.getIp(), '192.168.1.20');
  assert.equal(config.getToken(), 'ab'.repeat(16));
  assert.equal(config.getDeviceId(), '42');
  assert.equal(config.getModel(), 'zhimi.fan.za5');
  assert.deepEqual(config.getRawConfig(), { ...base, deviceId: '42', model: 'zhimi.fan.za5' });
});

test('the polling interval defaults to 15 seconds and small values are seconds', () => {
  assert.equal(make().getPollingInterval(), 15000);
  assert.equal(make({ pollingInterval: 10 }).getPollingInterval(), 10000, 'seconds');
  assert.equal(make({ pollingInterval: 499 }).getPollingInterval(), 499000, 'still seconds');
  assert.equal(make({ pollingInterval: 500 }).getPollingInterval(), 500, 'milliseconds');
  assert.equal(make({ pollingInterval: 30000 }).getPollingInterval(), 30000);
});

test('the switches have their defaults', () => {
  const defaults = make();
  assert.equal(defaults.isEnabled(), true, 'a device is enabled unless disabled');
  assert.equal(defaults.isCustomAccessory(), false);
  assert.equal(defaults.isDeepDebugLogEnabled(), false);
  assert.equal(defaults.isSilentLogEnabled(), false);
  assert.equal(defaults.isLegacyLocalControlEnabled(), false);
  assert.equal(defaults.getPropertyChunkSize(), undefined);

  const set = make({ deviceEnabled: false, customAccessory: true, deepDebugLog: true, silentLog: true, propertyChunkSize: 5, localDiscovery: true, localSubscribe: true, legacyLocalControl: true });
  assert.equal(set.isEnabled(), false);
  assert.equal(set.isCustomAccessory(), true);
  assert.equal(set.isDeepDebugLogEnabled(), true);
  assert.equal(set.isSilentLogEnabled(), true);
  assert.equal(set.getPropertyChunkSize(), 5);
  assert.equal(set.getLocalDiscovery(), true);
  assert.equal(set.getLocalSubscribe(), true);
  assert.equal(set.isLegacyLocalControlEnabled(), true);
});

test('the files are in the plugin directory of the storage path, or in prefsDir', () => {
  const config = make();
  assert.equal(config.getPrefsDir(), '/hb/.xiaomiMiot/');
  assert.equal(config.getSpecDir(), '/hb/.xiaomiMiot/spec/');
  assert.equal(config.getLocalizationDir(), '/hb/.xiaomiMiot/spec/localization/');
  assert.equal(config.getFileId(), '192168120_' + 'ab'.repeat(16));
  assert.equal(config.getDeviceInfoFile(), '/hb/.xiaomiMiot/info_192168120_' + 'ab'.repeat(16));
  assert.equal(config.getMiCloudSessionFile(), '/hb/.miot_micloud/cachedSession');

  assert.equal(make({ prefsDir: '/data/miot' }).getPrefsDir(), '/data/miot/', 'a slash is added');
  assert.equal(make({ prefsDir: '/data/miot/' }).getPrefsDir(), '/data/miot/');
  assert.equal(make({ prefsDir: '/data/miot' }).getMiCloudSessionFile(), '/hb/.miot_micloud/cachedSession', 'the session stays in the storage path');
});

test('the MiCloud config combines the global and the device config', () => {
  const global = { username: 'me' };
  const config = make({ micloud: { forceMiCloud: true } }, { globalMiCloudConfig: global });
  assert.deepEqual(config.createMiCloudConfig(), { global, device: { forceMiCloud: true }, cachedSessionFile: '/hb/.miot_micloud/cachedSession' });
  assert.deepEqual(config.createMiCloudConfig({ forceMiCloud: false }).device, { forceMiCloud: false }, 'the device part can be replaced');
  assert.notEqual(config.createMiCloudConfig(), config.createMiCloudConfig(), 'a new object each time');
});

test('the name language comes from the device, then the global config', () => {
  assert.equal(make({ nameLanguage: 'zh-Hans' }, { globalNameLanguage: 'de' }).getNameLanguage(), 'zh-Hans');
  assert.equal(make({}, { globalNameLanguage: 'de' }).getNameLanguage(), 'de');
  assert.equal(make().getNameLanguage(), null, 'none configured');
});

test('ip and token are required', () => {
  assert.deepEqual(DeviceConfig.getMissingInfo({ ip: '1.2.3.4', token: 'x' }), []);
  assert.deepEqual(DeviceConfig.getMissingInfo({ token: 'x' }), ['ip']);
  assert.deepEqual(DeviceConfig.getMissingInfo({}), ['ip', 'token']);
});
