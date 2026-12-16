const assert = require('node:assert/strict');
const test = require('node:test');
const MiotDevice = require('../lib/protocol/MiotDevice');
const Lamp = require('../lib/modules/light/devices/yeelink.light.lamp1');

const logger = { info() {}, warn() {}, error() {}, debug() {}, deepDebug() {} };

async function setup(config, global = {}) {
  const device = new MiotDevice('192.0.2.1', 'token', '123', 'yeelink.light.lamp1', 'Lamp', logger);
  device.setMiCloudConfig({ global, device: config.micloud });
  const lamp = new Lamp(device, 'Lamp', logger);
  await lamp.initDevice(undefined, config);
  return device;
}

test('MiCloud remains the default and forceMiCloud takes precedence', async () => {
  for (const [config, global] of [[{}], [{ localMiio: true }, { forceMiCloud: true }],
    [{ localMiio: true, micloud: { forceMiCloud: true } }]]) {
    const device = await setup(config, global);
    assert.equal(device.shouldUseMiCloud(), true);
    assert.ok(device.getPropertyByName('light:mode'));
    assert.deepEqual(device.getAllActionNames(), ['light:toggle']);
    device.miCloud = { isLoggedIn: () => true, miotGetProps: () => 'cloud read', miotSetProps: () => 'cloud write' };
    assert.equal(await device.getMiotProperties([]), 'cloud read');
    assert.equal(await device.setMiotProperties([]), 'cloud write');
  }
});

test('local polling skips get_properties and keeps the requested order across chunks', async () => {
  const device = await setup({ localMiio: true, micloud: { forceMiCloud: false } }, { forceMiCloud: true });
  assert.equal(device.shouldUseMiCloud(), false);
  assert.deepEqual(device.getAllPropertyNames(), ['light:on', 'light:brightness', 'light:color-temperature']);
  assert.deepEqual(device.getAllActionNames(), []);
  const calls = [];
  device.localConnected = true;
  device.miioProtocol.send = async (ip, method, keys) => {
    calls.push([ip, method, keys]);
    return keys.map(key => ({ power: 'off', bright: '20', ct: '4000' })[key]);
  };
  assert.deepEqual(await device.requestPropertyChunk(['light:color-temperature', 'light:on']),
    { 'light:color-temperature': 4000, 'light:on': false });
  assert.deepEqual(await device.requestPropertyChunk(['light:brightness']), { 'light:brightness': 20 });
  assert.deepEqual(calls, [
    [device.ip, 'get_prop', ['ct', 'power']],
    [device.ip, 'get_prop', ['bright']]
  ]);
});

test('local writes update the property only after the lamp confirms the command', async () => {
  const device = await setup({ localMiio: true });
  const calls = [];
  device.localConnected = true;
  device.miioProtocol.send = async (ip, method, args) => {
    calls.push([method, args]);
    return ['ok'];
  };
  for (const [key, value] of [['on', true], ['brightness', 21], ['color-temperature', 4000], ['on', false]]) {
    const prop = device.getPropertyByName('light:' + key);
    const result = await device.setProperty(prop, value);
    assert.equal(result[0].code, 0);
    assert.equal(prop.getValue(), value);
  }
  assert.deepEqual(calls, [
    ['set_power', ['on', 'sudden', 0]],
    ['set_bright', [21, 'sudden', 0]],
    ['set_ct_abx', [4000, 'sudden', 0]],
    ['set_power', ['off', 'sudden', 0]]
  ]);
  device.miioProtocol.send = async () => ['error'];
  const prop = device.getPropertyByName('light:brightness');
  await device.setProperty(prop, 30);
  assert.equal(prop.getValue(), 21);
});

test('malformed local responses fail the poll and invalid writes never reach the lamp', async () => {
  const device = await setup({ localMiio: true });
  device.localConnected = true;
  for (const reply of [[], ['bad', '20'], ['on', '0'], ['on', '101'], ['off', true]]) {
    device.miioProtocol.send = async () => reply;
    await assert.rejects(device.requestPropertyChunk(['light:on', 'light:brightness']), /Incomplete|Invalid/);
  }
  device.miioProtocol.send = async () => assert.fail('unexpected request');
  await assert.rejects(device.setMiotProperties([{ siid: 2, piid: 1, value: 'off' }]), /boolean/);
  await assert.rejects(device.setMiotProperties([
    { siid: 2, piid: 1, value: true },
    { siid: 2, piid: 3, value: 2000 }
  ]), /Invalid/);
  await assert.rejects(device.setMiotProperties([{ siid: 3, piid: 1, value: 10 }]), /Unsupported/);
});

test('the UI offers local miIO for an auto-discovered lamp and preserves an enabled setting', () => {
  const schema = require('../config.schema.json');
  const tab = schema.layout.find(section => section.key === 'devices');
  const settings = tab.items.find(item => item.key === 'devices[]');
  const lamp = settings.items.find(group => group.items?.includes('devices[].localMiio'));
  const visible = new Function('model', 'arrayIndices', lamp.condition.functionBody);
  const model = { devices: [
    {}, { model: 'yeelink.light.lamp1' }, { model: 'yeelink.light.lamp15' },
    { model: 'yeelink.light.lamp15', localMiio: true }, { matterEnabled: true }
  ] };
  assert.deepEqual(model.devices.map((_, index) => visible(model, [index])), [true, true, false, true, false]);
  assert.equal(schema.schema.properties.devices.items.properties.localMiio.default, false);
});
