const assert = require('node:assert/strict');
const test = require('node:test');
const hap = require('hap-nodejs');
const AbstractDevice = require('../lib/base/AbstractDevice.js');
const AccessoryFactory = require('../lib/factories/AccessoryFactory.js');

const C = hap.Characteristic;
const NO_RESPONSE = hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE;
const logger = { debug() {}, deepDebug() {}, info() {}, warn() {}, error(message) { assert.fail(message); } };

class TestDevice extends AbstractDevice {
  constructor() {
    super({ isConnected: () => this.connected }, 'Purifier', logger);
    this.connected = true;
  }
  updateAccessoryInformationService() {}
  _logPropsToMonitor() {}
}

function fixture(t) {
  const device = new TestDevice();
  const accessory = new hap.Accessory('Purifier', hap.uuid.generate('disconnected-no-response'));
  const service = accessory.addService(hap.Service.TemperatureSensor, 'Temperature');
  // same fallback as the accessory getters
  const getTemperature = () => device.connected ? 21 : 0;
  const temperature = service.getCharacteristic(C.CurrentTemperature).onGet(getTemperature);
  t.mock.method(AccessoryFactory, 'createAccessory', () => ({
    getAccessories: () => [accessory],
    updateAccessoryStatus: () => temperature.updateValue(getTemperature()),
  }));
  device.initDeviceAccessory('uuid', {}, { hap });
  return { device, accessory, service, temperature };
}

test('a disconnected device is No Response instead of 0 degrees', async t => {
  const { device, temperature } = fixture(t);
  device.updateAccessoryStatus();
  assert.equal(await temperature.handleGetRequest(), 21);

  device.connected = false;
  await assert.rejects(temperature.handleGetRequest(), error => error === NO_RESPONSE);
  device.updateAccessoryStatus();
  assert.equal(temperature.statusCode, NO_RESPONSE);
  assert.equal(temperature.value, 21, 'no made-up value is published');
});

test('the values are back once the device is connected again', async t => {
  const { device, temperature } = fixture(t);
  device.connected = false;
  device.updateAccessoryStatus();

  device.connected = true;
  device.updateAccessoryStatus();
  assert.equal(temperature.statusCode, hap.HAPStatus.SUCCESS);
  assert.equal(await temperature.handleGetRequest(), 21);
});

test('characteristics without a getter are left alone while disconnected', t => {
  const { device, accessory, service } = fixture(t);
  device.connected = false;
  device.updateAccessoryStatus();
  assert.equal(service.getCharacteristic(C.Name).statusCode, hap.HAPStatus.SUCCESS);
  const information = accessory.getService(hap.Service.AccessoryInformation);
  assert.ok(information.characteristics.every(characteristic => characteristic.statusCode === hap.HAPStatus.SUCCESS));
});
