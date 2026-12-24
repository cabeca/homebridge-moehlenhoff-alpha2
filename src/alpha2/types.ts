import type { PlatformConfig } from 'homebridge';

export interface Alpha2BaseConfig {
  host: string;
  namePrefix?: string;
  ignoreHeatAreas?: number[];
}

export interface MoehlenhoffPlatformConfig extends PlatformConfig {
  bases?: Alpha2BaseConfig[];
  pollInterval?: number;
  requestTimeout?: number;
  ignoreInactiveAreas?: boolean;
  enableCooling?: boolean;
  exposeBattery?: boolean;
}

export type HeatAreaMode = 0 | 1 | 2; // 0 = Auto, 1 = Day, 2 = Night

export interface Alpha2HeatCtrl {
  nr: number;
  id: string;
  inUse: boolean;
  heatAreaNr: number;
  heatAreaId: string | null;
  actor: number;
  actorPercent: number | null;
  heatCtrlState: number;
}

export interface Alpha2IoDevice {
  nr: number;
  id: string;
  ioDeviceType: number;
  ioDeviceId: number;
  versHw: string;
  versSw: string;
  heatAreaNr: number;
  heatAreaId: string | null;
  signalStrength: number;
  battery: number; // 0 = empty, 1 = weak, 2 = good
  state: number;
  comError: number;
  isOn: boolean;
}

export interface Alpha2HeatArea {
  nr: number;
  id: string;
  name: string;
  mode: HeatAreaMode;
  state: number;
  tActual: number;
  tTarget: number;
  tTargetMin: number;
  tTargetMax: number;
  tTargetAdjustable: boolean;
  tHeatDay: number;
  tHeatNight: number;
  tCoolDay: number;
  tCoolNight: number;
  heatCtrlState: boolean;
  hasActiveHeatCtrl: boolean;
  valveOpeningPercent: number | null;
  isActive: boolean;
}

export interface Alpha2DeviceState {
  id: string;
  name: string;
  type: string;
  mac: string;
  versHw: string;
  versSwStm: string;
  versSwEth: string;
  temperatureUnit: 0 | 1; // 0 = Celsius, 1 = Fahrenheit
  cooling: boolean;
  coolingCapable: boolean;
  heatAreas: Map<number, Alpha2HeatArea>;
  heatControls: Alpha2HeatCtrl[];
  ioDevices: Alpha2IoDevice[];
}

export interface Alpha2AccessoryContext {
  baseHost: string;
  deviceId: string;
  heatAreaNr: number;
  uniqueId: string;
}
