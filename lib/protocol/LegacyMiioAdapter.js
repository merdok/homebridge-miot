const YEELINK_TRANSITION = ['smooth', 300];
const MIOT_CODE_OK = 0;
const MIOT_CODE_UNREADABLE = -4001;
const MIOT_CODE_UNWRITABLE = -4002;
const MIOT_CODE_ERROR = -4004;

/**
 * Returns true when a legacy miio command reply indicates success.
 * @param {*} res
 * @returns {boolean}
 */
function isMiioOk(res) {
  return res === 'ok' || (Array.isArray(res) && res[0] === 'ok');
}

/**
 * Rounds a finite numeric value and clamps it to [min, max].
 * Returns null if the input is nullish, empty, or non-finite.
 * @param {*} value
 * @param {number} min
 * @param {number} max
 * @returns {number|null}
 */
function clampInt(value, min, max) {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return null;
  }
  return Math.min(max, Math.max(min, Math.round(num)));
}

/**
 * Parses a legacy miio boolean/power value ("on"/"off", boolean, or 1/0).
 * @param {*} raw
 * @returns {boolean|null}
 */
function parsePower(raw) {
  if (raw === 'on' || raw === true || raw === 1) {
    return true;
  }
  if (raw === 'off' || raw === false || raw === 0) {
    return false;
  }
  return null;
}

/**
 * Parses a finite numeric value for sensor properties.
 * @param {*} raw
 * @returns {number|null}
 */
function parseFiniteNumber(raw) {
  if (raw === null || raw === undefined || raw === '') {
    return null;
  }
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

/**
 * Reads a chunk of MIOT properties via a single legacy `get_prop` call.
 * @param {import('./MiotDevice.js')} miotDevice
 * @param {Array<{did: string, siid: number, piid: number}>} params
 * @param {Record<string, {key: string, parse: (raw: *) => *}>} specMap
 * @returns {Promise<Array<{did: string, siid: number, piid: number, code: number, value?: *}>>}
 */
async function readMappedProps(miotDevice, params, specMap) {
  const keys = [];
  const keyIndex = new Map();

  for (const p of params) {
    const mapping = specMap[`${p.siid}.${p.piid}`];
    if (mapping && !keyIndex.has(mapping.key)) {
      keyIndex.set(mapping.key, keys.length);
      keys.push(mapping.key);
    }
  }

  let raw = [];
  if (keys.length > 0) {
    raw = await miotDevice.miioProtocol.send(miotDevice.ip, 'get_prop', keys);
    if (!Array.isArray(raw) || raw.length < keys.length) {
      throw new Error(`Invalid legacy miio get_prop response: ${JSON.stringify(raw)}`);
    }
  }

  return params.map((p) => {
    const mapping = specMap[`${p.siid}.${p.piid}`];
    if (!mapping) {
      return { did: p.did, siid: p.siid, piid: p.piid, code: MIOT_CODE_UNREADABLE };
    }
    const rawValue = raw[keyIndex.get(mapping.key)];
    const value = mapping.parse(rawValue);
    if (value === null || value === undefined) {
      return { did: p.did, siid: p.siid, piid: p.piid, code: MIOT_CODE_UNREADABLE };
    }
    return { did: p.did, siid: p.siid, piid: p.piid, code: MIOT_CODE_OK, value };
  });
}

const CHUANGMI_PLUG_SPEC = {
  '2.1': { key: 'power', parse: parsePower },
  '2.2': { key: 'temperature', parse: parseFiniteNumber }
};

/**
 * Attaches local legacy miio read/write handlers for Chuangmi smart plugs (e.g. chuangmi.plug.hmi206).
 * @param {import('./MiotDevice.js')} miotDevice
 */
function attachLegacyChuangmiPlug(miotDevice) {
  miotDevice.setLocalPropertyReader((params) => readMappedProps(miotDevice, params, CHUANGMI_PLUG_SPEC), true);

  miotDevice.setLocalPropertyWriter(async (params) => {
    const results = [];
    for (const p of params) {
      if (p.siid === 2 && p.piid === 1) {
        const res = await miotDevice.miioProtocol.send(miotDevice.ip, 'set_power', [p.value ? 'on' : 'off']);
        results.push({
          did: p.did,
          siid: p.siid,
          piid: p.piid,
          code: isMiioOk(res) ? MIOT_CODE_OK : MIOT_CODE_ERROR
        });
      } else {
        results.push({ did: p.did, siid: p.siid, piid: p.piid, code: MIOT_CODE_UNWRITABLE });
      }
    }
    return results;
  }, true);
}

const YEELINK_BULB_SPEC = {
  '2.1': { key: 'power', parse: parsePower },
  '2.2': { key: 'bright', parse: (raw) => clampInt(raw, 1, 100) },
  '2.3': { key: 'ct', parse: (raw) => clampInt(raw, 1700, 6500) },
  '2.4': { key: 'rgb', parse: (raw) => clampInt(raw, 1, 16777215) },
  '2.5': {
    key: 'color_mode',
    parse: (raw) => {
      const mode = parseFiniteNumber(raw);
      if (mode === null) {
        return null;
      }
      return mode === 2 ? 2 : 1;
    }
  }
};

/**
 * Sends a Yeelight setter command; if the bulb rejects it while powered off,
 * turns the bulb on smoothly and retries the setter once.
 * @param {import('./MiotDevice.js')} miotDevice
 * @param {string} method
 * @param {Array<*>} args
 * @returns {Promise<*>}
 */
async function sendYeelinkWithPowerOnRetry(miotDevice, method, args) {
  try {
    const res = await miotDevice.miioProtocol.send(miotDevice.ip, method, args);
    if (isMiioOk(res)) {
      return res;
    }
  } catch (err) {
    // Yeelight firmware often rejects set_bright/set_ct_abx/set_rgb while off
  }
  await miotDevice.miioProtocol.send(miotDevice.ip, 'set_power', ['on', ...YEELINK_TRANSITION]);
  return miotDevice.miioProtocol.send(miotDevice.ip, method, args);
}

/**
 * Attaches local legacy miio read/write/action handlers for Yeelight color bulbs
 * (e.g. yeelink.light.color3 and yeelink.light.color5).
 * @param {import('./MiotDevice.js')} miotDevice
 */
function attachLegacyYeelinkBulb(miotDevice) {
  miotDevice.setLocalPropertyReader((params) => readMappedProps(miotDevice, params, YEELINK_BULB_SPEC), true);

  miotDevice.setLocalPropertyWriter(async (params) => {
    const results = [];
    for (const p of params) {
      if (p.siid !== 2) {
        results.push({ did: p.did, siid: p.siid, piid: p.piid, code: MIOT_CODE_UNWRITABLE });
        continue;
      }

      let res;
      if (p.piid === 1) {
        res = await miotDevice.miioProtocol.send(miotDevice.ip, 'set_power', [
          p.value ? 'on' : 'off',
          ...YEELINK_TRANSITION
        ]);
      } else if (p.piid === 2) {
        const bright = clampInt(p.value, 1, 100);
        if (bright === null) {
          results.push({ did: p.did, siid: p.siid, piid: p.piid, code: MIOT_CODE_ERROR });
          continue;
        }
        res = await sendYeelinkWithPowerOnRetry(miotDevice, 'set_bright', [bright, ...YEELINK_TRANSITION]);
      } else if (p.piid === 3) {
        const ct = clampInt(p.value, 1700, 6500);
        if (ct === null) {
          results.push({ did: p.did, siid: p.siid, piid: p.piid, code: MIOT_CODE_ERROR });
          continue;
        }
        res = await sendYeelinkWithPowerOnRetry(miotDevice, 'set_ct_abx', [ct, ...YEELINK_TRANSITION]);
      } else if (p.piid === 4) {
        const rgb = clampInt(p.value, 1, 16777215);
        if (rgb === null) {
          results.push({ did: p.did, siid: p.siid, piid: p.piid, code: MIOT_CODE_ERROR });
          continue;
        }
        res = await sendYeelinkWithPowerOnRetry(miotDevice, 'set_rgb', [rgb, ...YEELINK_TRANSITION]);
      } else if (p.piid === 5) {
        if (Number(p.value) === 1) {
          const cachedRgb = clampInt(miotDevice.getPropertyByName('light:color')?.getValue(), 1, 16777215) ?? 16777215;
          res = await sendYeelinkWithPowerOnRetry(miotDevice, 'set_rgb', [cachedRgb, ...YEELINK_TRANSITION]);
        } else {
          const cachedCt = clampInt(miotDevice.getPropertyByName('light:color-temperature')?.getValue(), 1700, 6500) ?? 4000;
          res = await sendYeelinkWithPowerOnRetry(miotDevice, 'set_ct_abx', [cachedCt, ...YEELINK_TRANSITION]);
        }
      } else {
        results.push({ did: p.did, siid: p.siid, piid: p.piid, code: MIOT_CODE_UNWRITABLE });
        continue;
      }

      results.push({
        did: p.did,
        siid: p.siid,
        piid: p.piid,
        code: isMiioOk(res) ? MIOT_CODE_OK : MIOT_CODE_ERROR
      });
    }
    return results;
  }, true);

  miotDevice.setLocalActionExecutor(async (param) => {
    if (param && param.siid === 2 && param.aiid === 1) {
      const res = await miotDevice.miioProtocol.send(miotDevice.ip, 'toggle', []);
      return {
        did: param.did,
        siid: param.siid,
        aiid: param.aiid,
        code: isMiioOk(res) ? MIOT_CODE_OK : MIOT_CODE_ERROR
      };
    }
    return {
      did: param?.did,
      siid: param?.siid,
      aiid: param?.aiid,
      code: MIOT_CODE_ERROR
    };
  }, true);
}

module.exports = {
  attachLegacyChuangmiPlug,
  attachLegacyYeelinkBulb,
  isMiioOk
};
