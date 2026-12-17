const assert = require('node:assert/strict');
const test = require('node:test');

const MiotDevice = require('../lib/protocol/MiotDevice.js');
const ChuangmiPlugHmi206 = require('../lib/modules/outlet/devices/chuangmi.plug.hmi206.js');
const YeelinkLightColor3 = require('../lib/modules/light/devices/yeelink.light.color3.js');
const YeelinkLightColor5 = require('../lib/modules/light/devices/yeelink.light.color5.js');

const noopLogger = { info() {}, warn() {}, error() {}, debug() {}, deepDebug() {} };

function stubProtocol(handler) {
  const calls = [];
  return {
    calls,
    updateDevice() {},
    async send(ip, method, params) {
      calls.push({ ip, method, params });
      return handler(method, params, calls);
    }
  };
}

async function createInitializedDevice(DeviceClass, model, did, handler) {
  const miotDevice = new MiotDevice('10.0.2.100', '00112233445566778899aabbccddeeff', did, model, model, noopLogger);
  miotDevice.miioProtocol = stubProtocol(handler);
  miotDevice.localConnected = true;

  const device = new DeviceClass(miotDevice, model, noopLogger);
  await device.initDevice();
  return { device, miotDevice, calls: miotDevice.miioProtocol.calls };
}

test('ChuangmiPlugHmi206 disables MiCloud by default and translates local get_prop/set_power', async () => {
  const { device, miotDevice, calls } = await createInitializedDevice(
    ChuangmiPlugHmi206,
    'chuangmi.plug.hmi206',
    '235959935',
    (method, params) => {
      if (method === 'get_prop') {
        assert.deepEqual(params, ['power', 'temperature']);
        return ['on', 35];
      }
      if (method === 'set_power') {
        return ['ok'];
      }
      throw new Error(`Unexpected miio method: ${method}`);
    }
  );

  assert.equal(device.requiresMiCloud(), false);
  assert.equal(miotDevice.shouldUseMiCloud(), false);

  const readRes = await miotDevice.getMiotProperties([
    { did: '235959935', siid: 2, piid: 1 },
    { did: '235959935', siid: 2, piid: 2 }
  ]);
  assert.deepEqual(readRes, [
    { did: '235959935', siid: 2, piid: 1, code: 0, value: true },
    { did: '235959935', siid: 2, piid: 2, code: 0, value: 35 }
  ]);
  assert.equal(calls.some(c => c.method === 'get_properties'), false);

  const writeOnRes = await miotDevice.setMiotProperties([
    { did: '235959935', siid: 2, piid: 1, value: true }
  ]);
  assert.deepEqual(writeOnRes, [{ did: '235959935', siid: 2, piid: 1, code: 0 }]);

  const writeOffRes = await miotDevice.setMiotProperties([
    { did: '235959935', siid: 2, piid: 1, value: false }
  ]);
  assert.deepEqual(writeOffRes, [{ did: '235959935', siid: 2, piid: 1, code: 0 }]);

  assert.deepEqual(
    calls.filter(c => c.method === 'set_power').map(c => c.params),
    [['on'], ['off']]
  );
});

for (const [label, DeviceClass, model, did] of [
  ['YeelinkLightColor3', YeelinkLightColor3, 'yeelink.light.color3', '134348158'],
  ['YeelinkLightColor5', YeelinkLightColor5, 'yeelink.light.color5', '236895673']
]) {
  test(`${label} disables MiCloud by default and translates local Yeelight props, setters, and toggle`, async () => {
    const { device, miotDevice, calls } = await createInitializedDevice(
      DeviceClass,
      model,
      did,
      (method, params) => {
        if (method === 'get_prop') {
          return ['on', '85', '4000', '0', '2'];
        }
        if (['set_power', 'set_bright', 'set_ct_abx', 'set_rgb', 'toggle'].includes(method)) {
          return ['ok'];
        }
        throw new Error(`Unexpected miio method: ${method}`);
      }
    );

    assert.equal(device.requiresMiCloud(), false);
    assert.equal(miotDevice.shouldUseMiCloud(), false);

    const readRes = await miotDevice.getMiotProperties([
      { did, siid: 2, piid: 1 },
      { did, siid: 2, piid: 2 },
      { did, siid: 2, piid: 3 },
      { did, siid: 2, piid: 4 },
      { did, siid: 2, piid: 5 }
    ]);
    assert.deepEqual(readRes, [
      { did, siid: 2, piid: 1, code: 0, value: true },
      { did, siid: 2, piid: 2, code: 0, value: 85 },
      { did, siid: 2, piid: 3, code: 0, value: 4000 },
      { did, siid: 2, piid: 4, code: 0, value: 1 }, // rgb=0 clamped to 1
      { did, siid: 2, piid: 5, code: 0, value: 2 }
    ]);
    assert.equal(calls.some(c => c.method === 'get_properties'), false);

    // Seed property values for mode switching
    miotDevice.getPropertyByName('light:color').updateInternalValue(16711680);
    miotDevice.getPropertyByName('light:color-temperature').updateInternalValue(3200);

    const writeRes = await miotDevice.setMiotProperties([
      { did, siid: 2, piid: 1, value: false },
      { did, siid: 2, piid: 2, value: 60 },
      { did, siid: 2, piid: 3, value: 2700 },
      { did, siid: 2, piid: 4, value: 255 },
      { did, siid: 2, piid: 5, value: 1 },
      { did, siid: 2, piid: 5, value: 2 }
    ]);
    assert.deepEqual(writeRes, [
      { did, siid: 2, piid: 1, code: 0 },
      { did, siid: 2, piid: 2, code: 0 },
      { did, siid: 2, piid: 3, code: 0 },
      { did, siid: 2, piid: 4, code: 0 },
      { did, siid: 2, piid: 5, code: 0 },
      { did, siid: 2, piid: 5, code: 0 }
    ]);

    assert.deepEqual(
      calls.slice(1).map(c => [c.method, c.params]),
      [
        ['set_power', ['off', 'smooth', 300]],
        ['set_bright', [60, 'smooth', 300]],
        ['set_ct_abx', [2700, 'smooth', 300]],
        ['set_rgb', [255, 'smooth', 300]],
        ['set_rgb', [16711680, 'smooth', 300]],
        ['set_ct_abx', [3200, 'smooth', 300]]
      ]
    );

    const actionRes = await miotDevice.miotAction({ did, siid: 2, aiid: 1, in: [] });
    assert.deepEqual(actionRes, { did, siid: 2, aiid: 1, code: 0 });
    assert.equal(calls.at(-1).method, 'toggle');
  });
}

test('Yeelink bulb retries brightness/ct/rgb once after powering on when bulb rejects while off', async () => {
  let poweredOn = false;
  const { miotDevice, calls } = await createInitializedDevice(
    YeelinkLightColor5,
    'yeelink.light.color5',
    '469798097',
    (method, params) => {
      if (method === 'set_power') {
        poweredOn = params[0] === 'on';
        return ['ok'];
      }
      if (method === 'set_bright' || method === 'set_ct_abx' || method === 'set_rgb') {
        if (!poweredOn) {
          throw new Error('client error');
        }
        return ['ok'];
      }
      throw new Error(`Unexpected miio method: ${method}`);
    }
  );

  const res = await miotDevice.setMiotProperties([
    { did: '469798097', siid: 2, piid: 2, value: 50 }
  ]);
  assert.deepEqual(res, [{ did: '469798097', siid: 2, piid: 2, code: 0 }]);
  assert.deepEqual(
    calls.map(c => [c.method, c.params]),
    [
      ['set_bright', [50, 'smooth', 300]],
      ['set_power', ['on', 'smooth', 300]],
      ['set_bright', [50, 'smooth', 300]]
    ]
  );

  poweredOn = false;
  calls.length = 0;
  const ctRes = await miotDevice.setMiotProperties([
    { did: '469798097', siid: 2, piid: 3, value: 3000 }
  ]);
  assert.deepEqual(ctRes, [{ did: '469798097', siid: 2, piid: 3, code: 0 }]);
  assert.deepEqual(
    calls.map(c => c.method),
    ['set_ct_abx', 'set_power', 'set_ct_abx']
  );

  poweredOn = false;
  calls.length = 0;
  const rgbRes = await miotDevice.setMiotProperties([
    { did: '469798097', siid: 2, piid: 4, value: 65280 }
  ]);
  assert.deepEqual(rgbRes, [{ did: '469798097', siid: 2, piid: 4, code: 0 }]);
  assert.deepEqual(
    calls.map(c => c.method),
    ['set_rgb', 'set_power', 'set_rgb']
  );
});

test('forceMiCloud=true still routes through MiCloud for legacy devices', async () => {
  const { miotDevice } = await createInitializedDevice(
    YeelinkLightColor5,
    'yeelink.light.color5',
    '469798097',
    () => {
      throw new Error('local miio should not be called when forceMiCloud=true');
    }
  );

  const cloudCalls = [];
  miotDevice.setMiCloudConfig({ global: { forceMiCloud: true }, device: {} });
  miotDevice.miCloud = {
    isLoggedIn: () => true,
    miotGetProps: async (p) => { cloudCalls.push(['get', p]); return [{ did: '469798097', siid: 2, piid: 1, code: 0, value: true }]; },
    miotSetProps: async (p) => { cloudCalls.push(['set', p]); return [{ did: '469798097', siid: 2, piid: 1, code: 0 }]; },
    miotAction: async (p) => { cloudCalls.push(['action', p]); return { did: '469798097', siid: 2, aiid: 1, code: 0 }; }
  };
  miotDevice.miCloudDeviceInfo = { isOnline: true, model: 'yeelink.light.color5' };

  assert.equal(miotDevice.shouldUseMiCloud(), true);
  assert.equal(miotDevice.isConnected(), true);

  await miotDevice.getMiotProperties([{ did: '469798097', siid: 2, piid: 1 }]);
  await miotDevice.setMiotProperties([{ did: '469798097', siid: 2, piid: 1, value: false }]);
  await miotDevice.miotAction({ did: '469798097', siid: 2, aiid: 1, in: [] });

  assert.deepEqual(cloudCalls.map(c => c[0]), ['get', 'set', 'action']);
});
