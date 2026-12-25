# homebridge-moehlenhoff-alpha2

[![verified-by-homebridge](https://img.shields.io/badge/homebridge-verified-blueviolet?color=%23491F59&style=for-the-badge&logoColor=%23FFFFFF&logo=homebridge)](https://github.com/homebridge/homebridge/wiki/Verified-Plugins)

A [Homebridge](https://homebridge.io/) dynamic platform plugin for **Möhlenhoff Alpha 2** (EZR and OEM variants such as Tetragonia, Rehau, Kermi, TECE, KAN-therm, Roth) underfloor heating controllers.

> **Note:** This plugin is a port of the [Home Assistant `moehlenhoff_alpha2` integration](https://www.home-assistant.io/integrations/moehlenhoff_alpha2/) (and its underlying [`python-moehlenhoff-alpha2`](https://github.com/j-a-n/python-moehlenhoff-alpha2) library) to Homebridge, and was built completely with AI.

Communicates 100% locally over each base station's built-in HTTP XML interface (`/data/static.xml` and `/data/changes.xml`) with per-controller request serialization so the controller's embedded web server is never overloaded.

## Features

- **Multiple base stations** in a single Homebridge platform (e.g. downstairs & upstairs controllers)
- **HomeKit Thermostat accessory per active room (`HEATAREA`):**
  - Current temperature (`T_ACTUAL`)
  - Target temperature (`T_TARGET`, automatically synced with `T_HEAT_DAY` / `T_HEAT_NIGHT` / `T_COOL_DAY` / `T_COOL_NIGHT` when in Day or Night mode)
  - Live heating/cooling state derived from active actuator channels (`HEATCTRL`)
  - Optional cooling mode switching (`COOLING`) for systems configured with changeover/cooling
  - Temperature display units (`°C` / `°F`) synced from the base station
- **Wireless room thermostat battery status** (`Battery` service from paired `IODEVICE` records)
- **Automatic filtering of inactive / placeholder zones** (e.g. unconfigured `RBG1` areas) plus manual `ignoreHeatAreas` overrides
- **Homebridge Config UI X** schema included (`config.schema.json`)
- **Homebridge v1.8+ and v2.x compatible**

## Installation

Search for **`homebridge-moehlenhoff-alpha2`** (or **`Möhlenhoff Alpha 2`**) in the **Plugins** tab of the [Homebridge UI](https://github.com/homebridge/homebridge-config-ui-x) and click **Install**.

Or install via npm from the command line:

```bash
npm install -g homebridge-moehlenhoff-alpha2
```

## Configuration

Configure via the Homebridge UI, or add the `MoehlenhoffAlpha2` platform to your `config.json`:

```json
{
  "platform": "MoehlenhoffAlpha2",
  "name": "Möhlenhoff Alpha 2",
  "bases": [
    {
      "host": "10.0.1.8"
    },
    {
      "host": "10.0.1.7"
    }
  ],
  "pollInterval": 60,
  "requestTimeout": 10,
  "ignoreInactiveAreas": true,
  "enableCooling": false,
  "exposeBattery": true
}
```

### Configuration Options

| Option | Type | Default | Description |
|---|---|---|---|
| `bases` | `array` | *(required)* | List of base stations (`host`, optional `namePrefix`, optional `ignoreHeatAreas`). |
| `pollInterval` | `integer` | `60` | Polling interval in seconds (minimum `10`). |
| `requestTimeout` | `integer` | `10` | HTTP request timeout in seconds. |
| `ignoreInactiveAreas` | `boolean` | `true` | Skip unconfigured heat areas (`T_TARGET_MAX <= 0`, `T_ACTUAL === 0`, no active `HEATCTRL`). |
| `enableCooling` | `boolean` | `false` | Expose `Cool` target mode in HomeKit (only for cooling-capable controllers). |
| `exposeBattery` | `boolean` | `true` | Attach a HomeKit `Battery` service when an active wireless `IODEVICE` is paired to the room. |

## Development

```bash
npm install
npm run build
npm test
```

## License

MIT
