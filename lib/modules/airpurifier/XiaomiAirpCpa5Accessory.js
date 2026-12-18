const AirPurifierAccessory = require('./AirPurifierAccessory.js');

const FAVORITE_LEVEL = 'air-purifier-favorite:fan-level';
const LEVEL_COUNT = 15;

class XiaomiAirpCpa5Accessory extends AirPurifierAccessory {
  setupMainAccessoryService() {
    super.setupMainAccessoryService();
    this.favoriteLevel = this.getDevice().getProperty(FAVORITE_LEVEL);
    if (this.favoriteLevel?.isReadable() && this.favoriteLevel.isWritable()) {
      this.rotationSpeed = this.airPurifierService.getCharacteristic(this.api.hap.Characteristic.RotationSpeed)
        .onGet(this.getManualRotationSpeed.bind(this))
        .onSet(this.setManualRotationSpeed.bind(this));
    }
  }

  setAirPurifierActiveState(state) {
    if (this.rotationSpeed && state === this.api.hap.Characteristic.Active.INACTIVE) {
      this.getSpeedWriteBatch().turningOff = true;
    }
    return super.setAirPurifierActiveState(state);
  }

  getSpeedWriteBatch() {
    // HAP calls the handlers for a bundled Off + speed + mode write in the
    // same turn. Wait until all have run before changing the fan level.
    this.speedWriteBatch ??= {
      turningOff: false,
      done: new Promise(resolve => setImmediate(() => {
        this.speedWriteBatch = undefined;
        resolve();
      })),
    };
    return this.speedWriteBatch;
  }

  isManualSpeedAvailable() {
    const device = this.getDevice();
    return device.isOn() && (device.isManualModeEnabled() || device.isFavoriteModeEnabled());
  }

  getManualRotationSpeed() {
    if (!this.isMiotDeviceConnected() || !this.isManualSpeedAvailable() || this.favoriteLevel.isValueInitial) {
      return 0;
    }
    // The MIoT enum lists level 0 as the first running speed.
    return Math.round((this.favoriteLevel.getValue() + 1) * 100 / LEVEL_COUNT);
  }

  async setManualRotationSpeed(value) {
    const batch = this.getSpeedWriteBatch();
    await batch.done;
    // Active handles power. A zero-percent speed write leaves the saved MIoT level alone.
    if (batch.turningOff || value === 0) return;

    const { HapStatusError, HAPStatus } = this.api.hap;
    if (!this.isMiotDeviceConnected()) {
      throw new HapStatusError(HAPStatus.SERVICE_COMMUNICATION_FAILURE);
    }
    if (!this.isManualSpeedAvailable()) return;

    const level = Math.max(0, Math.round(value * LEVEL_COUNT / 100) - 1);
    if (!this.favoriteLevel.isValueInitial && this.favoriteLevel.getValue() === level) return;

    try {
      await this.getDevice().getMiotDevice().setProperty(this.favoriteLevel, level);
    } catch (err) {
      this.getLogger().debug(`Failed to set the favorite level: ${err.message}`);
      throw new HapStatusError(HAPStatus.SERVICE_COMMUNICATION_FAILURE);
    }
  }

  updateAccessoryStatus() {
    super.updateAccessoryStatus();
    if (this.rotationSpeed) this.rotationSpeed.updateValue(this.getManualRotationSpeed());
  }
}

module.exports = XiaomiAirpCpa5Accessory;
