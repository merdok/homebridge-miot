const test = require('node:test');
const assert = require('node:assert/strict');
const hap = require('hap-nodejs');
const MiotDevice = require('../lib/protocol/MiotDevice');
const Device = require('../lib/modules/fan/devices/zhimi.fan.za5');
const Events = require('../lib/constants/Events');
const C = hap.Characteristic;
const S = hap.Service;

const uuid = hap.uuid.generate('event-triggers-test');

function makeLogger() {
  const logs = [];
  const logger = {};
  for (const level of ['info', 'warn', 'error', 'debug', 'deepDebug']) logger[level] = msg => logs.push({ level, msg });
  return { logger, warns: () => logs.filter(l => l.level === 'warn').map(l => l.msg) };
}

// zhimi.fan.za5: event custom-service:childlock-trigger (6.2), property
// custom-service:button-press (6.1, 1 = power, 2 = swing). Both verified on hardware.
async function fixture(eventTriggers, { localSubscribe = true } = {}) {
  const { logger, warns } = makeLogger();
  const miot = new MiotDevice('192.0.2.1', '00'.repeat(16), '123', 'zhimi.fan.za5', 'Fan', logger);
  miot.connection.localConnected = true;
  miot.setLocalSubscribe(localSubscribe);
  miot.connection.miioProtocol.getDevice(miot.connection.ip).deviceInfo = { model: 'zhimi.fan.za5' };
  const device = new Device(miot, 'Fan', logger);
  await device.initDevice();
  device.initDeviceAccessory(uuid, { eventTriggers }, { hap, platformAccessory: hap.Accessory }, {});
  const accessory = device.getAccessoryWrapper();
  const triggerServices = accessory.getAccessory().services.filter(service => service.UUID === S.StatelessProgrammableSwitch.UUID);
  const presses = triggerServices.map(service => {
    const fired = [];
    service.getCharacteristic(C.ProgrammableSwitchEvent).on('change', change => fired.push(change.newValue));
    return fired;
  });
  return { miot, device, accessory, triggerServices, presses, warns };
}

const pushProperty = (miot, siid, piid, value) => miot._applyPushedProperties([{ siid, piid, value }]);

test('an event trigger fires a single press when the event is pushed', async () => {
  const { miot, presses } = await fixture([{ event: 'custom-service:childlock-trigger', name: 'Child lock pressed' }]);
  miot._applyPushedEvent({ siid: 6, eiid: 2, arguments: [] });
  assert.deepEqual(presses[0], [C.ProgrammableSwitchEvent.SINGLE_PRESS]);
});

test('only the trigger of the pushed event fires', async () => {
  const { miot, presses } = await fixture([
    { event: 'custom-service:childlock-trigger', name: 'Child lock pressed' },
    { event: 'custom-service:fault', name: 'Fault' }
  ]);
  miot._applyPushedEvent({ siid: 6, eiid: 2, arguments: [] });
  assert.equal(presses[0].length, 1, 'child lock fired');
  assert.equal(presses[1].length, 0, 'fault did not fire');
});

test('an event trigger can be configured by siid.eiid', async () => {
  const { miot, presses } = await fixture([{ event: '6.2' }]);
  miot._applyPushedEvent({ siid: 6, eiid: 2, arguments: [] });
  assert.equal(presses[0].length, 1);
});

test('a property trigger fires on every push of its value, including repeats', async () => {
  const { miot, presses } = await fixture([
    { property: 'custom-service:button-press', value: '1', name: 'Power button' },
    { property: 'custom-service:button-press', value: '2', name: 'Swing button' }
  ]);
  pushProperty(miot, 6, 1, 1);
  pushProperty(miot, 6, 1, 1); // the same button pressed again
  pushProperty(miot, 6, 1, 2);
  pushProperty(miot, 6, 1, 0); // "no button pressed": neither fires
  assert.equal(presses[0].length, 2, 'power fired twice');
  assert.equal(presses[1].length, 1, 'swing fired once');
});

test('a polled value change does not fire a property trigger', async () => {
  const { device, presses } = await fixture([{ property: 'custom-service:button-press', value: '1' }]);
  device.getProperty('custom-service:button-press').updateInternalValue(1);
  device.getMiotDevice().emit(Events.MIOT_DEVICE_ALL_PROPERTIES_UPDATED, device.getMiotDevice());
  assert.equal(presses[0].length, 0);
});

test('invalid trigger entries are skipped with a warning', async () => {
  const { triggerServices, warns } = await fixture([
    { event: 'custom-service:does-not-exist' },
    { property: 'custom-service:does-not-exist', value: '1' },
    { property: 'custom-service:button-press' },
    { name: 'nothing' },
    'custom-service:childlock-trigger',
    { event: 'custom-service:childlock-trigger' }
  ]);
  assert.equal(triggerServices.length, 1, 'only the valid entry became a button');
  const etWarns = warns().filter(msg => msg.startsWith('=ET='));
  assert.equal(etWarns.length, 5);
  assert.ok(etWarns.some(msg => msg.includes('custom-service:does-not-exist does not exist')));
  assert.ok(etWarns.some(msg => msg.includes('has no value')));
});

test('several triggers get a service label and label indexes', async () => {
  const { accessory, triggerServices } = await fixture([
    { event: 'custom-service:childlock-trigger' },
    { property: 'custom-service:button-press', value: '1' }
  ]);
  const label = accessory.getAccessory().services.find(service => service.UUID === S.ServiceLabel.UUID);
  assert.ok(label, 'service label added');
  assert.equal(label.getCharacteristic(C.ServiceLabelNamespace).value, C.ServiceLabelNamespace.ARABIC_NUMERALS);
  assert.deepEqual(triggerServices.map(service => service.getCharacteristic(C.ServiceLabelIndex).value), [1, 2]);
});

test('a single trigger needs no service label', async () => {
  const { accessory } = await fixture([{ event: 'custom-service:childlock-trigger' }]);
  assert.equal(accessory.getAccessory().services.some(service => service.UUID === S.ServiceLabel.UUID), false);
});

test('without LAN push updates no trigger buttons are created, only a warning', async () => {
  const off = await fixture([{ event: 'custom-service:childlock-trigger' }], { localSubscribe: false });
  assert.equal(off.triggerServices.length, 0);
  assert.ok(off.warns().some(msg => msg.includes('need LAN push updates')));
  const on = await fixture([{ event: 'custom-service:childlock-trigger' }], { localSubscribe: true });
  assert.equal(on.triggerServices.length, 1);
  assert.equal(on.warns().some(msg => msg.includes('need LAN push updates')), false);
});

test('eventTriggers: true creates a button for every event the device declares', async () => {
  const { miot, triggerServices, presses } = await fixture(true);
  // zhimi.fan.za5 declares custom-service:fault and custom-service:childlock-trigger
  assert.equal(triggerServices.length, 2);
  miot._applyPushedEvent({ siid: 6, eiid: 2, arguments: [] });
  assert.deepEqual(presses.map(fired => fired.length).sort(), [0, 1], 'only the pushed event fired');
});

test('eventTriggers: false adds no buttons', async () => {
  const { triggerServices } = await fixture(false);
  assert.equal(triggerServices.length, 0);
});

test('no triggers configured adds no buttons', async () => {
  const { triggerServices } = await fixture(undefined);
  assert.equal(triggerServices.length, 0);
});
