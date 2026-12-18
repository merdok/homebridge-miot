// The generic part of a Matter accessory: registering and restoring the Homebridge Matter
// accessory, keeping its cluster state in sync without sending unchanged values, and reading
// the state for Matter controllers. A device type extends it and provides its clusters,
// handlers and state (see RobotCleanerMatterAccessory).
//
// Hooks for subclasses:
//   _matterDeviceTypeName()   key in api.matter.deviceTypes, e.g. 'RoboticVacuumCleaner'
//   _deviceLabel()            used in errors and logs, e.g. 'Robot cleaner'
//   _defaultClusterNames()    { ApiName: 'localClusterKey' } for the clusters it uses
//   _prepare()                async, runs in init() before the accessory is built
//   _buildClusters(existing)  the cluster state, merged with the restored one
//   _attachHandlers()         sets this.accessory.handlers
//   _syncMatterState()        async, pushes the current device state
//   _afterStatusUpdate()      runs after each status update
//   _extraContext()           extra fields for accessory.context
class BaseMatterAccessory {
  constructor(name, device, uuid, config, api, logger, cachedDeviceInfo = {}, restoredMatterAccessory = null, options = {}) {
    this.name = name;
    this.device = device;
    this.uuid = uuid;
    this.config = config || {};
    this.api = api;
    this.logger = logger;
    this.cachedDeviceInfo = cachedDeviceInfo || {};
    this.restoredMatterAccessory = restoredMatterAccessory;
    this.options = options || {};
    this.accessory = null;
    this.reachable = false;
  }

  async init() {
    // fail fast if the Homebridge Matter api is missing or does not expose the device type.
    // every other api.matter access is guarded, so without this init() would throw mid-build at _createOrUpdateAccessory.
    if (!this.api.matter || !this.api.matter.deviceTypes || !this.api.matter.deviceTypes[this._matterDeviceTypeName()]) {
      throw new Error(`Homebridge Matter api is not available - cannot expose the ${this._deviceLabel().toLowerCase()} through Matter.`);
    }

    await this._prepare();
    this.accessory = this._createOrUpdateAccessory();
    this._attachHandlers();

    return this;
  }

  getMatterAccessory() {
    return this.accessory;
  }

  updateAccessoryStatus() {
    this._syncMatterState().catch((err) => {
      this.logger.debug(`Matter ${this._deviceLabel().toLowerCase()} state sync failed: ${err.message}`);
    });
    this._afterStatusUpdate();
  }

  async handleStateRead(cluster, attribute) {
    this.reachable = await this.device.isReachable();
    if (!this.reachable) {
      throw new Error(`${this._deviceLabel()} is not reachable locally or through MiCloud.`);
    }

    const localClusterName = this._localClusterName(cluster);
    return this.accessory?.clusters?.[localClusterName]?.[attribute];
  }


  /*----------========== HOOKS ==========----------*/

  _matterDeviceTypeName() {
    throw new Error(`${this.constructor.name} must define _matterDeviceTypeName()`);
  }

  _deviceLabel() {
    return 'Device';
  }

  _defaultClusterNames() {
    return {};
  }

  async _prepare() {}

  _buildClusters(existingClusters = {}) {
    return {};
  }

  _attachHandlers() {
    this.accessory.handlers = {};
  }

  async _syncMatterState() {}

  _afterStatusUpdate() {}

  _extraContext() {
    return {};
  }


  /*----------========== ACCESSORY ==========----------*/

  _createOrUpdateAccessory() {
    // a restored accessory is updated in place, so Homebridge keeps the same object
    const accessory = this.restoredMatterAccessory || {
      UUID: this.uuid,
      displayName: this.name
    };
    const clusters = this._buildClusters(accessory.clusters || {});

    accessory.UUID = this.uuid;
    accessory.displayName = this.name;
    accessory.deviceType = this.api.matter.deviceTypes[this._matterDeviceTypeName()];
    accessory.serialNumber = this._getSerialNumber();
    accessory.manufacturer = this._getManufacturerName();
    accessory.model = this.device.getModel() || this.cachedDeviceInfo.model || 'Unknown';
    accessory.firmwareRevision = this.cachedDeviceInfo.firmwareRev || 'Unknown';
    accessory.context = {
      ...(accessory.context || {}),
      plugin: 'homebridge-miot',
      deviceType: this.device.getType(),
      model: accessory.model,
      ...this._extraContext()
    };
    accessory.clusters = clusters;
    accessory.getState = async (cluster, attribute) => this.handleStateRead(cluster, attribute);

    return accessory;
  }

  _updateContext(extraContext = this._extraContext()) {
    if (this.accessory) {
      this.accessory.context = {
        ...(this.accessory.context || {}),
        ...extraContext
      };
    }
  }

  _mergeCluster(existingCluster = {}, clusterDefaults = {}) {
    return {
      ...existingCluster,
      ...clusterDefaults
    };
  }


  /*----------========== CLUSTER STATE ==========----------*/

  // Sends only the attributes that changed, and keeps the local copy in sync.
  async _updateClusterState(clusterName, attributes = {}) {
    if (!clusterName || !this.api.matter || !this.accessory) {
      return;
    }

    const localClusterName = this._localClusterName(clusterName);
    const currentClusterState = this.accessory.clusters[localClusterName] || {};
    const changedAttributes = this._getChangedClusterAttributes(currentClusterState, attributes);

    if (Object.keys(changedAttributes).length === 0) {
      return;
    }

    this.accessory.clusters[localClusterName] = {
      ...currentClusterState,
      ...changedAttributes
    };

    await this.api.matter.updateAccessoryState(this.uuid, clusterName, changedAttributes);
  }

  _getChangedClusterAttributes(currentClusterState, attributes) {
    const changedAttributes = {};
    for (const [key, value] of Object.entries(attributes)) {
      if (JSON.stringify(currentClusterState[key]) !== JSON.stringify(value)) {
        changedAttributes[key] = value;
      }
    }
    return changedAttributes;
  }

  // The cluster names Homebridge uses, which can differ from our local cluster keys.
  _clusterNames() {
    return {
      ...this._defaultClusterNames(),
      ...(this.api.matter?.clusterNames || {})
    };
  }

  _localClusterName(clusterName) {
    const names = this._clusterNames();
    for (const [apiName, localName] of Object.entries(this._defaultClusterNames())) {
      if (clusterName === names[apiName]) return localName;
    }
    return clusterName;
  }


  /*----------========== HELPERS ==========----------*/

  _assertDeviceConnected() {
    if (this.config.deviceEnabled === false) {
      throw new Error(`${this._deviceLabel()} is disabled in the Homebridge config.`);
    }
    if (!this.device.isConnected()) {
      throw new Error(`${this._deviceLabel()} is not connected.`);
    }
  }

  _getManufacturerName() {
    const model = this.device.getModel() || this.cachedDeviceInfo.model || '';
    if (model.includes('yeelink.')) {
      return 'Yeelight Technology';
    }
    if (model.includes('.')) {
      const manufacturer = model.split('.')[0];
      return manufacturer.charAt(0).toUpperCase() + manufacturer.substring(1);
    }
    return 'Xiaomi';
  }

  _getSerialNumber() {
    return this.device.getMiotDevice().getDeviceId() || this.cachedDeviceInfo.deviceId || this.uuid;
  }
}

module.exports = BaseMatterAccessory;
