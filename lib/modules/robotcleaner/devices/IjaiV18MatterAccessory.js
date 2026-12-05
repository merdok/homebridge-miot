const fs = require('fs').promises;
const RobotCleanerMatterAccessory = require('../RobotCleanerMatterAccessory.js');
const { MATTER_RVC_OPERATIONAL_STATES } = require('../RobotCleanerMatterUtils.js');

class IjaiV18MatterAccessory extends RobotCleanerMatterAccessory {
  constructor(...args) {
    super(...args);
    this.savedState = this.restoredMatterAccessory?.context || {};
    this.cacheWrite = Promise.resolve();
    this.selectionInvalid = false;
    this.selectedMapId = null;
  }

  _assertJobEditable() {
    if (this.device.isVacuumWorking() || this.device.getOperationalStateFlags().isPaused) {
      throw new Error('Cannot change a job while it is running or paused.');
    }
  }

  async _setCleanMode(newMode) {
    this._assertJobEditable();
    await this._updateClusterState(this._clusterNames().RvcCleanMode, { currentMode: newMode });
    this.currentCleanMode = newMode;
    this._updateContext();
    await this._saveCachedRooms(this.cachedRooms);
  }

  _getCleanModeCandidates(restoredCleanMode) {
    return [this.savedState.currentCleanMode, ...super._getCleanModeCandidates(restoredCleanMode)];
  }

  _getSupportedCleanModes() {
    return this.device.getMatterCleaningPresets().map(({ options, ...mode }) => mode);
  }

  _getCleaningOptions(cleanMode = this.currentCleanMode) {
    const preset = this.device.getMatterCleaningPresets().find(mode => mode.mode === cleanMode);
    return preset ? { ...preset.options } : super._getCleaningOptions(cleanMode);
  }

  _getRoomCleaningOptions(cleaningOptions, rooms) {
    const options = super._getRoomCleaningOptions(cleaningOptions, rooms);
    if (this.selectedMapId) options.mapId = this.selectedMapId;
    return options;
  }

  async handlePause() {
    this.logger.info('Matter pause requested.');
    return this._runOperationalCommand('pauseCleaning', MATTER_RVC_OPERATIONAL_STATES.PAUSED, this._roomCommandOptions());
  }

  async handleResume() {
    this.logger.info('Matter resume requested.');
    const options = { ...this._getCleaningOptions(), ...this._roomCommandOptions() };
    return this._runOperationalCommand('resumeCleaning', MATTER_RVC_OPERATIONAL_STATES.RUNNING, options);
  }

  _roomCommandOptions() {
    const roomIds = this._getSelectedRooms().map(room => room.vendorId);
    return roomIds.length ? { roomIds, ...(this.selectedMapId ? { mapId: this.selectedMapId } : {}) } : {};
  }

  async handleSelectAreas(request = {}) {
    this._assertJobEditable();
    if (!Array.isArray(request.newAreas)) throw new Error('Area selection must be an array.');

    const selectedAreaIds = this._validateSelectedAreas(request.newAreas);
    const mapId = this._getMapIdForAreas(selectedAreaIds);
    await this._updateClusterState(this._clusterNames().ServiceArea, { selectedAreas: selectedAreaIds });
    this.selectedAreaIds = selectedAreaIds;
    this.selectedMapId = mapId;
    this.selectionInvalid = false;
    this._updateContext();
    await this._saveCachedRooms(this.cachedRooms);
  }

  _getSelectedRooms() {
    const rooms = super._getSelectedRooms();
    if (this.selectionInvalid || rooms.length !== this.selectedAreaIds.length ||
        (this.selectedMapId && rooms.some(room => room.mapId !== this.selectedMapId))) {
      throw new Error('Select rooms again after the map or room list changed.');
    }
    return rooms;
  }

  _getMapIdForAreas(areaIds) {
    const maps = new Set(areaIds.map(id => this.areaIdToRoom.get(id).mapId));
    return maps.size === 1 ? maps.values().next().value : null;
  }

  _getSavedAreaSelection() {
    return this.savedState.selectedAreaIds ?? super._getSavedAreaSelection();
  }

  _getRestoredSelectedAreaIds() {
    const savedSelection = this._getSavedAreaSelection();
    const selectedAreaIds = super._getRestoredSelectedAreaIds();
    this.selectionInvalid = this.savedState.selectionInvalid === true ||
      (Array.isArray(savedSelection) && selectedAreaIds.length !== new Set(savedSelection).size);
    this.selectedMapId = this.savedState.selectedMapId ?? this._getMapIdForAreas(selectedAreaIds);
    return selectedAreaIds;
  }

  async _applyDiscoveredRooms(discoveredRooms) {
    if (!discoveredRooms) return;

    this.cachedRooms = discoveredRooms;
    this._refreshRoomSelection();
    await this._saveCachedRooms(discoveredRooms);
    await this._publishDiscoveredAreas();
  }

  _reconcileSelectedAreas(keepSelection) {
    const previousCount = this.selectedAreaIds.length;
    super._reconcileSelectedAreas(keepSelection);
    this.selectionInvalid ||= this.selectedAreaIds.length !== previousCount;
  }

  _buildClusters(existingClusters) {
    const clusters = super._buildClusters(existingClusters);
    if (clusters.serviceArea) delete clusters.serviceArea.progress;
    return clusters;
  }

  _getBatteryState() {
    return this.device.getMatterBatteryState();
  }

  _buildPowerSourceCluster(existingCluster) {
    const batteryState = this._getBatteryState();
    return {
      ...super._buildPowerSourceCluster(existingCluster, batteryState),
      batChargeState: batteryState.batChargeState
    };
  }

  async _updateClusterState(clusterName, attributes = {}) {
    if (!clusterName || !this.api.matter || !this.accessory) return;

    const localClusterName = this._localClusterName(clusterName);
    const localState = this.accessory.clusters[localClusterName] || {};
    // Homebridge can acknowledge updates before applying them to the endpoint.
    const endpointState = await this.api.matter.getAccessoryState?.(this.uuid, clusterName);
    const changedAttributes = this._getChangedClusterAttributes(endpointState ?? localState, attributes);
    if (Object.keys(changedAttributes).length) {
      await this.api.matter.updateAccessoryState(this.uuid, clusterName, changedAttributes);
    }
    this.accessory.clusters[localClusterName] = { ...localState, ...attributes };
  }

  _roomContext() {
    return {
      selectedMapId: this.selectedMapId,
      selectionInvalid: this.selectionInvalid,
      currentCleanMode: this.currentCleanMode
    };
  }

  _updateContext() {
    super._updateContext();
    if (this.accessory) Object.assign(this.accessory.context, this._roomContext());
  }

  async _loadCachedRooms() {
    if (!this.roomCacheFile) return [];

    try {
      const cache = JSON.parse(await fs.readFile(this.roomCacheFile, 'utf8'));
      this.savedState = { ...this.savedState, ...cache };
      return Array.isArray(cache.rooms) ? cache.rooms : [];
    } catch (err) {
      return Array.isArray(this.savedState.rooms)
        ? this.savedState.rooms.map(room => ({ ...room, id: room.vendorId ?? room.id }))
        : [];
    }
  }

  async _saveCachedRooms(rooms) {
    if (!this.roomCacheFile) return;

    const cacheContent = JSON.stringify({
      updatedAt: new Date().toISOString(),
      rooms,
      selectedAreaIds: this.selectedAreaIds,
      ...this._roomContext()
    }, null, 2);
    const save = this.cacheWrite.then(async () => {
      await fs.writeFile(this.roomCacheFile + '.tmp', cacheContent, 'utf8');
      await fs.rename(this.roomCacheFile + '.tmp', this.roomCacheFile);
    });
    this.cacheWrite = save.catch(() => {});
    return save;
  }
}

module.exports = IjaiV18MatterAccessory;
