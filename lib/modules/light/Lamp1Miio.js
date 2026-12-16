// The first Mi Desk Lamp uses Yeelight commands over the existing miIO socket.
// The property IDs match the light service in yeelink.light.lamp1.js.
const fields = {
  1: { key: 'power', method: 'set_power' },
  2: { key: 'bright', method: 'set_bright', min: 1, max: 100 },
  3: { key: 'ct', method: 'set_ct_abx', min: 2700, max: 6500 }
};

function fieldFor({ siid, piid }) {
  if (siid !== 2 || !Object.hasOwn(fields, piid)) {
    throw new Error(`Unsupported local lamp property ${siid}.${piid}`);
  }
  return fields[piid];
}

function checkNumber({ key, min, max }, value) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Invalid lamp ${key}`);
  }
  return value;
}

async function read(protocol, ip, params, options) {
  const props = params.map(fieldFor);
  const values = await protocol.send(ip, 'get_prop', props.map(prop => prop.key), options);
  if (!Array.isArray(values) || values.length !== params.length) {
    throw new Error('Incomplete lamp state');
  }
  return params.map((param, i) => {
    const raw = values[i];
    let value;
    if (props[i].key === 'power') {
      if (raw !== 'on' && raw !== 'off') throw new Error('Invalid lamp power state');
      value = raw === 'on';
    } else {
      value = checkNumber(props[i], typeof raw === 'string' ? Number(raw) : raw);
    }
    return { ...param, code: 0, value };
  });
}

async function write(protocol, ip, params) {
  const commands = params.map(param => {
    const field = fieldFor(param);
    let value = param.value;
    if (field.key === 'power') {
      if (typeof value !== 'boolean') throw new Error('Expected boolean lamp power');
      value = value ? 'on' : 'off';
    } else {
      checkNumber(field, value);
    }
    return { param, method: field.method, value };
  });

  const results = [];
  for (const { param, method, value } of commands) {
    const reply = await protocol.send(ip, method, [value, 'sudden', 0]);
    if (!Array.isArray(reply) || reply[0] !== 'ok') throw new Error(`Lamp rejected ${method}`);
    results.push({ ...param, code: 0 });
  }
  return results;
}

module.exports = { read, write };
