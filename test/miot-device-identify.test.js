const assert = require('node:assert/strict');
const test = require('node:test');

const MiotDevice = require('../lib/protocol/MiotDevice.js');
const Events = require('../lib/constants/Events.js');

// A device without a configured model is identified by the model it reports. When it
// reports none, the identification failed with an unhandled promise rejection (the result
// of _identfiyDeviceInternal was not awaited), which ends Homebridge on Node.js 22+,
// instead of the usual "Stopping device identify!" error.

function makeDevice(reportedModel, { cloud = false } = {}) {
  const logs = [];
  const record = level => msg => logs.push({ level, msg: String(msg) });
  const logger = { info: record('info'), warn: record('warn'), error: record('error'), debug: record('debug'), deepDebug() {} };
  const device = new MiotDevice('192.0.2.1', 'token', '123', undefined, 'Fan', logger);
  device.connection.shouldUseMiCloud = () => cloud;
  device.connection._connectToLocalDevice = async () => {};
  device.connection._connectToCloudDevice = async () => {};
  device.connection.getDeviceInfo = () => ({ model: reportedModel });
  device.connection.getCloudDeviceInfo = () => ({ model: reportedModel });
  device.connection._waitBeforeRetry = async () => assert.fail('an unknown model must not be retried');
  return { device, logs };
}

async function identify(device, t) {
  const rejections = [];
  const onRejection = err => rejections.push(err);
  process.on('unhandledRejection', onRejection);
  t.after(() => process.off('unhandledRejection', onRejection));
  await device._identifyDevice();
  await new Promise(resolve => setImmediate(resolve)); // give an unhandled rejection the chance to show up
  return rejections;
}

for (const cloud of [false, true]) {
  const via = cloud ? 'MiCloud' : 'local network';
  test(`a device that reports no model over the ${via} stops the identification with an error`, async t => {
    const { device, logs } = makeDevice(undefined, { cloud });
    const rejections = await identify(device, t);
    assert.deepEqual(rejections, [], 'no unhandled promise rejection');
    assert.ok(logs.some(l => l.level === 'error' && l.msg === 'Stopping device identify! Missing or invalid required information!'), JSON.stringify(logs));
  });

  test(`a device that reports its model over the ${via} is identified`, async t => {
    const { device } = makeDevice('zhimi.fan.za5', { cloud });
    let identified = null;
    device.on(Events.MIOT_DEVICE_IDENTIFIED, d => { identified = d; });
    const rejections = await identify(device, t);
    assert.deepEqual(rejections, []);
    assert.equal(identified, device);
    assert.equal(device.model, 'zhimi.fan.za5');
  });
}
