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
function createWrapper(value, range = [0, 8, 1]) {
  const prop = new MiotProperty('screen:brightness', 7, 2, 'urn:miot-spec-v2:property:brightness:0000000D:zhimi-mb4:1', 'Brightness', PropFormat.UINT8, PropAccess.READ_WRITE_NOTIFY, PropUnit.NONE, range, []);
  prop.updateInternalValue(value);
  const device = { isConnected: () => true, setPropertyValue: (p, newValue) => p.updateInternalValue(newValue) };
  const api = { hap: { Service: {}, Characteristic: { Active: { ACTIVE: 1, INACTIVE: 0 } }, HapStatusError: class extends Error {}, HAPStatus: { SERVICE_COMMUNICATION_FAILURE: -1 } } };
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

// shown as a fan, HomeKit also sends "on" while the fan is on
test('a fan that is already on keeps its speed when it is turned on again', () => {
  const { wrapper, prop } = createWrapper(2);
  wrapper.setPropFanSwitchOn(0);
  wrapper.setPropFanSwitchOn(1);
  assert.equal(prop.getValue(), 2);

  prop.updateInternalValue(5); // set with the speed slider
  wrapper.setPropFanSwitchOn(1);
  assert.equal(prop.getValue(), 5, 'not the value saved at the last turn off');
});

test('a fan whose lowest value is not 0 can be turned on again after a turn off', () => {
  const { wrapper, prop } = createWrapper(4, [1, 8, 1]);
  wrapper.setPropFanSwitchOn(0);
  assert.equal(prop.getValue(), 1);
  wrapper.setPropFanSwitchOn(1);
  assert.equal(prop.getValue(), 4);
});
