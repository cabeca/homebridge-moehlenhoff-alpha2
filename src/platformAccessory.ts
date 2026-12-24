import type { CharacteristicValue, PlatformAccessory, Service } from 'homebridge';
import type { Alpha2Client } from './alpha2/client';
import type {
  Alpha2AccessoryContext,
  Alpha2DeviceState,
  Alpha2HeatArea,
  Alpha2IoDevice,
} from './alpha2/types';
import type { MoehlenhoffAlpha2Platform } from './platform';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export class Alpha2ThermostatAccessory {
  private readonly thermostatService: Service;
  private batteryService?: Service;

  private minTemp = 5.0;
  private maxTemp = 30.0;

  constructor(
    private readonly platform: MoehlenhoffAlpha2Platform,
    private readonly accessory: PlatformAccessory<Alpha2AccessoryContext>,
    private readonly client: Alpha2Client,
    initialDevice: Alpha2DeviceState,
    initialArea: Alpha2HeatArea,
    initialIoDevice: Alpha2IoDevice | undefined,
  ) {
    const { Service: HapService, Characteristic } = this.platform;

    // Accessory Information
    const infoService = this.accessory.getService(HapService.AccessoryInformation);
    if (infoService) {
      infoService
        .setCharacteristic(Characteristic.Manufacturer, 'Möhlenhoff')
        .setCharacteristic(Characteristic.Model, initialDevice.type || 'EZRCTRL1')
        .setCharacteristic(
          Characteristic.SerialNumber,
          `${initialDevice.mac || initialDevice.id}-${initialArea.nr}`,
        )
        .setCharacteristic(Characteristic.FirmwareRevision, initialDevice.versSwStm || 'unknown');

      if (initialDevice.versHw) {
        infoService.setCharacteristic(Characteristic.HardwareRevision, initialDevice.versHw);
      }
    }

    // Thermostat Service
    this.thermostatService =
      this.accessory.getService(HapService.Thermostat) ||
      this.accessory.addService(HapService.Thermostat, accessory.displayName);

    this.thermostatService.setCharacteristic(Characteristic.Name, accessory.displayName);

    const validTargetStates = this.platform.enableCooling
      ? [
          Characteristic.TargetHeatingCoolingState.HEAT,
          Characteristic.TargetHeatingCoolingState.COOL,
        ]
      : [Characteristic.TargetHeatingCoolingState.HEAT];

    this.thermostatService
      .getCharacteristic(Characteristic.TargetHeatingCoolingState)
      .updateValue(this.computeTargetHeatingCoolingState(initialDevice))
      .setProps({ validValues: validTargetStates })
      .onGet(this.getTargetHeatingCoolingState.bind(this))
      .onSet(this.setTargetHeatingCoolingState.bind(this));

    this.thermostatService
      .getCharacteristic(Characteristic.CurrentHeatingCoolingState)
      .onGet(this.getCurrentHeatingCoolingState.bind(this));

    this.thermostatService
      .getCharacteristic(Characteristic.CurrentTemperature)
      .setProps({ minValue: -50, maxValue: 100, minStep: 0.1 })
      .onGet(this.getCurrentTemperature.bind(this));

    this.applyTempBounds(initialArea);
    this.thermostatService
      .getCharacteristic(Characteristic.TargetTemperature)
      .onGet(this.getTargetTemperature.bind(this))
      .onSet(this.setTargetTemperature.bind(this));

    this.thermostatService
      .getCharacteristic(Characteristic.TemperatureDisplayUnits)
      .onGet(this.getTemperatureDisplayUnits.bind(this))
      .onSet(this.setTemperatureDisplayUnits.bind(this));

    // Optional Battery Service (when a wireless room unit IODEVICE is paired)
    this.syncBatteryService(initialIoDevice);

    // Push initial values
    this.updateFromState(initialDevice, initialArea, initialIoDevice);
  }

  private applyTempBounds(area: Alpha2HeatArea): void {
    const min = area.tTargetMin > 0 ? clamp(area.tTargetMin, 5.0, 35.0) : 5.0;
    const max = area.tTargetMax > min ? clamp(area.tTargetMax, min + 1, 38.0) : 30.0;

    if (min !== this.minTemp || max !== this.maxTemp) {
      this.minTemp = min;
      this.maxTemp = max;
    }

    this.thermostatService
      .getCharacteristic(this.platform.Characteristic.TargetTemperature)
      .setProps({
        minValue: this.minTemp,
        maxValue: this.maxTemp,
        minStep: 0.1,
      });
  }

  private syncBatteryService(ioDevice: Alpha2IoDevice | undefined): void {
    const { Service: HapService, Characteristic } = this.platform;
    const existing = this.accessory.getService(HapService.Battery);

    if (this.platform.exposeBattery && ioDevice) {
      this.batteryService =
        existing || this.accessory.addService(HapService.Battery, `${this.accessory.displayName} Battery`);
      this.batteryService.setCharacteristic(
        Characteristic.ChargingState,
        Characteristic.ChargingState.NOT_CHARGEABLE,
      );
      this.batteryService
        .getCharacteristic(Characteristic.StatusLowBattery)
        .onGet(this.getStatusLowBattery.bind(this));
      this.batteryService
        .getCharacteristic(Characteristic.BatteryLevel)
        .onGet(this.getBatteryLevel.bind(this));
    } else if (existing) {
      this.accessory.removeService(existing);
      this.batteryService = undefined;
    }
  }

  private getCurrentDeviceAndArea(): { device: Alpha2DeviceState; area: Alpha2HeatArea } {
    const device = this.client.getState();
    if (!device) {
      throw new this.platform.api.hap.HapStatusError(
        this.platform.api.hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE,
      );
    }
    const area = device.heatAreas.get(this.accessory.context.heatAreaNr);
    if (!area) {
      throw new this.platform.api.hap.HapStatusError(
        this.platform.api.hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE,
      );
    }
    return { device, area };
  }

  private computeCurrentHeatingCoolingState(device: Alpha2DeviceState, area: Alpha2HeatArea): number {
    const { CurrentHeatingCoolingState } = this.platform.Characteristic;
    if (!area.heatCtrlState) {
      return CurrentHeatingCoolingState.OFF;
    }
    if (device.cooling) {
      return CurrentHeatingCoolingState.COOL;
    }
    return CurrentHeatingCoolingState.HEAT;
  }

  private computeTargetHeatingCoolingState(device: Alpha2DeviceState): number {
    const { TargetHeatingCoolingState } = this.platform.Characteristic;
    if (this.platform.enableCooling && device.cooling) {
      return TargetHeatingCoolingState.COOL;
    }
    return TargetHeatingCoolingState.HEAT;
  }

  private getCurrentHeatingCoolingState(): CharacteristicValue {
    const { device, area } = this.getCurrentDeviceAndArea();
    return this.computeCurrentHeatingCoolingState(device, area);
  }

  private getTargetHeatingCoolingState(): CharacteristicValue {
    const { device } = this.getCurrentDeviceAndArea();
    return this.computeTargetHeatingCoolingState(device);
  }

  private async setTargetHeatingCoolingState(value: CharacteristicValue): Promise<void> {
    if (!this.platform.enableCooling) {
      return;
    }
    const wantCool = value === this.platform.Characteristic.TargetHeatingCoolingState.COOL;
    try {
      await this.client.setCooling(wantCool);
      this.platform.notifyBaseUpdated(this.client);
    } catch (err) {
      this.platform.log.error(
        `Failed to set cooling=${wantCool} on ${this.client.host}: ${(err as Error).message}`,
      );
      throw new this.platform.api.hap.HapStatusError(
        this.platform.api.hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE,
      );
    }
  }

  private getCurrentTemperature(): CharacteristicValue {
    const { area } = this.getCurrentDeviceAndArea();
    return clamp(area.tActual, -50, 100);
  }

  private getTargetTemperature(): CharacteristicValue {
    const { area } = this.getCurrentDeviceAndArea();
    return clamp(area.tTarget, this.minTemp, this.maxTemp);
  }

  private async setTargetTemperature(value: CharacteristicValue): Promise<void> {
    const numeric = Number(value);
    if (Number.isNaN(numeric)) {
      return;
    }
    const clamped = clamp(Math.round(numeric * 10) / 10, this.minTemp, this.maxTemp);
    const { heatAreaNr } = this.accessory.context;

    this.platform.log.info(
      `[${this.accessory.displayName}] Setting target temperature to ${clamped.toFixed(1)} °C`,
    );

    try {
      await this.client.setTargetTemperature(heatAreaNr, clamped);
      this.thermostatService.updateCharacteristic(
        this.platform.Characteristic.TargetTemperature,
        clamped,
      );
    } catch (err) {
      this.platform.log.error(
        `[${this.accessory.displayName}] Failed to set target temperature: ${(err as Error).message}`,
      );
      throw new this.platform.api.hap.HapStatusError(
        this.platform.api.hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE,
      );
    }
  }

  private getTemperatureDisplayUnits(): CharacteristicValue {
    const { device } = this.getCurrentDeviceAndArea();
    const { TemperatureDisplayUnits } = this.platform.Characteristic;
    return device.temperatureUnit === 1
      ? TemperatureDisplayUnits.FAHRENHEIT
      : TemperatureDisplayUnits.CELSIUS;
  }

  private setTemperatureDisplayUnits(_value: CharacteristicValue): void {
    // Temperature unit is managed on the Alpha 2 base station; ignore writes gracefully.
  }

  private getStatusLowBattery(): CharacteristicValue {
    const ioDevice = this.client.getPrimaryIoDevice(this.accessory.context.heatAreaNr);
    const { StatusLowBattery } = this.platform.Characteristic;
    if (!ioDevice) {
      return StatusLowBattery.BATTERY_LEVEL_NORMAL;
    }
    return ioDevice.battery < 2
      ? StatusLowBattery.BATTERY_LEVEL_LOW
      : StatusLowBattery.BATTERY_LEVEL_NORMAL;
  }

  private getBatteryLevel(): CharacteristicValue {
    const ioDevice = this.client.getPrimaryIoDevice(this.accessory.context.heatAreaNr);
    if (!ioDevice) {
      return 100;
    }
    if (ioDevice.battery >= 2) {
      return 100;
    }
    if (ioDevice.battery === 1) {
      return 20;
    }
    return 0;
  }

  public updateDisplayName(displayName: string): boolean {
    if (this.accessory.displayName === displayName) {
      return false;
    }
    this.accessory.displayName = displayName;
    this.thermostatService.updateCharacteristic(
      this.platform.Characteristic.Name,
      displayName,
    );
    if (this.batteryService) {
      this.batteryService.updateCharacteristic(
        this.platform.Characteristic.Name,
        `${displayName} Battery`,
      );
    }
    return true;
  }

  public updateFromState(
    device: Alpha2DeviceState,
    area: Alpha2HeatArea,
    ioDevice: Alpha2IoDevice | undefined,
  ): void {
    const { Characteristic } = this.platform;

    this.applyTempBounds(area);

    this.thermostatService.updateCharacteristic(
      Characteristic.CurrentHeatingCoolingState,
      this.computeCurrentHeatingCoolingState(device, area),
    );
    this.thermostatService.updateCharacteristic(
      Characteristic.TargetHeatingCoolingState,
      this.computeTargetHeatingCoolingState(device),
    );
    this.thermostatService.updateCharacteristic(
      Characteristic.CurrentTemperature,
      clamp(area.tActual, -50, 100),
    );
    this.thermostatService.updateCharacteristic(
      Characteristic.TargetTemperature,
      clamp(area.tTarget, this.minTemp, this.maxTemp),
    );
    this.thermostatService.updateCharacteristic(
      Characteristic.TemperatureDisplayUnits,
      device.temperatureUnit === 1
        ? Characteristic.TemperatureDisplayUnits.FAHRENHEIT
        : Characteristic.TemperatureDisplayUnits.CELSIUS,
    );

    if (this.platform.exposeBattery && ioDevice) {
      if (!this.batteryService) {
        this.syncBatteryService(ioDevice);
      }
      if (this.batteryService) {
        this.batteryService.updateCharacteristic(
          Characteristic.StatusLowBattery,
          ioDevice.battery < 2
            ? Characteristic.StatusLowBattery.BATTERY_LEVEL_LOW
            : Characteristic.StatusLowBattery.BATTERY_LEVEL_NORMAL,
        );
        this.batteryService.updateCharacteristic(
          Characteristic.BatteryLevel,
          ioDevice.battery >= 2 ? 100 : ioDevice.battery === 1 ? 20 : 0,
        );
      }
    }
  }
}
