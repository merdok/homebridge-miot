const { test } = require('node:test');
const assert = require('node:assert/strict');
const PropertyWrapper = require('../lib/wrappers/PropertyWrapper.js');
const MiotProperty = require('../lib/spec/MiotProperty.js');
const PropFormat = require('../lib/constants/PropFormat.js');
const PropAccess = require('../lib/constants/PropAccess.js');
const PropUnit = require('../lib/constants/PropUnit.js');

// A value range property (e.g. the screen brightness of the zhimi.airpurifier.mb4) is shown as a
// lightbulb. Turning it off sets the lowest value, turning it on again has to restore the value
// it had before.
function createWrapper(value) {
  const prop = new MiotProperty('screen:brightness', 7, 2, 'urn:miot-spec-v2:property:brightness:0000000D:zhimi-mb4:1', 'Brightness', PropFormat.UINT8, PropAccess.READ_WRITE_NOTIFY, PropUnit.NONE, [0, 8, 1], []);
  prop.updateInternalValue(value);
  const device = { isConnected: () => true, setPropertyValue: (p, newValue) => p.updateInternalValue(newValue) };
  const api = { hap: { Service: {}, Characteristic: {}, HapStatusError: class extends Error {}, HAPStatus: { SERVICE_COMMUNICATION_FAILURE: -1 } } };
  const wrapper = new PropertyWrapper('Screen', prop, device, {}, api, { deepDebug() {}, warn() {} });
  wrapper.handleValueRange = () => {}; // no HomeKit service needed
  assert.equal(wrapper.prepareWrapper(), true);
  return { wrapper, prop };
}

test('turning on restores the value from the last turn off, not from the first one', () => {
  const { wrapper, prop } = createWrapper(2);
  wrapper.setPropBrightnessSwitchOn(false);
  assert.equal(prop.getValue(), 0);
  wrapper.setPropBrightnessSwitchOn(true);
  assert.equal(prop.getValue(), 2);

  prop.updateInternalValue(6);
  wrapper.setPropBrightnessSwitchOn(false);
  wrapper.setPropBrightnessSwitchOn(true);
  assert.equal(prop.getValue(), 6);
});

test('turning off twice keeps the value to restore', () => {
  const { wrapper, prop } = createWrapper(5);
  wrapper.setPropBrightnessSwitchOn(false);
  wrapper.setPropBrightnessSwitchOn(false);
  wrapper.setPropBrightnessSwitchOn(true);
  assert.equal(prop.getValue(), 5);
});

test('can be turned on after a turn off while it was already off', () => {
  const { wrapper, prop } = createWrapper(0);
  wrapper.setPropBrightnessSwitchOn(false);
  wrapper.setPropBrightnessSwitchOn(true);
  assert.equal(prop.getValue(), 8);
});
