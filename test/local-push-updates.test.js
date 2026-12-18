const assert = require('node:assert/strict');
const test = require('node:test');
const EventEmitter = require('events');

const MiotDevice = require('../lib/protocol/MiotDevice.js');
const Events = require('../lib/constants/Events.js');

const noopLogger = { info() {}, warn() {}, error() {}, debug() {}, deepDebug() {} };

// A device with the zhimi.fan.za5 properties and event used in the tests.
function makeDevice() {
  const device = new MiotDevice('192.0.2.20', 'token', '4242', 'zhimi.fan.za5', 'Fan', noopLogger);
  device.createServiceByString('{"siid":2,"type":"urn:miot-spec-v2:service:fan:00007808:zhimi-za5:1","description":"Fan"}');
  device.createServiceByString('{"siid":6,"type":"urn:zhimi-spec:service:custom-service:00007801:zhimi-za5:1","description":"custom-service"}');
  device.addPropertyByString('fan:on', '{"siid":2,"piid":1,"type":"urn:miot-spec-v2:property:on:00000006:zhimi-za5:1","description":"Switch Status","format":"bool","access":["read","write","notify"]}');
  device.addPropertyByString('custom-service:button-press', '{"siid":6,"piid":1,"type":"urn:zhimi-spec:property:button-press:00000001:zhimi-za5:1","description":"button","format":"uint8","access":["notify","read"],"valueList":[{"value":1,"description":"power"},{"value":2,"description":"swing"},{"value":0,"description":"none"}]}');
  device.addPropertyByString('custom-service:fault-code', '{"siid":6,"piid":6,"type":"urn:zhimi-spec:property:fault:00000006:zhimi-za5:1","description":"fault","format":"uint8","access":["read","notify"]}');
  device.addEventByString('custom-service:childlock-trigger', '{"siid":6,"eiid":2,"type":"urn:zhimi-spec:event:childlock-trigger:00005002:zhimi-za5:1","description":"childlock-trigger","arguments":[]}');
  device.addEventByString('custom-service:fault', '{"siid":6,"eiid":1,"type":"urn:zhimi-spec:event:fault:00005001:zhimi-za5:1","description":"fault","arguments":[6]}');
  return device;
}

function record(device, eventName) {
  const received = [];
  device.on(eventName, (...args) => received.push(args));
  return received;
}

test('pushed property values update the properties and are announced', () => {
  const device = makeDevice();
  const pushes = record(device, Events.MIOT_DEVICE_PROPERTIES_PUSHED);
  device._applyPushedProperties([{ siid: 2, piid: 1, value: true }, { siid: 9, piid: 9, value: 1 }]);
  assert.equal(device.getProperty('fan:on').getValue(), true);
  assert.equal(pushes.length, 1);
  assert.deepEqual(pushes[0][0].map(item => [item.property.getName(), item.value]), [['fan:on', true]], 'unknown properties are skipped');
});

test('a repeated pushed value is announced again (e.g. pressing the same button twice)', () => {
  const device = makeDevice();
  const pushes = record(device, Events.MIOT_DEVICE_PROPERTIES_PUSHED);
  device._applyPushedProperties([{ siid: 6, piid: 1, value: 1 }]);
  device._applyPushedProperties([{ siid: 6, piid: 1, value: 1 }]);
  assert.equal(pushes.length, 2);
});

test('a push with only unknown properties announces nothing', () => {
  const device = makeDevice();
  const pushes = record(device, Events.MIOT_DEVICE_PROPERTIES_PUSHED);
  device._applyPushedProperties([{ siid: 9, piid: 9, value: 1 }, null, { value: 3 }]);
  assert.equal(pushes.length, 0);
});

test('a pushed event is announced with its arguments mapped to properties', () => {
  const device = makeDevice();
  const events = record(device, Events.MIOT_DEVICE_EVENT_OCCURRED);
  device._applyPushedEvent({ siid: 6, eiid: 2, arguments: [] });
  device._applyPushedEvent({ siid: 6, eiid: 1, arguments: [{ piid: 6, value: 3 }] });
  device._applyPushedEvent({ siid: 7, eiid: 7, arguments: [] }); // unknown
  assert.equal(events.length, 2);
  assert.equal(events[0][0].getName(), 'custom-service:childlock-trigger');
  assert.deepEqual(events[0][1], []);
  assert.equal(events[1][0].getName(), 'custom-service:fault');
  assert.equal(events[1][1][0].property.getName(), 'custom-service:fault-code');
  assert.equal(events[1][1][0].value, 3);
});

function fakeProtocol() {
  const protocol = new EventEmitter();
  protocol.calls = [];
  protocol._socketSend = async () => { protocol.calls.push('probe'); };
  protocol.send = async (ip, method) => { protocol.calls.push(method); return { code: 0 }; };
  protocol.acknowledge = async () => {};
  return protocol;
}

function makeLocalDevice({ localSubscribe = true, cloud = false } = {}) {
  const device = makeDevice();
  device.connection.miioProtocol = fakeProtocol();
  device.connection.localConnected = true;
  device.started = true; // as after startPropertyPolling()
  device.connection.shouldUseMiCloud = () => cloud;
  device.setLocalSubscribe(localSubscribe);
  return device;
}

test('the subscription only starts when enabled and connected locally', () => {
  const disabled = makeLocalDevice({ localSubscribe: false });
  disabled.connection.startPushUpdates();
  assert.equal(disabled.connection.localSubscriber, null);

  const cloud = makeLocalDevice({ cloud: true });
  cloud.connection.startPushUpdates();
  assert.equal(cloud.connection.localSubscriber, null);

  const local = makeLocalDevice();
  local.connection.startPushUpdates();
  assert.ok(local.connection.localSubscriber, 'subscriber created');
  assert.equal(local.connection.localSubscriber.running, true);
  local.connection.localSubscriber.stop();
});

test('a stopped device does not start the subscription again', async () => {
  const device = makeLocalDevice();
  device._doInitialPropertiesFetch = async () => true;
  device._pollDeviceProperties = () => {};
  await device._startPropertyPolling();
  const subscriber = device.connection.localSubscriber;
  assert.equal(subscriber.running, true, 'started with the polling');
  device.stop();
  assert.equal(subscriber.running, false);
  await device._startPropertyPolling(); // e.g. an initial fetch that was still running
  assert.equal(subscriber.running, false);
});

test('setLocalSubscribe only accepts true', () => {
  const device = makeDevice();
  device.setLocalSubscribe('yes');
  assert.equal(device.isLocalSubscribeEnabled(), false);
  device.setLocalSubscribe(true);
  assert.equal(device.isLocalSubscribeEnabled(), true);
});

test('pushes from the subscriber reach the device, and disconnect stops the subscriber', async () => {
  const device = makeLocalDevice();
  const pushes = record(device, Events.MIOT_DEVICE_PROPERTIES_PUSHED);
  device.connection.startPushUpdates();
  const subscriber = device.connection.localSubscriber;
  device.connection.miioProtocol.emit('push', '192.0.2.20', { id: 1, method: 'properties_changed', params: [{ siid: 2, piid: 1, value: true }] });
  assert.equal(pushes.length, 1);

  device._disconnect();
  assert.equal(subscriber.running, false);
  assert.equal(device.connection.miioProtocol.listenerCount('push'), 0);

  device.connection.localConnected = true; // reconnected
  device.connection.startPushUpdates(); // reuses the same subscriber
  assert.equal(device.connection.localSubscriber, subscriber);
  assert.equal(subscriber.running, true);
  device.stop(); // unsubscribes
  assert.equal(subscriber.running, false);
});

test('a pushed event reaches the device', () => {
  const device = makeLocalDevice();
  const events = record(device, Events.MIOT_DEVICE_EVENT_OCCURRED);
  device.connection.startPushUpdates();
  device.connection.miioProtocol.emit('push', '192.0.2.20', { id: 2, method: 'event_occured', params: { siid: 6, eiid: 1, arguments: [{ piid: 6, value: 3 }] } });
  assert.equal(events.length, 1);
  assert.equal(events[0][0].getName(), 'custom-service:fault');
  device.stop();
});

test('stop() tells the device to stop pushing, a disconnect does not', () => {
  const device = makeLocalDevice();
  device.connection.startPushUpdates();
  const subscriber = device.connection.localSubscriber;
  subscriber.subscribedTimestamp = 1234; // subscribed
  device._disconnect();
  assert.ok(!device.connection.miioProtocol.calls.includes('miIO.unsub'), 'kept for the reconnect');

  device.connection.localConnected = true;
  device.connection.startPushUpdates();
  subscriber.subscribedTimestamp = 1234;
  device.stop();
  assert.ok(device.connection.miioProtocol.calls.includes('miIO.unsub'));
});
