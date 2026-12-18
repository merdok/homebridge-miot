<span align="center">

# homebridge-miot

[![verified-by-homebridge](https://badgen.net/badge/homebridge/verified/purple)](https://github.com/homebridge/homebridge/wiki/Verified-Plugins)
[![homebridge-miot](https://badgen.net/npm/v/homebridge-miot?icon=npm)](https://www.npmjs.com/package/homebridge-miot)
[![mit-license](https://badgen.net/npm/license/lodash)](https://github.com/merdok/homebridge-miot/blob/master/LICENSE)
[![follow-me-on-twitter](https://badgen.net/badge/icon/twitter?icon=twitter&label=merdok_dev)](https://twitter.com/merdok_dev)
[![join-discord](https://badgen.net/badge/icon/discord?icon=discord&label=homebridge-miot)](https://discord.gg/c9AWNESQMg)

</span>

`homebridge-miot` is a plugin for homebridge which allows you to control any device supporting the miot protocol from Xiaomi!  
The goal is to add Homekit support to miot devices and make them fully controllable from the native Homekit iOS app and Siri.

#### Feedback and contribution is helpful and will improve the plugin!
#### If your device is not supported please create a request and specify the device model and type.

### Features
* Integrates miot devices into Homekit
* Detect device types automatically via miot spec or by local device implementations
* Fully customizable Homekit accessories
* Homekit automations for your miot devices

### Supported device types
* Fan
* Ceiling Fan
* Heater
* Humidifier
* Dehumidifier
* Air Purifier
* Air Conditioner
* Outlet
* Curtain
* Fresh Air System
* Robot Cleaner - [Room Cleaning guide](https://github.com/merdok/homebridge-miot/blob/main/docs/robotcleaner.md)
* Light
* Airer
* Oven
* Air Fryer
* Coffee Machine
* Camera
* Bath Heater
* Kettle
* Thermostat
* Switch
* Air Monitor
* Cooker
* Speaker
* Contact Sensor
* Gateway
* Video Doorbell
* Pet Feeder
* Temperature Humidity Sensor
* Submersion Sensor
* Plant Monitor
* Motion Sensor
* Diffuser
* Occupancy Sensor

More device types will be added!

For a full list of supported devices by model check here: [all supported devices by model](https://github.com/merdok/homebridge-miot/blob/main/supported_devices.md).

#### Even if your device is not on the supported devices list, worry not! The plugin will use the miot spec to categorize your device as best as possible.

## Installation

If you are new to homebridge, please first read the homebridge [documentation](https://github.com/homebridge/homebridge#readme).
If you are running on a Raspberry, you will find a tutorial in the [homebridge wiki](https://github.com/homebridge/homebridge/wiki/Install-Homebridge-on-Raspbian).

Install homebridge:
```sh
sudo npm install -g homebridge
```

Install homebridge-miot:
```sh
sudo npm install -g homebridge-miot
```

## Configuration

Add the `miot` platform in `config.json` in your home directory inside `.homebridge`.

Add your devices in the `devices`  array.

Example configuration:

```js
{
  "platforms": [
    {
      "name": "miot",
      "platform": "miot",
      "micloud": {
        "username": "miotuser@mio.com",
        "password": "mySecretPassword",
        "country": "cn"
      },
      "devices": [
        {
          "name": "Xiaomi Smartmi Fan 3",
          "ip": "192.168.0.83",
          "token": "63d4d8fba83f94aa5ad8f96536c84c12",
          "pollingInterval": 10,
          "horizontalMoveControl": true,
          "buzzerControl": true,
          "ledControl": true,
          "modeControl": true,
          "offDelayControl": true,
          "ioniserControl": true,
          "horizontalAngleButtons": [
            5,
            60,
            100
          ],
          "actionButtons": [
            {
              "action": "fan:toggle",
              "name": "Toggle power action",
              "params": [
                123
              ]
            },
            {
              "action": "2.3",
              "name": "Toggle mode action"
            }
          ],
          "methodButtons": [
            {
              "method": "get_room_mapping",
              "name": "Get room mapping"
            }
          ],
          "propertyControl": [
            {
              "property": "fan:anion",
              "name": "Control anion"
            },
            {
              "property": "2.7",
              "value": 0,
              "name": "Set natural wind mode"
            },
            {
              "property": "custom-service:speed-level",
              "config": {
                "type": "fan"
              }
            }
          ],
          "propertyMonitor": [
            {
              "property": "battery:battery-level",
              "name": "Show bat level only when mode 1",
              "linkedProperty": "vacuum:mode",
              "linkedPropertyValue": 1
            },
            {
              "property": "vacuum:mode",
              "value": 2,
              "name": "Notify when mode 2 set"
            },
            {
              "property": "battery:battery-level",
              "value": 15,
              "valueOperator": "lessOrEqual",
              "name": "Low Battery"
            }
          ]
        }
      ]
    }
  ]
}
```

### Token
For the plugin to work the device token is required. The plugin offers you two ways to retrieve the token for your devices:
- You can use the plugin's settings in homebridge-config-ui-x (Homebridge Ui), where you will find a **"Discover All Devices via MiCloud"** button, which can automatically get the tokens for all your devices!
- Another way it to use the command line tools, simply type `miot cloud-devices -u <username> -p <password>` in the command line to get the tokens for all your devices!

Other ways:  
- guide to retrieve token manually: [obtaining mi device token](https://github.com/merdok/homebridge-miot/blob/master/obtain_token.md).  
- a great tool to easily retrieve the token: [Xiaomi Cloud Tokens Extractor](https://github.com/PiotrMachowski/Xiaomi-cloud-tokens-extractor).

### Configuration
Keep in mind that your device needs to support the feature which you enable, otherwise you will not see any effect.
#### Platform configuration fields
- `platform` [required]
Must always be **"miot"**.
- `name` [optional]
Name of the platform, shown as the prefix of the plugin's lines in the Homebridge log. The Homebridge UI uses it to filter the **Plugin Logs** view, which stays empty when it is not set. **Default: "miot"**
- `devices` [required]
A list of your devices.
- `micloud` [optional]
This is a global configuration object for the MiCloud connection. When specified, this credentials will be used when a device requires a MiCloud connection. Some older devices require a MiCloud connection in order to be controlled! **Default: "" (not specified)**
  - Can also be specified even when no devices require the MiCloud, in that case additional information for the devices will be retrieved.
  - An object should have the following properties:
    - *username* - [required] the MiCloud username
    - *password* - [required] the MiCloud password
    - *country* - [optional] the country where the servers are located for your devices. **Default: "cn"**
    - *forceMiCloud* - [optional] forces to use MiCloud even when the device supports local commands. Matter-enabled robot cleaners try local MIOT first and fall back to HAP/MiCloud when local setup fails. **Default: false**
    - *useCachedSession* - [optional] use a cached MiCloud session. Useful when 2FA is needed for the account and as a connection/reachability fallback for Matter robots. The recommended QR-code flow handles Xiaomi's browser-only authentication; the UI can also reuse the latest successful discovery login when **Cache MiCloud session** is pressed. **Default: false**
    - *timeout* - [optional] set a custom request timeout in milliseconds. **Default: 5000**
- `nameLanguage` [optional]
Selects the language for automatically generated MIoT and HomeKit service display names. Supported values are `auto`, `zh-Hans`, `zh-Hant`, `de`, `ru`, and `en`. `auto` uses the effective device or global `micloud.country`; an explicit language is independent from the MiCloud server country. When omitted, the existing naming behavior is preserved. Official MIoT names are cached under `spec/localization/` and refreshed at most once every 30 days. **Default: "" (not specified)**
#### General device configuration fields
- `name` [required]
The name of the accessory.
- `ip` [required]
The ip address of your device.
- `token` [required]
The token of your device.
- `deviceId` [optional]
The deviceId is required for a MiCloud connection and for automatic local IP discovery. If neither is used and it is not specified, an attempt will be made to retrieve it from a local connection to the device. **Default: "" (not specified)**
- `localDiscovery` [optional]
Discover the current IP by numeric miIO device ID on startup and reconnection. Requires `deviceId`, the existing device token, and UDP port 54321 on the same broadcast network. Discovery uses no cloud requests; the plugin checks the device ID and authenticates the subsequent response before accepting a connection. Failed discovery falls back to the last address. Keep the saved `ip` unchanged: existing accessory identities can depend on it. This option does not change `stableId` or require re-pairing. **Default: false**
- `localSubscribe` [optional]
**Experimental.** Ask the device to push property changes and events over the local network, so HomeKit updates instantly instead of at the next poll. Only some devices support this: on startup the plugin checks the device and logs either `LAN push updates enabled.` or that the device does not support it, in which case nothing changes and polling continues as before. Polling always stays active as the fallback. Works with local connections only (not with `forceMiCloud`). You can check a device first with `miot test`, see [LAN push updates](#lan-push-updates). **Default: false**
- `stableId` [optional]
Any unique value, for example the device MAC address (case does not matter). When set, the HomeKit accessory identity is derived from it instead of the token, ip and deviceId, so re-pairing the device in Mi Home, which issues a new token, keeps the accessory with its room, scenes and automations. Setting or changing it re-creates the accessory once. **Default: "" (not specified)**
- `model` [optional]
The device model if known. Should only be specified when certain about the device model. If specified then the accessory will be created instantly without the need to first discover and identify the device. **Default: "" (not specified)**
- `nameLanguage` [optional]
Overrides the platform `nameLanguage` for this device. `auto` uses this device's effective `micloud.country`. **Default: platform setting**
- `micloud` [optional]
When specified overwrites the global setting for the device. Useful when you have devices on different servers or want to force certain devices to use MiCloud. **Default: "" (not specified)**
- `prefsDir` [optional]
The directory where the device info will be stored. **Default: "~/.homebridge/.xiaomiMiot"**
- `pollingInterval` [optional]
The device state polling interval in seconds. **Default: 15**
- `propertyChunkSize` [optional]
Size of a property chunk when syncing properties with the device. A lower value might reduce the load on the device. Range 1-14 **Default: device class default, if not defined -> 14**
- `deepDebugLog` [optional]
Enables additional more detailed debug log. Useful when trying to figure out issues with the plugin. **Default: false**
- `silentLog` [optional]
When enabled all log output will only appear in debug mode. **Default: false**
- `deviceEnabled` [optional]
Whether the device is enabled. Disabling the device will not initiate polling. Useful when a device is longer offline and it should not automatically reconnect. **Default: true**
- `matterEnabled` [optional]
Robot Cleaner only. Exposes the robot through Homebridge Matter. Homebridge 2.x Matter must also be enabled on the main bridge or this plugin's child bridge. **Default: false**
- `matterConnection` [optional]
Robot Cleaner only. Selects `auto`, `local`, or `cloud`. Auto tries local MIOT first and uses configured MiCloud as a fallback. If neither path responds, Matter reports the robot unavailable instead of serving stale state. See the [Robot Cleaner guide](https://github.com/merdok/homebridge-miot/blob/main/docs/robotcleaner.md). **Default: auto**
- `matterHomeKitDockSwitch` [optional]
Robot Cleaner only. Adds a momentary HomeKit **Return to Dock** switch alongside a Matter robot so Apple Home automations and Shortcuts can send it home. The Homebridge bridge must also be paired with Apple Home. **Default: false**
- `customAccessory` [optional]
Creates a custom empty accessory for the device which can be manually populated with services. Requires ***actionButtons***, ***propertyControl***, ***propertyMonitor*** or ***eventTriggers*** to be set. **Default: false**
- `onlyMainService` [optional]
Only the main accessory service will be created without any additional services. Useful when wanting to have a clean layout. ***actionButtons***, ***propertyControl***, ***propertyMonitor*** or ***eventTriggers*** can be used to manually add services. **Default: false**
- `buzzerControl` [optional]
Whether the buzzer service is enabled. This allows to turn on/off the device buzzer/alarm. **Default: true**
- `ledControl` [optional]
Whether the led service is enabled. This allows to turn on/off the device LED. **Default: true**
- `childLockControl` [optional]
Whether the child lock control service is enabled. This allows to turn on/off the device child lock. **Default: true**
- `modeControl` [optional]
Show mode switches which allow to change the device mode. **Default: true**
- `suppressAutoServiceCreation` [optional]
Suppress auto creation of some sensor services. **Default: "" (not specified)**
  - Set an array of service names which should be disabled
  - Available services: *temperature*, *relativeHumidity*, *illumination*
  - Only takes effect if a device supports the specified service and the service is NOT a main device service
- `actionButtons` [optional]
Show additional action switches if the device supports any. **Default: false**
  - Set to *true* or *false* to show/hide all actions available on the device
  - Set an array of action names or action ids to only show the desired actions
  - You can also set an array of objects as the value which enables advanced configuration. An object can have the following properties:
    - *action* - [required] the action name or action id
    - *name* - [optional] the name of the switch
    - *params* - [optional] parameters to be used for the action, not all actions support parameters
- `methodButtons` [optional]
Execute a raw miio method on the device. Can be useful for advanced robot cleaner configuration. **Default: "" (not specified)**
  - Creates statless switches which when pressed execute the method, the result of the method call is printed in the log
  - Set an array of method names to only show the desired method buttons
  - You can also set an array of objects as the value which enables advanced configuration. An object can have the following properties:
    - *method* - [required] the method name
    - *name* - [optional] the name of the switch
    - *params* - [optional] parameters to be used for the method call
- `propertyControl` [optional]
Allows to control any properties of your device. **Default: "" (not specified)**
  - Creates ui controls on your device based on the property type
  - Set an array of property names or property ids
  - You can also set an array of objects as the value which enables advanced configuration. An object can have the following properties:
    - *property* - [required] the property name or id
    - *name* - [optional] the name of the control
    - *value* - [optional] a fixed value which will be set to the property. When specified will create a stateless switch
    - *bitMask* - [optional] a single-bit mask for a readable and writable `uint32` property. Creates a switch for that bit; cannot be used together with *value*. See the property control config section below.
    - *linkedProperty* - [optional] linked property used for status checking. Useful when control should only be possible when for example the device is on
    - *linkedPropertyValue* - [optional] the value of the linked property
    - *config* - [optional] a configuration object, for details see below
- `propertyMonitor` [optional]
Allows to monitor any properties of your device. **Default: "" (not specified)**
  - Creates a light sensor to display numeric values. String values are logged
  - Set an array of property names or property ids
  - You can also set an array of objects as the value which enables advanced configuration. An object can have the following properties:
    - *property* - [required] the property name or id
    - *name* - [optional] the name of the control
    - *value* - [optional] when a fixed value is specified instead of a light sensor a presence sensor will be created which triggers when the property has the specified value
    - *valueOperator* - [optional] defines the operator which should be used when comparing the value to the property value. Only takes effect when a value is set. Possible values *equal*, *less*, *greater*, *lessOrEqual*, *greaterOrEqual*, *contains*. **Default: "equal"**
    - *linkedProperty* - [optional] linked property used for status checking- Useful when monitor should only be possible when for example the device is on
    - *linkedPropertyValue* - [optional] the value of the linked property
- `eventTriggers` [optional]
**Experimental.** Creates HomeKit buttons (stateless programmable switches) that fire when the device pushes an event or a property value. Use them as triggers in Home automations, for example "when the fan's power button is pressed". Requires `localSubscribe` and a device that supports LAN push updates; without `localSubscribe` no buttons are created. **Default: "" (not specified)**
  - Set to *true* to create a button for every event the device declares
  - Set an array of objects to pick events or use property values. An object can have the following properties:
    - *event* - [optional] the event name or id (siid.eiid). The button fires each time the device pushes this event
    - *property* - [optional] the property name or id (siid.piid). Use together with *value*
    - *value* - [optional] the button fires each time the device pushes the property with this value, also when the value did not change (for example the same physical button pressed twice)
    - *name* - [optional] the name of the button
  - Each object needs either an *event*, or a *property* and a *value*
  - Example for `zhimi.fan.za5`:
    ```json
    "eventTriggers": [
      { "event": "custom-service:childlock-trigger", "name": "Child lock pressed" },
      { "property": "custom-service:button-press", "value": "1", "name": "Power button" },
      { "property": "custom-service:button-press", "value": "2", "name": "Swing button" }
    ]
    ```
  - Tip: Xiaomi's descriptions of what triggers an event are often only in the Chinese spec texts. `miot subscribe` shows which events and values a device actually pushes

#### Some device types also have some specific configuration fields. Please have a look at the device type page to check whether there are any available under the [docs](https://github.com/merdok/homebridge-miot/tree/main/docs).

#### Property and Action names (or ids)
There are 4 ways to get the property an action names (or ids) used in ***actionButtons***, ***propertyControl*** and ***propertyMonitor***:
- Use the [Miot Spec Fetcher](https://merdok.github.io/miotspec/)
- Use the plugin's settings in homebridge-config-ui-x (Homebridge Ui), where you will find a **"Fetch Device Metadata"** button
- Check the homebridge log. Available device property and action names will be printed there during initialization
- You can also use the official miot spec in order to determine the names or ids [Miot Spec - Released](https://miot-spec.org/miot-spec-v2/instances?status=released)

#### Property control config

For readable and writable `uint32` bit fields, set `bitMask` to a mask containing one bit to create a switch. The switch reads the property before writing and preserves other bits. Do not specify `value` for a bitmask control. For example:

```json
"propertyControl": [
  { "property": "2.3", "name": "Feature switch", "bitMask": "1" }
]
```

Use a decimal or hexadecimal string for `bitMask` (for example, `"1"` or `"0x1"`) so that the Homebridge configuration UI can validate it. Changes from other controllers made between the read and write may still be overwritten.

Some properties have a configuration which enables to change certain aspects of the resulting service.

###### Value range properties:
- *type* - the type of the accessory which is created **Default: "lightbulb"**
  - lightbulb
  - fan

## BLE and ZigBee devices

It is also possible to connect BLE and ZigBee devices to the plugin via a gateway or hub.
To do that, first the device needs to be connected to the gateway or hub, afterwards you have to manually specify the **token** and **ip** of the gateway/hub, but the **model** and **deviceId** needs to be that of the BLE or ZigBee device.
All the required information can be retrieved from the MiCloud either via the Ui or the CLI commands.

Example:
```js
{
  "platforms": [
    {
      "name": "miot",
      "platform": "miot",
      "devices": [
        {
          "name": "Zigbee Outlet",
          "ip": "<GATEWAY_IP>",
          "token": "<GATEWAY_TOKEN>",
          "model": "<DEVICE_MODEL>",
          "deviceId": "<DEVICE_DID>"
        }
      ]
    }
  ]
}
```


## CLI
The plugin also offers a command line interface to control your devices directly from the command line.  
Just type `miot` in the console to get a list of available options. Currently available are:
- `miot send` -> Send a RAW command over your local network to the device
- `miot get-prop` -> Get the specified property value from the device. Accepts property id in the format siid.piid
- `miot set-prop` -> Set the value for the specified property. Accepts property id in the format siid.piid
- `miot action` -> Execute an action on the device. Accepts action id in the format siid.aiid
- `miot test` -> Test the connection to a device, and check whether it can be controlled over LAN (local MIoT) and supports LAN push updates
- `miot device` -> Check a device completely: the connection, local MIoT, how the plugin sets it up in Homebridge (the device class and the values it reads) and LAN push updates. With `--cloud` the device is set up through the MiCloud instead, with the session of `miot cloud login`. Add its output when you report a problem with a device
- `miot subscribe` -> Experimental: check whether a device supports LAN push updates and print the property changes and events it pushes
- `miot tokens` -> Store and show tokens for specific devices
- `miot cloud` -> Connect to the MiCloud, execute commands, list devices and get specific device info
- `miot fetch-metadata` -> Fetch device metadata for the specified model

Examples:
```sh
miot send <IP> -t <TOKEN> get_properties '[{"siid":2,"piid":2}]'

miot send <IP> -t <TOKEN> set_properties '[{"siid":2,"piid":2,"value":1}]'

miot send <IP> -t <TOKEN> action '{"aiid":13,"in":[],"siid":10}'

miot cloud list-devices

miot cloud login --qr

miot cloud session

miot cloud session --storage homebridge --homebridge-storage /var/lib/homebridge

miot cloud copy-session --from cli --to homebridge --homebridge-storage /var/lib/homebridge

miot cloud get-props '[{"siid":2,"piid":2,"did":"<DID>"}]'

miot cloud set-props '[{"siid":2,"piid":2,"value":1,"did":"<DID>"}]'
```

## Mapping Device Functions to HomeKit

The `homebridge-miot` plugin uses various HomeKit elements to enable the control of MIoT devices. Since HomeKit does not natively support all device types, certain functionalities are mapped as follows:

- **Time Control:** For devices like air fryers, the cooking time is represented as a dimmable light switch. The "brightness" level corresponds to the duration in minutes. For example, setting the light to 50% brightness would represent 50 minutes of cooking time.

This mapping allows users to control specific features of their devices through the HomeKit interface, even if the device type is not natively supported.

## Troubleshooting

##### Debug
If you have any issues with the plugin or device services then you can run homebridge in debug mode, which will provide some additional information. This might be useful for debugging issues.

Homebridge debug mode:
```sh
homebridge -D
```

Deep debug log, add the following to your config.json:
```json
"deepDebugLog": true
```
This will enable additional extra log which might be helpful to debug all kind of issues.

##### Connection test
You can test the connection to a device with the following cli command:
```sh
miot test <ip> -t <token>
```

If the connection test will succeed then your ip and token are correct!

To see what the plugin does with a device, without starting Homebridge:
```sh
miot device <ip> -t <token>
```
It sets the device up the same way the plugin does and shows the model, the device class the plugin uses (a class for this model, a class for the device type, or a generic device), and the values of the properties it reads. Add `-m <model>` to use a configured model instead of asking the device, and `-d` to see the log of the plugin. It only uses the local network. Please add this output when you report a problem with a device.

The same test is available in the Homebridge UI: open the plugin settings, click **Test device**, pick a configured device (or enter the ip and token) and click **Run test**.

The command then runs two more checks:
- **Local MIoT:** it reads a few properties over LAN. If that fails, the device can probably only be controlled through the MiCloud: add your MiCloud credentials and set `forceMiCloud`. It also tells you when homebridge-miot already marks the model as MiCloud only (then the MiCloud is used automatically), or when a model marked as MiCloud only works locally after all; please report that in an issue.
- **LAN push updates:** it checks whether the device accepts a LAN subscription (and removes it again right away), so you know whether `localSubscribe` will work. Use `--no-spec` to skip fetching the device spec; the local MIoT check then only reads property 2.1.

##### Device does not connect
When the plugin cannot connect to a device it logs `Cannot connect to the device: ...` with a hint, repeats a reminder every 10 minutes while it keeps failing, and logs `Connection restored ...` once it connects. Meanwhile HomeKit shows the device as **No Response**.

- `handshake timeout` means the device did not answer at all on UDP port 54321. The token is not checked yet at this point, so check the ip and the network first.
- A timeout after a successful handshake usually means the token is wrong. The token changes when the device is re-paired in Mi Home or reset.

Devices on another subnet or VLAN: many Xiaomi devices do not answer miIO requests that come from a different subnet, even when the router forwards them and ping works. If Homebridge and the device are on different networks (for example a separate IoT network), you can:
- put the device on the same network as Homebridge;
- add a NAT (masquerade) rule on the router for traffic from Homebridge to the device, so the request reaches the device from an address on its own network, and allow UDP port 54321 in the firewall;
- connect through the MiCloud instead with `forceMiCloud` (requires internet and the MiCloud credentials).

`localDiscovery` only searches the network Homebridge is on, so it cannot find a device on another subnet.

##### LAN push updates
With `localSubscribe` the plugin subscribes to the device over the local network. Supported devices then push every property change (made on the device, in Mi Home or by the plugin) and their MIoT events, and HomeKit updates instantly. The subscription is renewed automatically when the device reboots. Polling keeps running, so nothing is lost if a push goes missing.

To check whether a device supports it before enabling the option, run `miot test <ip> -t <token>` or the **Test device** check in the plugin settings in the Homebridge UI (see [Connection test](#connection-test)). To see what the device actually pushes:
```
miot subscribe <ip> -t <token>
```
It reports whether the device advertises LAN subscriptions, subscribes, and prints the pushes for a few minutes. Change something on the device while it runs.

Pushed events and property values can also fire HomeKit buttons for automations, see `eventTriggers`.

Known results: `zhimi.fan.za5` works; `xiaomi.airp.cpa4` does not support it. Xiaomi notes that some devices made before 2020 don't support LAN subscriptions, and that other local controllers on the network (for example a Xiaomi smart speaker with a screen) may interfere.

## Special thanks
[HAP-NodeJS](https://github.com/KhaosT/HAP-NodeJS) & [homebridge](https://github.com/nfarina/homebridge) - for making this possible.
