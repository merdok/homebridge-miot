// Older Chuangmi smart plugs (chuangmi.plug.hmi206) do not answer MIoT property requests over
// the local network, but they do answer legacy miIO get_prop / set_power methods. When the user
// enables legacyLocalControl for the device, the plug reads and controls its state that way
// through the public MiotDevice API only.

const Events = require('../../constants/Events.js');

const PROP_KEYS = ['power', 'temperature'];

function isMiioOk(res) {
  return res === 'ok' ||
    (Array.isArray(res) && res[0] === 'ok') ||
    (!!res && typeof res === 'object' && res.code === 0);
}

function parsePower(raw) {
  if (raw === 'on' || raw === true || raw === 1 || raw === '1') {
    return true;
  }
  if (raw === 'off' || raw === false || raw === 0 || raw === '0') {
    return false;
  }
  return undefined;
}

function parseFiniteNumber(raw) {
  if (raw === null || raw === undefined || raw === '') {
    return undefined;
  }
  const num = Number(raw);
  return Number.isFinite(num) ? num : undefined;
}

class LegacyChuangmiPlugMiio {
  constructor(device) {
    this.device = device;
    this.pollInterval = null;
    this.reconnectTimer = null;
  }

  async read() {
    const result = await this.device.getMiotDevice().executeMethod('get_prop', PROP_KEYS);
    if (!Array.isArray(result) || result.length === 0) {
      throw new Error(`Unexpected legacy get_prop response: ${JSON.stringify(result)}`);
    }
    return {
      power: result[0],
      temperature: result[1]
    };
  }

  propertyValues(state) {
    const values = [];
    const onProp = this.device.getProperty('switch:on');
    const power = parsePower(state.power);
    if (onProp && power !== undefined) {
      values.push({ siid: onProp.siid, piid: onProp.piid, value: power });
    }
    const tempProp = this.device.getProperty('switch:temperature');
    const temperature = parseFiniteNumber(state.temperature);
    if (tempProp && temperature !== undefined) {
      values.push({ siid: tempProp.siid, piid: tempProp.piid, value: temperature });
    }
    return values;
  }

  async startPolling() {
    let state;
    try {
      state = await this.read();
    } catch (err) {
      this.device.logger.debug(`The plug does not answer the legacy get_prop method either: ${err.message}`);
      return false;
    }
    const miotDevice = this.device.getMiotDevice();
    this.device.logger.info('The plug answers the legacy miIO get_prop method. Reading its state that way.');
    miotDevice.updatePropertyValues(this.propertyValues(state), { initial: true });
    this.stopPolling();
    this.pollInterval = setInterval(() => this._poll(), miotDevice.getPollingInterval());
    return true;
  }

  async connectAndPoll() {
    this.stopPolling();
    const miotDevice = this.device.getMiotDevice();
    if (!miotDevice.isStarted()) {
      return false;
    }
    if (!miotDevice.isConnected()) {
      try {
        await miotDevice.connect();
      } catch (err) {
        this.device.logger.debug(`Legacy local connect failed: ${err.message}`);
        if (miotDevice.isStarted()) {
          this.reconnectTimer = setTimeout(() => this.connectAndPoll(), miotDevice.getPollingInterval());
        }
        return false;
      }
    }
    if (!miotDevice.isStarted()) {
      return false;
    }
    const started = await this.startPolling();
    if (!started) {
      this.device.logger.warn('The plug does not answer the legacy miIO get_prop method over the local network.');
      this.device.emit(Events.PROPERTY_POLLING_UNAVAILABLE, new Error('Legacy miIO get_prop failed.'));
    }
    return started;
  }

  stopPolling() {
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    clearInterval(this.pollInterval);
    this.pollInterval = null;
  }

  async _poll() {
    const miotDevice = this.device.getMiotDevice();
    if (!miotDevice.isStarted()) {
      this.stopPolling();
      return;
    }
    try {
      miotDevice.updatePropertyValues(this.propertyValues(await this.read()));
    } catch (err) {
      this.device.logger.debug(`Reading the legacy get_prop failed: ${err.message}`);
    }
  }

  handlesProperty(prop) {
    return !!(prop && prop.siid === 2 && prop.piid === 1);
  }

  async setPropertyValue(prop, adjustedValue) {
    const miotDevice = this.device.getMiotDevice();
    const res = await miotDevice.executeMethod('set_power', [adjustedValue ? 'on' : 'off']);
    if (!isMiioOk(res)) {
      throw new Error(`Legacy miIO set_power failed: ${JSON.stringify(res)}`);
    }
    miotDevice.updatePropertyValues([{ siid: prop.siid, piid: prop.piid, value: adjustedValue }]);
    return res;
  }
}

module.exports = LegacyChuangmiPlugMiio;
