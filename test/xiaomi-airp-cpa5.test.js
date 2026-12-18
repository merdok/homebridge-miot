const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const hap = require('hap-nodejs');
const { IdentifierCache } = require('hap-nodejs/dist/lib/model/IdentifierCache');
const plugin = require('../index.js');
const MiotDevice = require('../lib/protocol/MiotDevice.js');
const MiotSpecFetcher = require('../lib/spec/MiotSpecFetcher.js');
const DeviceFactory = require('../lib/factories/DeviceFactory.js');
const AirPurifierDevice = require('../lib/modules/airpurifier/AirPurifierDevice.js');
const XiaomiAirpCpa5 = require('../lib/modules/airpurifier/devices/xiaomi.airp.cpa5.js');
const Events = require('../lib/constants/Events.js');

const C = hap.Characteristic;
const MODEL = 'xiaomi.airp.cpa5';
const LEVEL = 'air-purifier-favorite:fan-level';
const POWER = 'air-purifier:on';
const MODE = 'air-purifier:mode';
const PM25 = 'environment:pm2.5-density';
const FILTER = 'filter:filter-life-level';
const readNotify = ['read', 'notify'];
const readWriteNotify = [...readNotify, 'write'];
const otherPurifierSpec = {
  type: 'urn:miot-spec-v2:device:air-purifier:0000A007:example-airp:1',
  properties: {
    [POWER]: { siid: 2, piid: 1, format: 'bool', access: readWriteNotify },
    [MODE]: {
      siid: 2, piid: 3, format: 'uint8', access: readWriteNotify,
      valueList: ['Auto', 'Sleep', 'Manual'].map((description, value) => ({ description, value })),
    },
    [PM25]: { siid: 3, piid: 4, format: 'uint16', access: readNotify, valueRange: [0, 600, 1] },
    [FILTER]: { siid: 4, piid: 1, format: 'uint8', access: readNotify, valueRange: [0, 100, 1] },
    [LEVEL]: {
      siid: 9, piid: 1, format: 'uint8', access: readWriteNotify,
      valueList: Array.from({ length: 15 }, (_, value) => ({ description: String(value), value })),
    },
  },
};

const logger = { debug() {}, deepDebug() {}, info() {}, warn() {}, error(message) { assert.fail(message); } };

async function fixture(t, model = MODEL) {
  const storage = await fs.mkdtemp(path.join(os.tmpdir(), 'miot-cpa5-test-'));
  t.after(() => fs.rm(storage, { recursive: true, force: true }));

  const writes = [];
  let miot;
  let beforeWrite = async () => {};
  const setValue = (name, value) => miot.getProperty(name).updateInternalValue(value);
  t.mock.method(MiotSpecFetcher, 'getLatestVersionForModel', async () => 1);
  t.mock.method(MiotDevice.prototype, 'identify', function () {
    miot = this;
    miot.connection.localConnected = true;
    miot.connection.miioProtocol.getDevice(miot.connection.ip).deviceInfo = { model };
    if (model !== MODEL) miot.setMiotSpec(otherPurifierSpec);
    miot.connection.setMiotProperties = async properties => {
      writes.push(...properties);
      await beforeWrite(properties);
      return properties.map(() => ({ code: 0 }));
    };
    miot.emit(Events.MIOT_DEVICE_IDENTIFIED, miot);
  });
  t.mock.method(MiotDevice.prototype, 'startPropertyPolling', () => {});

  const config = {
    name: 'Purifier',
    model,
    deviceId: '123',
    ip: '192.0.2.5',
    token: '00'.repeat(16),
  };
  let platformClass;
  plugin({ hap, platformAccessory: hap.Accessory, registerPlatform(_plugin, _platform, ctor) { platformClass = ctor; } });
  const accessory = await new Promise(resolve => {
    const api = {
      hap,
      platformAccessory: hap.Accessory,
      on() {},
      user: { storagePath: () => storage },
      registerPlatformAccessories(_plugin, _platform, accessories) { resolve(accessories[0]); },
    };
    new platformClass(logger, { devices: [config] }, api).initDevice(config);
  });
  setValue(POWER, true);
  setValue(MODE, 2);
  setValue(LEVEL, 0);
  setValue(PM25, 12);
  setValue(FILTER, 75);
  const purifier = accessory.getService(hap.Service.AirPurifier);
  const bridge = new hap.Bridge('Test bridge', hap.uuid.generate('cpa5-test-bridge'));
  bridge.addBridgedAccessory(accessory);
  bridge._assignIDs(new IdentifierCache('02:00:00:00:00:05'));

  return {
    accessory, purifier, miot, writes, setValue,
    beforeWrite(handler) { beforeWrite = handler; },
    async setCharacteristics(entries) {
      const characteristics = entries.map(([type, value]) => ({
        aid: accessory.aid, iid: purifier.getCharacteristic(type).iid, value,
      }));
      return new Promise((resolve, reject) => {
        bridge.handleSetCharacteristics({}, { characteristics }, (error, response) => {
          if (error) reject(error);
          else resolve(response.characteristics);
        });
      });
    },
  };
}

test('DeviceFactory loads the bundled cpa5 definition without fetching a spec', async t => {
  t.mock.method(MiotSpecFetcher, 'getLatestVersionForModel', async () => 1);
  const miot = new MiotDevice('192.0.2.5', '00'.repeat(16), '123', MODEL, 'Purifier', logger);
  t.mock.method(miot, 'fetchMiotSpec', () => assert.fail('cpa5 must use its bundled definition'));

  const device = await DeviceFactory.createDevice(miot, '/nonexistent/', 'Purifier', false, logger);
  assert.ok(device instanceof XiaomiAirpCpa5);
  assert.ok(device instanceof AirPurifierDevice);
  await device.initDevice();
  assert.equal(miot.getMiotSpec(), null);

  const fanLevel = device.getProperty(LEVEL);
  assert.equal(fanLevel.getServiceId(), 9);
  assert.equal(fanLevel.getId(), 1);
  assert.ok(fanLevel.isReadable() && fanLevel.isWritable());
  assert.deepEqual(fanLevel.getValueList().map(({ value }) => value), Array.from({ length: 15 }, (_, value) => value));
  assert.deepEqual(fanLevel.getValueList()[0], { value: 0, description: '1 2' });
  assert.equal(device.favoriteModeValue(), 2);
  assert.ok(device.getAction('filter:reset-filter-life'));
});

test('the platform registers a native slider and preserves the existing purifier services', async t => {
  const { accessory, purifier, miot, writes, setCharacteristics } = await fixture(t);
  assert.equal(purifier.subtype, 'airPurifierService');
  assert.ok(purifier.testCharacteristic(C.RotationSpeed));
  assert.ok(miot.getPropertiesToMonitor().includes(LEVEL));
  assert.equal(await purifier.getCharacteristic(C.Active).handleGetRequest(), C.Active.ACTIVE);
  assert.equal(await purifier.getCharacteristic(C.TargetAirPurifierState).handleGetRequest(), C.TargetAirPurifierState.MANUAL);
  assert.equal(await accessory.getService(hap.Service.AirQualitySensor).getCharacteristic(C.PM2_5Density).handleGetRequest(), 12);
  assert.equal(await purifier.getCharacteristic(C.FilterLifeLevel).handleGetRequest(), 75);

  const status = await setCharacteristics([[C.TargetAirPurifierState, C.TargetAirPurifierState.AUTO]]);
  assert.equal(status[0].status, hap.HAPStatus.SUCCESS);
  assert.deepEqual(writes, [{ did: '123', siid: 2, piid: 3, value: 0 }]);
  assert.equal(await purifier.getCharacteristic(C.TargetAirPurifierState).handleGetRequest(), C.TargetAirPurifierState.AUTO);
  await setCharacteristics([[C.RotationSpeed, 100]]);
  assert.equal(writes.length, 1);
  const switches = accessory.services.filter(service => service.UUID === hap.Service.Switch.UUID);
  assert.ok(switches.some(service => service.subtype === 'airPurifierModeService2'));
  assert.ok(switches.every(service => !service.subtype.startsWith(LEVEL)));
  const manualStatus = await setCharacteristics([[C.TargetAirPurifierState, C.TargetAirPurifierState.MANUAL]]);
  assert.equal(manualStatus[0].status, hap.HAPStatus.SUCCESS);
  assert.deepEqual(writes.at(-1), { did: '123', siid: 2, piid: 3, value: 2 });
  assert.equal(await purifier.getCharacteristic(C.TargetAirPurifierState).handleGetRequest(), C.TargetAirPurifierState.MANUAL);
});

test('all 15 cpa5 levels round-trip through HAP; polling updates the slider', async t => {
  const { purifier, miot, writes, setValue, setCharacteristics } = await fixture(t);
  const speed = purifier.getCharacteristic(C.RotationSpeed);
  assert.equal(await speed.handleGetRequest(), 7);
  for (let level = 14; level >= 0; level--) {
    const percentage = Math.round((level + 1) * 100 / 15);
    const result = await setCharacteristics([[C.RotationSpeed, percentage]]);
    assert.equal(result[0].status, hap.HAPStatus.SUCCESS);
    assert.deepEqual(writes.at(-1), { did: '123', siid: 9, piid: 1, value: level });
    assert.equal(await speed.handleGetRequest(), percentage);
  }
  assert.equal(writes.length, 15);
  await setCharacteristics([[C.RotationSpeed, 0]]);
  assert.equal(writes.length, 15);
  assert.equal(await speed.handleGetRequest(), 7);
  setValue(LEVEL, 14);
  miot.emit(Events.MIOT_DEVICE_ALL_PROPERTIES_UPDATED, miot);
  assert.equal(speed.value, 100);
});

for (const offFirst of [true, false]) {
  test(`one HAP Off + speed + Manual request only writes power off (Off ${offFirst ? 'first' : 'last'})`, async t => {
    const { purifier, writes, beforeWrite, setCharacteristics } = await fixture(t);
    let acknowledgeOff;
    const offResponse = new Promise(resolve => { acknowledgeOff = resolve; });
    beforeWrite(([property]) => property.value === false ? offResponse : undefined);
    const off = [C.Active, C.Active.INACTIVE];
    const speed = [C.RotationSpeed, 80];
    const mode = [C.TargetAirPurifierState, C.TargetAirPurifierState.MANUAL];
    const result = await setCharacteristics(offFirst ? [off, speed, mode] : [speed, mode, off]);
    assert.ok(result.every(entry => entry.status === hap.HAPStatus.SUCCESS));
    assert.deepEqual(writes, [{ did: '123', siid: 2, piid: 1, value: false }]);

    acknowledgeOff();
    await new Promise(setImmediate);
    assert.equal(await purifier.getCharacteristic(C.Active).handleGetRequest(), C.Active.INACTIVE);
    assert.equal(await purifier.getCharacteristic(C.RotationSpeed).handleGetRequest(), 0);
    await setCharacteristics([[C.RotationSpeed, 100]]);
    assert.equal(writes.length, 1);

    await setCharacteristics([[C.Active, C.Active.ACTIVE]]);
    await setCharacteristics([[C.RotationSpeed, 100]]);
    assert.deepEqual(writes.slice(1), [
      { did: '123', siid: 2, piid: 1, value: true },
      { did: '123', siid: 9, piid: 1, value: 14 },
    ]);
  });
}

test('a rejected cpa5 fan level write surfaces a HAP error', async t => {
  const { purifier, beforeWrite, setCharacteristics } = await fixture(t);
  beforeWrite(() => { throw new Error('Simulated transport failure'); });
  const result = await setCharacteristics([[C.RotationSpeed, 100]]);
  assert.equal(result[0].status, hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE);
  assert.equal(await purifier.getCharacteristic(C.RotationSpeed).handleGetRequest(), 7);
});

test('another spec-based purifier keeps the same services without gaining a slider', async t => {
  const { accessory, purifier } = await fixture(t, 'example.airp.other');
  assert.equal(purifier.testCharacteristic(C.RotationSpeed), false);
  assert.ok(accessory.getService(hap.Service.AirQualitySensor));
  assert.ok(purifier.testCharacteristic(C.FilterLifeLevel));
  assert.ok(purifier.testCharacteristic(C.TargetAirPurifierState));
});
