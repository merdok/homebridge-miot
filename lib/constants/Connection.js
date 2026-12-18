// How a device is connected, chosen once before it starts (MiotDevice.setConnection)
module.exports = {
  AUTO: 'auto', // the local network when it works, otherwise the usual way (the MiCloud when required or forced)
  LOCAL: 'local', // always the local network
  CLOUD: 'cloud' // always the MiCloud
};
