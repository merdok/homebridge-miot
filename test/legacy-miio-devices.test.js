const assert = require('node:assert/strict');
const test = require('node:test');

const Events = require('../lib/constants/Events.js');
const MiotDevice = require('../lib/protocol/MiotDevice.js');
const ChuangmiPlugHmi206 = require('../lib/modules/outlet/devices/chuangmi.plug.hmi206.js');
const YeelinkLightColor3 = require('../lib/modules/light/devices/yeelink.light.color3.js');
const YeelinkLightColor5 = require('../lib/modules/light/devices/yeelink.light.color5.js');

const noopLogger = { info() {}, warn() {}, error() {}, debug() {}, deepDebug() {}, table() {} };

// Builds a real device class over a real MiotDevice, faking only MiotDevice's public API.
function makeDevice(DeviceClass, model, { legacyLocalControl = true, useMiCloud = false, handler } = {}) {
  const calls = [];
  const md = new MiotDevice('192.0.2.10', 'token', 'devid', model, 'TestDevice', noopLogger);
  let started = true;
  let pollingInterval = 15000;

  md.executeMethod = async (method, params) => {
    calls.push({ method, params });
    if (handler) {
      return handler(method, params, calls);
    }
    return ['ok'];
  };
  md.shouldUseMiCloud = () => useMiCloud;
  md.isStarted = () => started;
  md.getPollingInterval = () => pollingInterval;

  const device = new DeviceClass(md, 'TestDevice', noopLogger);
  device.setLegacyLocalControl(legacyLocalControl);

  return {
    md,
    device,
    calls,
    setStarted(value) { started = value; },
    setPollingInterval(value) { pollingInterval = value; }
  };
}

test('all three legacy device classes keep MiCloud required unless legacyLocalControl is enabled', async () => {
  for (const [DeviceClass, model] of [
    [ChuangmiPlugHmi206, 'chuangmi.plug.hmi206'],
    [YeelinkLightColor3, 'yeelink.light.color3'],
    [YeelinkLightColor5, 'yeelink.light.color5']
  ]) {
    assert.equal(DeviceClass.prototype.requiresMiCloud(), true, `${model} prototype defaults to MiCloud`);

    const defaultInstance = makeDevice(DeviceClass, model, { legacyLocalControl: false });
    await defaultInstance.device.initDevice();
    assert.equal(defaultInstance.device.requiresMiCloud(), true, `${model} instance defaults to MiCloud`);
    assert.equal(await defaultInstance.device.propertyPollingUnsupported(), false);
    assert.deepEqual(defaultInstance.calls, [], `${model} does not send legacy commands when disabled`);

    const optInInstance = makeDevice(DeviceClass, model, { legacyLocalControl: true });
    await optInInstance.device.initDevice();
    assert.equal(optInInstance.device.requiresMiCloud(), false, `${model} opt-in disables requiresMiCloud`);
  }
});

test('chuangmi.plug.hmi206 polls get_prop and writes set_power when legacyLocalControl is enabled', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let pollIndex = 0;
  const responses = [['on', 34.5], ['off', 31]];
  const { md, device, calls } = makeDevice(ChuangmiPlugHmi206, 'chuangmi.plug.hmi206', {
    handler: (method) => {
      if (method === 'get_prop') {
        return responses[pollIndex++] || ['off', 31];
      }
      return ['ok'];
    }
  });
  t.after(() => device.legacyMiio.stopPolling());

  let initialEvents = 0;
  let updateEvents = 0;
  md.on(Events.MIOT_DEVICE_INITIAL_PROPERTY_FETCH_DONE, () => initialEvents++);
  md.on(Events.MIOT_DEVICE_ALL_PROPERTIES_UPDATED, () => updateEvents++);

  await device.initDevice();
  assert.equal(await device.propertyPollingUnsupported(), true);
  assert.deepEqual(calls[0], { method: 'get_prop', params: ['power', 'temperature'] });
  assert.equal(device.getPropertyValue('switch:on'), true);
  assert.equal(device.getPropertyValue('switch:temperature'), 34.5);
  assert.equal(initialEvents, 1);

  t.mock.timers.tick(15000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(device.getPropertyValue('switch:on'), false);
  assert.equal(device.getPropertyValue('switch:temperature'), 31);
  assert.equal(updateEvents, 1);

  // duplicate value skips executeMethod
  const callsBeforeDuplicate = calls.length;
  await device.setPropertyValue('switch:on', false);
  assert.equal(calls.length, callsBeforeDuplicate);

  // turn on and back off
  await device.setPropertyValue('switch:on', true);
  assert.deepEqual(calls.at(-1), { method: 'set_power', params: ['on'] });
  assert.equal(device.getPropertyValue('switch:on'), true);
  assert.equal(updateEvents, 2);

  await device.setPropertyValue('switch:on', false);
  assert.deepEqual(calls.at(-1), { method: 'set_power', params: ['off'] });
  assert.equal(device.getPropertyValue('switch:on'), false);

  // disconnecting stops the polling interval
  device.deviceDisconnected();
  const callsAfterDisconnect = calls.length;
  t.mock.timers.tick(30000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, callsAfterDisconnect);
});

test('chuangmi.plug.hmi206 returns false when initial legacy get_prop fails', async () => {
  const { device } = makeDevice(ChuangmiPlugHmi206, 'chuangmi.plug.hmi206', {
    handler: () => { throw new Error('unknown_method'); }
  });
  await device.initDevice();
  assert.equal(await device.propertyPollingUnsupported(), false);
});

test('chuangmi.plug.hmi206 does not use legacy executeMethod when shouldUseMiCloud is true', async () => {
  const { md, device, calls } = makeDevice(ChuangmiPlugHmi206, 'chuangmi.plug.hmi206', { useMiCloud: true });
  let setPropertyCalls = 0;
  md.setProperty = async () => { setPropertyCalls++; };

  await device.initDevice();
  await device.setPropertyValue('switch:on', true);
  assert.equal(setPropertyCalls, 1);
  assert.deepEqual(calls, []);
});

for (const [DeviceClass, model] of [
  [YeelinkLightColor3, 'yeelink.light.color3'],
  [YeelinkLightColor5, 'yeelink.light.color5']
]) {
  test(`${model} polls get_prop, clamps values, and stops polling on disconnect`, async t => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const getPropReplies = [
      ['on', '120', '1000', '16711680', '2'],
      ['off', '42', '4000', '255', '3']
    ];
    let idx = 0;
    const { md, device, calls } = makeDevice(DeviceClass, model, {
      handler: (method) => {
        if (method === 'get_prop') {
          return getPropReplies[idx++] || getPropReplies[1];
        }
        return ['ok'];
      }
    });
    t.after(() => device.legacyMiio.stopPolling());

    let initialEvents = 0;
    let updateEvents = 0;
    md.on(Events.MIOT_DEVICE_INITIAL_PROPERTY_FETCH_DONE, () => initialEvents++);
    md.on(Events.MIOT_DEVICE_ALL_PROPERTIES_UPDATED, () => updateEvents++);

    await device.initDevice();
    assert.equal(await device.propertyPollingUnsupported(), true);
    assert.deepEqual(calls[0], { method: 'get_prop', params: ['power', 'bright', 'ct', 'rgb', 'color_mode'] });
    assert.equal(device.getPropertyValue('light:on'), true);
    assert.equal(device.getPropertyValue('light:brightness'), 100);
    assert.equal(device.getPropertyValue('light:color-temperature'), 1700);
    assert.equal(device.getPropertyValue('light:color'), 16711680);
    assert.equal(device.getPropertyValue('light:mode'), 2);
    assert.equal(initialEvents, 1);

    t.mock.timers.tick(15000);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(device.getPropertyValue('light:on'), false);
    assert.equal(device.getPropertyValue('light:brightness'), 42);
    assert.equal(device.getPropertyValue('light:color-temperature'), 4000);
    assert.equal(device.getPropertyValue('light:color'), 255);
    assert.equal(device.getPropertyValue('light:mode'), 1, 'non-2 color_mode maps to Color (1)');
    assert.equal(updateEvents, 1);

    device.deviceDisconnected();
    const callsAfterDisconnect = calls.length;
    t.mock.timers.tick(30000);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.length, callsAfterDisconnect);
  });

  test(`${model} sends set_*, retries with power on when off, switches mode, and toggles`, async t => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    let poweredOn = false;
    let getPropCount = 0;
    const { device, calls } = makeDevice(DeviceClass, model, {
      handler: (method, params) => {
        if (method === 'get_prop') {
          getPropCount++;
          return getPropCount === 1
            ? ['off', '50', '3500', '16711680', '2']
            : [poweredOn ? 'on' : 'off', '75', '5000', '65280', '1'];
        }
        if (method === 'set_power') {
          poweredOn = params[0] === 'on';
          return ['ok'];
        }
        if (['set_bright', 'set_ct_abx', 'set_rgb'].includes(method) && !poweredOn) {
          throw new Error('power off');
        }
        if (method === 'toggle') {
          poweredOn = !poweredOn;
          return ['ok'];
        }
        return ['ok'];
      }
    });
    t.after(() => device.legacyMiio.stopPolling());

    await device.initDevice();
    assert.equal(await device.propertyPollingUnsupported(), true);
    calls.length = 0;

    // setting brightness while off triggers power-on retry and updates light:on + light:brightness
    await device.setPropertyValue('light:brightness', 75);
    assert.deepEqual(calls, [
      { method: 'set_bright', params: [75, 'smooth', 300] },
      { method: 'set_power', params: ['on', 'smooth', 300] },
      { method: 'set_bright', params: [75, 'smooth', 300] }
    ]);
    assert.equal(device.getPropertyValue('light:on'), true);
    assert.equal(device.getPropertyValue('light:brightness'), 75);

    calls.length = 0;
    await device.setPropertyValue('light:color-temperature', 5000);
    assert.deepEqual(calls, [{ method: 'set_ct_abx', params: [5000, 'smooth', 300] }]);
    assert.equal(device.getPropertyValue('light:color-temperature'), 5000);

    calls.length = 0;
    await device.setPropertyValue('light:color', 65280);
    assert.deepEqual(calls, [{ method: 'set_rgb', params: [65280, 'smooth', 300] }]);
    assert.equal(device.getPropertyValue('light:color'), 65280);

    // mode 1 uses cached light:color
    calls.length = 0;
    await device.setPropertyValue('light:mode', 1);
    assert.deepEqual(calls, [{ method: 'set_rgb', params: [65280, 'smooth', 300] }]);
    assert.equal(device.getPropertyValue('light:mode'), 1);

    // mode 2 uses cached light:color-temperature
    calls.length = 0;
    await device.setPropertyValue('light:mode', 2);
    assert.deepEqual(calls, [{ method: 'set_ct_abx', params: [5000, 'smooth', 300] }]);
    assert.equal(device.getPropertyValue('light:mode'), 2);

    // power off
    calls.length = 0;
    await device.setPropertyValue('light:on', false);
    assert.deepEqual(calls, [{ method: 'set_power', params: ['off', 'smooth', 300] }]);
    assert.equal(device.getPropertyValue('light:on'), false);

    // toggle action refreshes state via get_prop
    calls.length = 0;
    await device.fireAction('light:toggle');
    assert.deepEqual(calls, [
      { method: 'toggle', params: [] },
      { method: 'get_prop', params: ['power', 'bright', 'ct', 'rgb', 'color_mode'] }
    ]);
    assert.equal(device.getPropertyValue('light:on'), true);
  });

  test(`${model} returns false when initial legacy get_prop fails`, async () => {
    const { device } = makeDevice(DeviceClass, model, {
      handler: () => { throw new Error('unknown_method'); }
    });
    await device.initDevice();
    assert.equal(await device.propertyPollingUnsupported(), false);
  });
}

test('yeelink.light.color3 does not intercept unmapped extension properties', async () => {
  const { md, device, calls } = makeDevice(YeelinkLightColor3, 'yeelink.light.color3');
  let setPropertyCalls = 0;
  md.setProperty = async () => { setPropertyCalls++; };

  await device.initDevice();
  await device.setPropertyValue('light-extension:brightness-delta', 10);
  assert.equal(setPropertyCalls, 1);
  assert.deepEqual(calls, []);
});

test('startCustomPolling skips when disabled or on MiCloud, otherwise connects and polls get_prop', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });

  const disabled = makeDevice(YeelinkLightColor3, 'yeelink.light.color3', { legacyLocalControl: false });
  await disabled.device.initDevice();
  assert.equal(disabled.device.startCustomPolling(), false);

  const cloud = makeDevice(YeelinkLightColor3, 'yeelink.light.color3', { legacyLocalControl: true, useMiCloud: true });
  await cloud.device.initDevice();
  assert.equal(cloud.device.startCustomPolling(), false);

  let connected = false;
  let connectAttempts = 0;
  const { md, device, calls } = makeDevice(YeelinkLightColor3, 'yeelink.light.color3', {
    handler: (method) => (method === 'get_prop' ? ['on', '60', '3800', '16711680', '2'] : ['ok'])
  });
  t.after(() => device.stopCustomPolling());
  md.isConnected = () => connected;
  md.connect = async () => {
    connectAttempts++;
    if (connectAttempts === 1) {
      throw new Error('temporary timeout');
    }
    connected = true;
  };

  let initialFetch = 0;
  md.on(Events.MIOT_DEVICE_INITIAL_PROPERTY_FETCH_DONE, () => initialFetch++);

  await device.initDevice();
  assert.equal(device.startCustomPolling(), true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(connectAttempts, 1);
  assert.equal(initialFetch, 0);

  t.mock.timers.tick(15000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(connectAttempts, 2);
  assert.equal(initialFetch, 1);
  assert.deepEqual(calls, [{ method: 'get_prop', params: ['power', 'bright', 'ct', 'rgb', 'color_mode'] }]);
  assert.equal(device.getPropertyValue('light:on'), true);
  assert.equal(device.getPropertyValue('light:brightness'), 60);

  device.stopCustomPolling();
});

test('startCustomPolling emits PROPERTY_POLLING_UNAVAILABLE when connected but get_prop fails', async () => {
  for (const [DeviceClass, model] of [
    [YeelinkLightColor3, 'yeelink.light.color3'],
    [ChuangmiPlugHmi206, 'chuangmi.plug.hmi206']
  ]) {
    const { md, device } = makeDevice(DeviceClass, model, {
      handler: () => { throw new Error('unknown_method'); }
    });
    md.isConnected = () => true;
    await device.initDevice();

    const unavailable = new Promise(resolve => device.once(Events.PROPERTY_POLLING_UNAVAILABLE, resolve));
    assert.equal(device.startCustomPolling(), true);
    const err = await unavailable;
    assert.match(err.message, /get_prop/);
    device.stopCustomPolling();
  }
});
