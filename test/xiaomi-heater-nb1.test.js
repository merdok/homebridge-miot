const assert = require('node:assert/strict');
const test = require('node:test');

const MiotDevice = require('../lib/protocol/MiotDevice.js');
const XiaomiHeaterNb1 = require('../lib/modules/heater/devices/xiaomi.heater.nb1.js');

const noopLogger = { info() {}, warn() {}, error() {}, debug() {}, deepDebug() {}, table() {} };

// Issue #783: dedicated definition for the Xiaomi Smart Graphene Heater
// (xiaomi.heater.nb1), distinct from the existing zhimi.heater.nb1. Verify the
// inline spec parses and registers, and that the HeaterDevice base resolves its
// native control properties.
function makeDevice() {
  const md = new MiotDevice('127.0.0.1', 'token', 'did', 'xiaomi.heater.nb1', 'Heater', noopLogger);
  const dev = new XiaomiHeaterNb1(md, 'Heater', noopLogger);
  dev.initDeviceServices();
  dev.initDeviceProperties();
  dev.initDeviceActions();
  dev.initDeviceEvents();
  return dev;
}

test('registers all services, properties and the toggle action with correct ids', () => {
  const dev = makeDevice();
  assert.equal(dev.getAllServices().length, 8, 'eight services registered');

  const expected = [
    ['heater:on', 2, 1], ['heater:fault', 2, 2], ['heater:mode', 2, 3], ['heater:target-temperature', 2, 5],
    ['environment:temperature', 3, 2], ['fan-control:horizontal-swing', 4, 2], ['indicator-light:on', 5, 1],
    ['alarm:alarm', 7, 1], ['physical-controls-locked:physical-controls-locked', 8, 1],
    ['delay:delay', 9, 1], ['delay:delay-time', 9, 2], ['delay:delay-remain-time', 9, 3],
    ['custom-service:country-code', 10, 1]
  ];
  for (const [name, siid, piid] of expected) {
    const p = dev.getProperty(name);
    assert.ok(p, `${name} is registered`);
    assert.equal(p.getServiceId(), siid, `${name} siid`);
    assert.equal(p.getId(), piid, `${name} piid`);
  }

  assert.ok(dev.getAction('heater:toggle'), 'toggle action registered');
});

test('the heater base resolves its native control properties', () => {
  const dev = makeDevice();
  assert.ok(dev.onProp(), 'onProp resolves heater:on');
  assert.ok(dev.modeProp(), 'modeProp resolves heater:mode');
  assert.ok(dev.faultProp(), 'faultProp resolves heater:fault');
  assert.ok(dev.targetTemperatureProp(), 'targetTemperatureProp resolves heater:target-temperature');
});

test('device info is correct and does not require MiCloud', () => {
  const dev = makeDevice();
  assert.equal(dev.getDeviceName(), 'Xiaomi Smart Graphene Heater');
  assert.equal(dev.requiresMiCloud(), false);
  assert.match(dev.getMiotSpecUrl(), /xiaomi-nb1/);
});
