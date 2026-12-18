const assert = require('node:assert/strict');
const test = require('node:test');

const BaseMatterAccessory = require('../lib/base/BaseMatterAccessory.js');

// BaseMatterAccessory is the generic part of a Matter accessory. These tests use a minimal
// fan-like accessory to show that a device type only provides its clusters, handlers and state.

class TestFanMatterAccessory extends BaseMatterAccessory {
  _matterDeviceTypeName() { return 'Fan'; }
  _deviceLabel() { return 'Fan'; }
  _defaultClusterNames() { return { OnOff: 'onOff', FanControl: 'fanControl' }; }
  _buildClusters(existing) {
    return {
      onOff: this._mergeCluster(existing.onOff, { onOff: this.device.on }),
      fanControl: this._mergeCluster(existing.fanControl, { percentSetting: this.device.speed })
    };
  }
  _attachHandlers() {
    this.accessory.handlers = { onOff: { on: async () => { this.device.on = true; } } };
  }
  async _syncMatterState() {
    await this._updateClusterState(this._clusterNames().OnOff, { onOff: this.device.on });
    await this._updateClusterState(this._clusterNames().FanControl, { percentSetting: this.device.speed });
  }
  _extraContext() { return { speedSteps: 3 }; }
}

function makeDevice(state = {}) {
  return {
    on: false, speed: 30, connected: true, reachable: true, ...state,
    getModel() { return 'zhimi.fan.za5'; },
    getType() { return 'Fan'; },
    getMiotDevice() { return { getDeviceId: () => '4242' }; },
    isConnected() { return this.connected; },
    async isReachable() { return this.reachable; }
  };
}

function makeApi(clusterNames) {
  const updates = [];
  const api = {
    matter: {
      deviceTypes: { Fan: { name: 'FanDevice' } },
      clusterNames,
      updateAccessoryState: async (uuid, cluster, attributes) => { updates.push([uuid, cluster, attributes]); }
    }
  };
  return { api, updates };
}

const noopLogger = { info() {}, warn() {}, error() {}, debug() {}, deepDebug() {} };

async function makeAccessory({ device = makeDevice(), clusterNames, restored = null, config = {} } = {}) {
  const { api, updates } = makeApi(clusterNames);
  const wrapper = await new TestFanMatterAccessory('Fan', device, 'fan-uuid', config, api, noopLogger, { firmwareRev: '2.1.0' }, restored).init();
  return { wrapper, device, api, updates };
}

test('init builds the accessory with the device type, identity, context, clusters and handlers', async () => {
  const { wrapper, api } = await makeAccessory();
  const accessory = wrapper.getMatterAccessory();
  assert.equal(accessory.UUID, 'fan-uuid');
  assert.equal(accessory.displayName, 'Fan');
  assert.equal(accessory.deviceType, api.matter.deviceTypes.Fan);
  assert.equal(accessory.serialNumber, '4242');
  assert.equal(accessory.manufacturer, 'Zhimi');
  assert.equal(accessory.model, 'zhimi.fan.za5');
  assert.equal(accessory.firmwareRevision, '2.1.0');
  assert.deepEqual(accessory.context, { plugin: 'homebridge-miot', deviceType: 'Fan', model: 'zhimi.fan.za5', speedSteps: 3 });
  assert.deepEqual(accessory.clusters, { onOff: { onOff: false }, fanControl: { percentSetting: 30 } });
  assert.equal(typeof accessory.handlers.onOff.on, 'function');
});

test('init fails clearly when Homebridge has no Matter api for the device type', async () => {
  const wrapper = new TestFanMatterAccessory('Fan', makeDevice(), 'fan-uuid', {}, { matter: { deviceTypes: {} } }, noopLogger);
  await assert.rejects(wrapper.init(), /Homebridge Matter api is not available - cannot expose the fan through Matter\./);
});

test('a restored accessory is updated in place, keeping its context and cluster values', async () => {
  const restored = { UUID: 'fan-uuid', displayName: 'Old name', context: { custom: 1 }, clusters: { fanControl: { percentSetting: 10, extra: 'kept' } } };
  const { wrapper } = await makeAccessory({ restored });
  assert.equal(wrapper.getMatterAccessory(), restored, 'same object');
  assert.equal(restored.displayName, 'Fan');
  assert.equal(restored.context.custom, 1);
  assert.deepEqual(restored.clusters.fanControl, { percentSetting: 30, extra: 'kept' });
});

test('a status update only sends the attributes that changed', async () => {
  const { wrapper, device, updates } = await makeAccessory();
  await wrapper._syncMatterState();
  assert.deepEqual(updates, [], 'nothing changed since init');
  device.on = true;
  await wrapper._syncMatterState();
  assert.deepEqual(updates, [['fan-uuid', 'onOff', { onOff: true }]]);
  assert.equal(wrapper.getMatterAccessory().clusters.onOff.onOff, true, 'local copy updated');
  await wrapper._syncMatterState();
  assert.equal(updates.length, 1, 'not sent again');
});

test('updateAccessoryStatus syncs in the background and only logs a failing sync', async () => {
  const { wrapper, api } = await makeAccessory();
  const debugs = [];
  wrapper.logger = { ...noopLogger, debug: msg => debugs.push(msg) };
  wrapper.device.on = true;
  api.matter.updateAccessoryState = async () => { throw new Error('endpoint gone'); };
  wrapper.updateAccessoryStatus();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(debugs, ['Matter fan state sync failed: endpoint gone']);
});

test('state reads come from the local cluster copy, using the cluster names of Homebridge', async () => {
  const { wrapper } = await makeAccessory({ clusterNames: { OnOff: 'OnOffCluster' } });
  assert.equal(await wrapper.handleStateRead('OnOffCluster', 'onOff'), false);
  assert.equal(await wrapper.handleStateRead('fanControl', 'percentSetting'), 30, 'default name when Homebridge has no own name');
  assert.equal(wrapper._localClusterName('OnOffCluster'), 'onOff');
  assert.equal(wrapper._localClusterName('unknownCluster'), 'unknownCluster');
});

test('updates use the cluster names of Homebridge but keep the local cluster keys', async () => {
  const { wrapper, device, updates } = await makeAccessory({ clusterNames: { FanControl: 'FanControlCluster' } });
  device.speed = 70;
  await wrapper._syncMatterState();
  assert.deepEqual(updates, [['fan-uuid', 'FanControlCluster', { percentSetting: 70 }]]);
  assert.equal(wrapper.getMatterAccessory().clusters.fanControl.percentSetting, 70);
});

test('state reads fail when the device is not reachable', async () => {
  const { wrapper, device } = await makeAccessory();
  device.reachable = false;
  await assert.rejects(wrapper.handleStateRead('onOff', 'onOff'), /Fan is not reachable locally or through MiCloud\./);
});

test('commands are refused for a disabled or disconnected device', async () => {
  const disabled = await makeAccessory({ config: { deviceEnabled: false } });
  assert.throws(() => disabled.wrapper._assertDeviceConnected(), /Fan is disabled in the Homebridge config\./);
  const offline = await makeAccessory({ device: makeDevice({ connected: false }) });
  assert.throws(() => offline.wrapper._assertDeviceConnected(), /Fan is not connected\./);
});

test('the manufacturer comes from the model prefix', async () => {
  const { wrapper, device } = await makeAccessory();
  device.getModel = () => 'yeelink.light.lamp1';
  assert.equal(wrapper._getManufacturerName(), 'Yeelight Technology');
  device.getModel = () => '';
  assert.equal(wrapper._getManufacturerName(), 'Xiaomi');
});
