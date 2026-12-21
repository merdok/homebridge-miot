// Older Yeelight color bulbs (yeelink.light.color3, yeelink.light.color5) do not answer MIoT
// property requests over the local network, but they do answer legacy miIO get_prop / set_* /
// toggle methods. When the user enables legacyLocalControl for the device, the bulb reads and
// controls its state that way through the public MiotDevice API only.

const Events = require('../../constants/Events.js');

const PROP_KEYS = ['power', 'bright', 'ct', 'rgb', 'color_mode'];
const YEELINK_TRANSITION = ['smooth', 300];
const HANDLED_PIIDS = [1, 2, 3, 4, 5];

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

function clampInt(raw, min, max) {
  const num = parseFiniteNumber(raw);
  if (num === null || num === undefined) {
    return undefined;
  }
  return Math.min(max, Math.max(min, Math.round(num)));
}

class LegacyYeelinkMiio {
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
      bright: result[1],
      ct: result[2],
      rgb: result[3],
      color_mode: result[4]
    };
  }

  propertyValues(state) {
    const mode = parseFiniteNumber(state.color_mode);
    const mapped = {
      'light:on': parsePower(state.power),
      'light:brightness': clampInt(state.bright, 1, 100),
      'light:color-temperature': clampInt(state.ct, 1700, 6500),
      'light:color': clampInt(state.rgb, 1, 16777215),
      'light:mode': mode === undefined ? undefined : (mode === 2 ? 2 : 1)
    };
    return Object.entries(mapped)
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => ({ property: this.device.getProperty(name), value }))
      .filter(item => item.property)
      .map(({ property, value }) => ({ siid: property.siid, piid: property.piid, value }));
  }

  async startPolling() {
    let state;
    try {
      state = await this.read();
    } catch (err) {
      this.device.logger.debug(`The light does not answer the legacy get_prop method either: ${err.message}`);
      return false;
    }
    const miotDevice = this.device.getMiotDevice();
    this.device.logger.info('The light answers the legacy miIO get_prop method. Reading its state that way.');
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
      this.device.logger.warn('The light does not answer the legacy miIO get_prop method over the local network.');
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
    return !!(prop && prop.siid === 2 && HANDLED_PIIDS.includes(prop.piid));
  }

  handlesAction(action) {
    return !!(action && action.siid === 2 && action.aiid === 1);
  }

  // Yeelight firmware often rejects set_bright / set_ct_abx / set_rgb while powered off.
  async _sendWithPowerOnRetry(method, args) {
    const miotDevice = this.device.getMiotDevice();
    try {
      const res = await miotDevice.executeMethod(method, args);
      if (isMiioOk(res)) {
        return { res, poweredOn: false };
      }
    } catch (err) {
      this.device.logger.debug(`Legacy ${method} failed, turning light on and retrying: ${err.message}`);
    }
    await miotDevice.executeMethod('set_power', ['on', ...YEELINK_TRANSITION]);
    const retryRes = await miotDevice.executeMethod(method, args);
    return { res: retryRes, poweredOn: true };
  }

  async setPropertyValue(prop, adjustedValue) {
    const miotDevice = this.device.getMiotDevice();
    let method;
    let res;
    let poweredOn = false;

    if (prop.piid === 1) {
      method = 'set_power';
      res = await miotDevice.executeMethod(method, [adjustedValue ? 'on' : 'off', ...YEELINK_TRANSITION]);
    } else if (prop.piid === 2) {
      const bright = clampInt(adjustedValue, 1, 100);
      if (bright === undefined) {
        throw new Error(`Invalid legacy brightness value: ${adjustedValue}`);
      }
      method = 'set_bright';
      ({ res, poweredOn } = await this._sendWithPowerOnRetry(method, [bright, ...YEELINK_TRANSITION]));
    } else if (prop.piid === 3) {
      const ct = clampInt(adjustedValue, 1700, 6500);
      if (ct === undefined) {
        throw new Error(`Invalid legacy color temperature value: ${adjustedValue}`);
      }
      method = 'set_ct_abx';
      ({ res, poweredOn } = await this._sendWithPowerOnRetry(method, [ct, ...YEELINK_TRANSITION]));
    } else if (prop.piid === 4) {
      const rgb = clampInt(adjustedValue, 1, 16777215);
      if (rgb === undefined) {
        throw new Error(`Invalid legacy RGB color value: ${adjustedValue}`);
      }
      method = 'set_rgb';
      ({ res, poweredOn } = await this._sendWithPowerOnRetry(method, [rgb, ...YEELINK_TRANSITION]));
    } else if (prop.piid === 5) {
      if (Number(adjustedValue) === 1) {
        const cachedRgb = clampInt(this.device.getPropertyValue('light:color'), 1, 16777215) ?? 16777215;
        method = 'set_rgb';
        ({ res, poweredOn } = await this._sendWithPowerOnRetry(method, [cachedRgb, ...YEELINK_TRANSITION]));
      } else {
        const cachedCt = clampInt(this.device.getPropertyValue('light:color-temperature'), 1700, 6500) ?? 4000;
        method = 'set_ct_abx';
        ({ res, poweredOn } = await this._sendWithPowerOnRetry(method, [cachedCt, ...YEELINK_TRANSITION]));
      }
    } else {
      throw new Error(`Unsupported legacy Yeelight property: ${prop.siid}.${prop.piid}`);
    }

    if (!isMiioOk(res)) {
      throw new Error(`Legacy miIO ${method} failed: ${JSON.stringify(res)}`);
    }

    const updates = [{ siid: prop.siid, piid: prop.piid, value: adjustedValue }];
    if (poweredOn) {
      updates.push({ siid: 2, piid: 1, value: true });
    }
    miotDevice.updatePropertyValues(updates);
    return res;
  }

  async fireAction(action) {
    if (!this.handlesAction(action)) {
      throw new Error(`Unsupported legacy Yeelight action: ${action && action.siid}.${action && action.aiid}`);
    }
    const miotDevice = this.device.getMiotDevice();
    const res = await miotDevice.executeMethod('toggle', []);
    if (!isMiioOk(res)) {
      throw new Error(`Legacy miIO toggle failed: ${JSON.stringify(res)}`);
    }
    try {
      miotDevice.updatePropertyValues(this.propertyValues(await this.read()));
    } catch (err) {
      this.device.logger.debug(`Reading the legacy get_prop after toggle failed: ${err.message}`);
    }
    return res;
  }
}

module.exports = LegacyYeelinkMiio;
