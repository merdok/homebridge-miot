const fs = require('fs');
const path = require('path');
const DeviceConfig = require('../platform/DeviceConfig.js');
const MiotDeviceController = require('../platform/MiotDeviceController.js');
const DevTypes = require('../constants/DevTypes.js');
const Events = require('../constants/Events.js');
const Connection = require('../constants/Connection.js');
const LanChecks = require('./LanChecks.js');

const MODULES_DIR = path.join(__dirname, '..', 'modules');
const DEFAULT_TIMEOUT_MS = 30000;
const CHECK_ORDER = ['connection', 'miot', 'plugin', 'subscribe'];

// Sets up a device the same way the plugin does in Homebridge (identify, device class, initial
// property fetch) and reports what the plugin does with it: which device class it uses, how it
// connects and which values it reads. Used by `miot device`. It only uses the local network.
//
// Resolves with { ok: true, info, properties } or { ok: false, reason, info? }.
async function runDeviceCheck({ ip, token, model, storagePath, log, timeoutMs = DEFAULT_TIMEOUT_MS, deepDebug = false }) {
  const deviceConfig = new DeviceConfig({ name: ip, ip, token, model, deepDebugLog: deepDebug }, { storagePath });
  const controller = new MiotDeviceController(deviceConfig, { log });
  controller.setConnection(Connection.LOCAL); // this command only uses the local network

  let finish;
  const result = new Promise(resolve => { finish = resolve; });
  const timer = setTimeout(() => finish({
    ok: false,
    reason: `The device did not answer within ${timeoutMs / 1000} seconds. Check the ip and the token with miot test.`,
    info: controller.getDevice() ? describeDevice(controller) : undefined
  }), timeoutMs);

  controller.on(MiotDeviceController.DEVICE_READY, () => {
    const miotDevice = controller.getMiotDevice();

    const done = () => finish({ ok: true, info: describeDevice(controller), properties: readProperties(miotDevice) });
    miotDevice.once(Events.MIOT_DEVICE_INITIAL_PROPERTY_FETCH_DONE, done);
    miotDevice.once(Events.MIOT_DEVICE_ALL_PROPERTIES_UPDATED, done);
    // the device class reports it when it cannot read the properties another way either
    controller.getDevice().once(Events.PROPERTY_POLLING_UNAVAILABLE, () => {
      finish({ ok: false, reason: 'The device does not answer MIoT property requests over the local network.', info: describeDevice(controller) });
    });
    controller.startPolling();
  });

  try {
    await controller.start();
    return await result;
  } finally {
    clearTimeout(timer);
    controller.destroy();
  }
}

function describeDevice(controller) {
  const device = controller.getDevice();
  const miotDevice = controller.getMiotDevice();
  return {
    name: device.getDeviceName(),
    model: miotDevice.getModel(),
    deviceId: miotDevice.getDeviceId(),
    firmware: miotDevice.getFirmwareRevision(),
    type: device.getType(),
    deviceClass: describeDeviceClass(device, miotDevice.getModel()),
    requiresMiCloud: device.requiresMiCloud()
  };
}

// How the plugin supports the model: with its own class, a class for the device type, or generic.
function describeDeviceClass(device, model) {
  const type = device.getType();
  if (type === DevTypes.UNKNOWN) {
    return { kind: 'unknown', text: 'not supported: no device class and no spec, only basic functions' };
  }
  if (type === DevTypes.CUSTOM) {
    return { kind: 'custom', text: 'custom accessory (customAccessory is set)' };
  }
  if (type === DevTypes.GENERIC) {
    return { kind: 'generic', text: 'generic device built from the spec, not all functions are mapped' };
  }
  if (hasModelClass(model)) {
    return { kind: 'model', text: `a device class for this model (${device.constructor.name})` };
  }
  return { kind: 'type', text: `the ${type} device type, identified from the spec, not all functions might work` };
}

function hasModelClass(model) {
  if (!model) return false;
  try {
    return fs.readdirSync(MODULES_DIR).some(module => fs.existsSync(path.join(MODULES_DIR, module, 'devices', `${model}.js`)));
  } catch (err) {
    return false;
  }
}

// The readable properties with their values, in the order of the spec.
function readProperties(miotDevice) {
  return miotDevice.getAllPropertyNames()
    .map(name => miotDevice.getPropertyByName(name))
    .filter(property => property.isReadable())
    .map(property => ({
      name: property.getName(),
      id: `${property.getServiceId()}.${property.getId()}`,
      value: property.getValue(),
      // false for properties the plugin does not request from the device
      read: !property.isValueInitial
    }));
}

// The full device report behind `miot device` and the Device test in the Homebridge UI. It runs the
// LAN checks (connection, local MIoT, LAN push updates, see LanChecks.runDeviceTest) with the given
// miIO protocol, and when local MIoT works it sets the device up like the plugin does
// (runDeviceCheck). The warnings and errors of the plugin become steps of the report; log gets the
// rest of the plugin log.
//
// Resolves with { ok, lanInfo, info, properties, steps }: ok is false when the device cannot be
// used, info and properties come from the plugin setup, steps are { check, level, text } in the
// order connection, miot, plugin, subscribe.
async function runDeviceReport({ protocol, ip, token, model, storagePath, log, timeoutMs, retries, timeout, fetchSpec }) {
  const lan = await LanChecks.runDeviceTest(protocol, ip, token, { retries, timeout, fetchSpec });
  const steps = [...lan.steps];
  const step = (level, text) => steps.push({ check: 'plugin', level, text });
  let setup = null;
  const report = ok => ({ ok, lanInfo: lan.info, info: setup && setup.info, properties: setup && setup.properties, steps: sortSteps(steps) });

  if (!lan.connected || lan.miot === 'no-miot') {
    return report(false);
  }
  if (lan.miot !== 'ok') {
    step('info', 'The device was not set up like the plugin does, because that needs local MIoT. The plugin reaches it through the MiCloud.');
    return report(true);
  }

  const pluginLog = {
    info: message => log && log.info(message),
    debug: message => log && log.debug(message),
    warn: message => step('warn', `The plugin warned: ${message}`),
    error: message => step('error', `The plugin reported an error: ${message}`)
  };
  setup = await runDeviceCheck({ ip, token, model, storagePath, log: pluginLog, timeoutMs });
  if (!setup.ok) {
    step('error', setup.reason);
    return report(false);
  }
  const readCount = setup.properties.filter(property => property.read).length;
  if (['model', 'custom'].includes(setup.info.deviceClass.kind)) {
    step('success', `The device works with the plugin: ${setup.info.deviceClass.text}, ${readCount} properties read.`);
  } else {
    step('warn', `The device answers, but the plugin only supports it partly: ${setup.info.deviceClass.text}. Consider requesting device support.`);
  }
  return report(true);
}

// keeps the order of the steps within a check
function sortSteps(steps) {
  return CHECK_ORDER.flatMap(check => steps.filter(item => item.check === check));
}

module.exports = {
  runDeviceCheck,
  runDeviceReport,
  describeDeviceClass
};
