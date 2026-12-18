// Older Roborock robots do not answer MIoT property requests over the local network, but they do
// answer the legacy miIO get_status method. When the MIoT property polling stops as unsupported,
// the robot cleaner reads its state with get_status instead.

const STATE_GO_CHARGING = 6;
const STATE_CHARGING = 8;
const STATE_PAUSED = 10;
const STATE_ERROR = 12;
const CLEANING_STATES = [5, 11, 17, 18];

const firstValue = value => Array.isArray(value) ? value[0] : value;

class LegacyMiioStatus {
  constructor(robot) {
    this.robot = robot;
    this.pollInterval = null;
  }

  // the get_status answer, throws when the robot does not know the method
  async read() {
    const result = await this.robot.getMiotDevice().executeMethod('get_status', []);
    this.robot.legacyMiioSupported = true;
    return Array.isArray(result) ? result[0] || {} : result || {};
  }

  // the values of the robot properties that the get_status answer has: [{ siid, piid, value }]
  propertyValues(status) {
    return ['vacuum:status', 'vacuum:mode', 'vacuum:speed-level', 'battery:battery-level', 'battery:charging-state']
      .map(name => this.robot.getProperty(name))
      .filter(Boolean)
      .map(property => ({ siid: property.siid, piid: property.piid, value: this.propertyValue(status, property.getName()) }))
      .filter(item => item.value !== undefined);
  }

  propertyValue(status, propertyName) {
    if (propertyName === 'vacuum:status') {
      return this.mapState(status.state);
    }
    if (propertyName === 'vacuum:mode' || propertyName === 'vacuum:speed-level') {
      return status.fan_power;
    }
    if (propertyName === 'battery:battery-level') {
      return status.battery;
    }
    if (propertyName === 'battery:charging-state') {
      return firstValue(status.state === STATE_CHARGING ? this.robot.chargingStateChargingValue() : this.robot.chargingStateNotChargingValue());
    }
    return undefined;
  }

  mapState(state) {
    if (CLEANING_STATES.includes(state)) return firstValue(this.robot.statusSweepingValue());
    if (state === STATE_PAUSED) return firstValue(this.robot.statusPausedValue());
    if (state === STATE_GO_CHARGING) return firstValue(this.robot.statusGoChargingValue());
    if (state === STATE_CHARGING) return firstValue(this.robot.statusChargingValue());
    if (state === STATE_ERROR) return firstValue(this.robot.statusErrorValue());
    return firstValue(this.robot.statusIdleValue());
  }

  // Reads get_status now and then with the polling interval of the device. Returns false when the
  // robot does not answer get_status.
  async startPolling() {
    let status;
    try {
      status = await this.read();
    } catch (err) {
      this.robot.logger.debug(`The robot does not answer the legacy get_status method either: ${err.message}`);
      return false;
    }
    const miotDevice = this.robot.getMiotDevice();
    this.robot.logger.info(`The robot answers the legacy miIO get_status method. Reading its state that way.`);
    miotDevice.updatePropertyValues(this.propertyValues(status), { initial: true });
    this.stopPolling();
    this.pollInterval = setInterval(() => this._poll(), miotDevice.getPollingInterval());
    return true;
  }

  stopPolling() {
    clearInterval(this.pollInterval);
    this.pollInterval = null;
  }

  async _poll() {
    const miotDevice = this.robot.getMiotDevice();
    if (!miotDevice.isStarted()) {
      this.stopPolling();
      return;
    }
    try {
      miotDevice.updatePropertyValues(this.propertyValues(await this.read()));
    } catch (err) {
      this.robot.logger.debug(`Reading the legacy get_status failed: ${err.message}`);
    }
  }
}

module.exports = LegacyMiioStatus;
