const assert = require('node:assert/strict');
const test = require('node:test');

const Events = require('../lib/constants/Events.js');
const Transport = require('../lib/constants/Transport.js');
const MiotDevice = require('../lib/protocol/MiotDevice.js');
const BaseDevice = require('../lib/base/BaseDevice.js');

// MiotDevice.setProperty, executeAction and executeMethod return the device answer or throw.
// The device classes decide what a failure means: the HomeKit helpers in AbstractDevice only
// log it.

const noopLogger = { info() {}, warn() {}, error() {}, debug() {}, deepDebug() {} };

function makeDevice() {
  const md = new MiotDevice('192.0.2.70', 'token', '4242', 'zhimi.fan.za5', 'Fan', noopLogger);
  md.createServiceByString('{"siid":2,"type":"urn:miot-spec-v2:service:fan:00007808:zhimi-za5:1","description":"Fan"}');
  md.addPropertyByString('fan:on', '{"siid":2,"piid":1,"type":"urn:miot-spec-v2:property:on:00000006:zhimi-za5:1","description":"Switch Status","format":"bool","access":["read","write","notify"]}');
  md.addActionByString('fan:toggle', '{"siid":2,"aiid":1,"type":"urn:miot-spec-v2:action:toggle:00002811:zhimi-za5:1","description":"Toggle","in":[],"out":[]}');
  md.connection.localConnected = true;
  const emitted = [];
  for (const event of [Events.MIOT_DEVICE_PROPERTY_VALUE_SET, Events.MIOT_DEVICE_ACTION_EXECUTED, Events.MIOT_DEVICE_METHOD_EXECUTED]) {
    md.on(event, arg => emitted.push([event, arg]));
  }
  return { md, emitted };
}

test('setProperty returns the answer, updates the value and emits', async () => {
  const { md, emitted } = makeDevice();
  md.connection.setMiotProperties = async () => [{ code: 0 }];
  assert.deepEqual(await md.setProperty(md.getProperty('fan:on'), true), [{ code: 0 }]);
  assert.equal(md.getProperty('fan:on').getValue(), true);
  assert.deepEqual(emitted, [[Events.MIOT_DEVICE_PROPERTY_VALUE_SET, md.getProperty('fan:on')]]);
});

test('setProperty throws when the device does not accept the value', async () => {
  const { md, emitted } = makeDevice();
  md.connection.setMiotProperties = async () => [{ code: -4004 }];
  await assert.rejects(() => md.setProperty(md.getProperty('fan:on'), true), /Error while setting property fan:on/);
  assert.equal(md.getProperty('fan:on').isValueInitial, true, 'the value is not changed');
  assert.deepEqual(emitted, []);
});

test('setProperty throws when the device is not connected', async () => {
  const { md } = makeDevice();
  md.connection.localConnected = false;
  md.connection.setMiotProperties = async () => assert.fail('not sent');
  await assert.rejects(() => md.setProperty(md.getProperty('fan:on'), true), /Device not connected/);
});

test('executeAction returns the result and emits, or throws', async () => {
  const { md, emitted } = makeDevice();
  md.connection.miotAction = async () => ({ code: 0, out: [] });
  assert.deepEqual(await md.executeAction(md.getAction('fan:toggle')), { code: 0, out: [] });
  assert.deepEqual(emitted, [[Events.MIOT_DEVICE_ACTION_EXECUTED, md.getAction('fan:toggle')]]);

  md.connection.miotAction = async () => ({ code: -4001 });
  await assert.rejects(() => md.executeAction(md.getAction('fan:toggle')), /Error while executing action fan:toggle/);
  await assert.rejects(() => md.executeAction(null), /Missing action/);
});

test('executeMethod accepts any answer except unknown_method', async () => {
  const { md, emitted } = makeDevice();
  md.miotSend = async () => ['ok'];
  assert.deepEqual(await md.executeMethod('app_charge'), ['ok']);
  md.miotSend = async () => ({ state: 8 }); // an object answer is fine too
  assert.deepEqual(await md.executeMethod('get_status'), { state: 8 });
  assert.deepEqual(emitted.map(([event, arg]) => [event, arg]), [
    [Events.MIOT_DEVICE_METHOD_EXECUTED, 'app_charge'],
    [Events.MIOT_DEVICE_METHOD_EXECUTED, 'get_status']
  ]);

  md.miotSend = async () => 'unknown_method';
  await assert.rejects(() => md.executeMethod('find_me'), /Error while executing method find_me/);
  md.miotSend = async () => ({ error: { message: 'unknown_method' } });
  await assert.rejects(() => md.executeMethod('find_me'), /Error while executing method find_me/);
  md.miotSend = async () => null;
  await assert.rejects(() => md.executeMethod('find_me'), /Error while executing method find_me/);
});

test('the HomeKit helpers of a device only log a failed set or action', async () => {
  const { md } = makeDevice();
  const logged = [];
  class FanDevice extends BaseDevice {}
  const device = new FanDevice(md, 'Fan', { ...noopLogger, debug: message => logged.push(message) });
  md.connection.setMiotProperties = async () => [{ code: -4004 }];
  md.connection.miotAction = async () => ({ code: -4001 });
  assert.equal(await device.setPropertyValue('fan:on', true), undefined);
  assert.equal(await device.fireAction('fan:toggle'), undefined);
  assert.equal(logged.length, 2);

  md.connection.setMiotProperties = async () => [{ code: 0 }];
  assert.deepEqual(await device.setPropertyValue('fan:on', true), [{ code: 0 }]);
});

test('executeAction sends named inputs, or what the encoder makes of them for the route', async () => {
  const { md } = makeDevice();
  md.addActionByString('fan:set-level', '{"siid":2,"aiid":2,"type":"urn:miot-spec-v2:action:set-level:00002812:zhimi-za5:1","description":"Set Level","in":[3],"out":[]}');
  const sent = [];
  md.connection.miotAction = async actionDef => { sent.push(actionDef); return { code: 0 }; };
  await md.executeAction(md.getAction('fan:set-level'), [2]);
  assert.deepEqual(sent.pop().in, [{ piid: 3, value: 2 }], 'named inputs by default');

  const routes = [];
  md.setActionParamsEncoder((action, params, transport) => { routes.push(transport); return params; });
  await md.executeAction(md.getAction('fan:set-level'), [2]);
  assert.deepEqual(sent.pop().in, [2]);
  md.connection.shouldUseMiCloud = () => true;
  md.connection.isConnectedToCloud = () => true;
  await md.executeAction(md.getAction('fan:set-level'), [2]);
  assert.deepEqual(routes, [Transport.LOCAL, Transport.CLOUD]);
});

test('a device counts as locally connected only when its requests go over the local network', () => {
  const { md } = makeDevice();
  class FanDevice extends BaseDevice {}
  const device = new FanDevice(md, 'Fan', noopLogger);
  assert.equal(device.isLocallyConnected(), true);
  // set up for the MiCloud, the local connection was only used to read the device id
  md.connection.shouldUseMiCloud = () => true;
  md.connection.isConnectedToCloud = () => true;
  assert.equal(device.isLocallyConnected(), false);
  assert.equal(md.getRequestTransport(), Transport.CLOUD);
});
