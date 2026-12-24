import { XMLParser } from 'fast-xml-parser';
import type {
  Alpha2DeviceState,
  Alpha2HeatArea,
  Alpha2HeatCtrl,
  Alpha2IoDevice,
  HeatAreaMode,
} from './types';

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
});

function toArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

function toInt(value: unknown, fallback = 0): number {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  const n = Number.parseInt(String(value), 10);
  return Number.isNaN(n) ? fallback : n;
}

function toFloat(value: unknown, fallback = 0): number {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  const n = Number.parseFloat(String(value));
  return Number.isNaN(n) ? fallback : n;
}

function toBool(value: unknown): boolean {
  return toInt(value, 0) === 1;
}

function toStr(value: unknown, fallback = ''): string {
  if (value === undefined || value === null) {
    return fallback;
  }
  return String(value).trim();
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildChangesXml(deviceId: string, commandXml: string): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<Devices><Device><ID>${escapeXml(deviceId)}</ID>${commandXml}</Device></Devices>`
  );
}

export function parseStaticXml(xml: string): Alpha2DeviceState {
  const parsed = xmlParser.parse(xml) as Record<string, unknown>;
  const devicesNode = parsed?.Devices as Record<string, unknown> | undefined;
  const rawDevice = toArray(
    devicesNode?.Device as Record<string, unknown> | Record<string, unknown>[] | undefined,
  )[0];

  if (!rawDevice || typeof rawDevice !== 'object') {
    throw new Error('Invalid Alpha 2 static.xml: missing <Devices><Device> element');
  }

  const deviceId = toStr(rawDevice.ID);
  if (!deviceId) {
    throw new Error('Invalid Alpha 2 static.xml: missing <ID> element');
  }

  const network = (rawDevice.NETWORK as Record<string, unknown> | undefined) ?? {};
  const relais = (rawDevice.RELAIS as Record<string, unknown> | undefined) ?? {};

  const heatControls: Alpha2HeatCtrl[] = toArray(
    rawDevice.HEATCTRL as Record<string, unknown> | Record<string, unknown>[] | undefined,
  ).map((raw) => {
    const nr = toInt(raw['@_nr']);
    const heatAreaNr = toInt(raw.HEATAREA_NR);
    const hasActorPercent =
      raw.ACTOR_PERCENT !== undefined && raw.ACTOR_PERCENT !== null && raw.ACTOR_PERCENT !== '';
    return {
      nr,
      id: `${deviceId}:${nr}`,
      inUse: toBool(raw.INUSE),
      heatAreaNr,
      heatAreaId: heatAreaNr > 0 ? `${deviceId}:${heatAreaNr}` : null,
      actor: toInt(raw.ACTOR),
      actorPercent: hasActorPercent ? toInt(raw.ACTOR_PERCENT) : null,
      heatCtrlState: toInt(raw.HEATCTRL_STATE),
    };
  });

  const ioDevices: Alpha2IoDevice[] = toArray(
    rawDevice.IODEVICE as Record<string, unknown> | Record<string, unknown>[] | undefined,
  ).map((raw) => {
    const nr = toInt(raw['@_nr']);
    const heatAreaNr = toInt(raw.HEATAREA_NR);
    return {
      nr,
      id: `${deviceId}:${nr}`,
      ioDeviceType: toInt(raw.IODEVICE_TYPE),
      ioDeviceId: toInt(raw.IODEVICE_ID),
      versHw: toStr(raw.IODEVICE_VERS_HW),
      versSw: toStr(raw.IODEVICE_VERS_SW),
      heatAreaNr,
      heatAreaId: heatAreaNr > 0 ? `${deviceId}:${heatAreaNr}` : null,
      signalStrength: toInt(raw.SIGNALSTRENGTH),
      battery: toInt(raw.BATTERY, 2),
      state: toInt(raw.IODEVICE_STATE),
      comError: toInt(raw.IODEVICE_COMERROR),
      isOn: toBool(raw.ISON),
    };
  });

  const heatAreas = new Map<number, Alpha2HeatArea>();
  for (const raw of toArray(
    rawDevice.HEATAREA as Record<string, unknown> | Record<string, unknown>[] | undefined,
  )) {
    const nr = toInt(raw['@_nr']);
    if (nr <= 0) {
      continue;
    }

    const matchingCtrls = heatControls.filter((hc) => hc.inUse && hc.heatAreaNr === nr);
    const hasActiveHeatCtrl = matchingCtrls.length > 0;
    const heatCtrlState = matchingCtrls.some((hc) => hc.heatCtrlState > 0);
    const percentValues = matchingCtrls
      .map((hc) => hc.actorPercent)
      .filter((v): v is number => v !== null);
    const valveOpeningPercent =
      percentValues.length > 0 ? Math.max(...percentValues) : null;

    const tActual = toFloat(raw.T_ACTUAL);
    const tTarget = toFloat(raw.T_TARGET);
    const tTargetMin = toFloat(raw.T_TARGET_MIN, 5.0);
    const tTargetMax = toFloat(raw.T_TARGET_MAX, 30.0);
    const tTargetAdjustable = toBool(raw.T_TARGET_ADJUSTABLE);
    const rawMode = toInt(raw.HEATAREA_MODE, 0);
    const mode: HeatAreaMode = rawMode === 1 || rawMode === 2 ? rawMode : 0;

    // An area is considered active if it is adjustable, has a positive max target,
    // reports a non-zero temperature, or is linked to an in-use actuator channel.
    const isActive =
      tTargetAdjustable || tTargetMax > 0 || tActual > 0 || hasActiveHeatCtrl;

    heatAreas.set(nr, {
      nr,
      id: `${deviceId}:${nr}`,
      name: toStr(raw.HEATAREA_NAME, `Room ${nr}`),
      mode,
      state: toInt(raw.HEATAREA_STATE),
      tActual,
      tTarget,
      tTargetMin,
      tTargetMax,
      tTargetAdjustable,
      tHeatDay: toFloat(raw.T_HEAT_DAY, tTarget),
      tHeatNight: toFloat(raw.T_HEAT_NIGHT, tTarget),
      tCoolDay: toFloat(raw.T_COOL_DAY, tTarget),
      tCoolNight: toFloat(raw.T_COOL_NIGHT, tTarget),
      heatCtrlState,
      hasActiveHeatCtrl,
      valveOpeningPercent,
      isActive,
    });
  }

  return {
    id: deviceId,
    name: toStr(rawDevice.NAME, deviceId),
    type: toStr(rawDevice.TYPE, 'EZRCTRL1'),
    mac: toStr(network.MAC),
    versHw: toStr(rawDevice.VERS_HW),
    versSwStm: toStr(rawDevice.VERS_SW_STM),
    versSwEth: toStr(rawDevice.VERS_SW_ETH),
    temperatureUnit: toInt(rawDevice.TEMPERATUREUNIT, 0) === 1 ? 1 : 0,
    cooling: toBool(rawDevice.COOLING),
    coolingCapable: toInt(relais.FUNCTION, 0) === 1,
    heatAreas,
    heatControls,
    ioDevices,
  };
}

export interface Alpha2ClientOptions {
  host: string;
  timeoutMs?: number;
  retryDelayMs?: number;
  commandPollIntervalMs?: number;
  commandTimeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export class Alpha2Client {
  public readonly host: string;
  public readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly retryDelayMs: number;
  private readonly commandPollIntervalMs: number;
  private readonly commandTimeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  private state: Alpha2DeviceState | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor(options: Alpha2ClientOptions) {
    this.host = options.host.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    this.baseUrl = `http://${this.host}`;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.retryDelayMs = options.retryDelayMs ?? 400;
    this.commandPollIntervalMs = options.commandPollIntervalMs ?? 2_000;
    this.commandTimeoutMs = options.commandTimeoutMs ?? 10_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  public getState(): Alpha2DeviceState | null {
    return this.state;
  }

  /**
   * Serializes all HTTP requests to this Alpha 2 controller.
   * The embedded Ethernet module handles only one HTTP request reliably at a time.
   */
  private withLock<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private async delay(ms: number): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, ms));
  }

  private async fetchWithRetry(url: string, init: RequestInit): Promise<string> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const response = await this.fetchImpl(url, {
          ...init,
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status} ${response.statusText} from ${url}`);
        }
        return await response.text();
      } catch (err) {
        lastError = err;
        if (attempt < 2) {
          await this.delay(this.retryDelayMs);
        }
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  private async fetchStaticXmlUnlocked(): Promise<Alpha2DeviceState> {
    const text = await this.fetchWithRetry(`${this.baseUrl}/data/static.xml`, {
      method: 'GET',
    });
    return parseStaticXml(text);
  }

  private async sendCommandUnlocked(deviceId: string, commandXml: string): Promise<string> {
    const body = buildChangesXml(deviceId, commandXml);
    return this.fetchWithRetry(`${this.baseUrl}/data/changes.xml`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
      },
      body,
    });
  }

  public async updateData(): Promise<Alpha2DeviceState> {
    return this.withLock(async () => {
      const nextState = await this.fetchStaticXmlUnlocked();
      this.state = nextState;
      return nextState;
    });
  }

  public async setTargetTemperature(
    heatAreaNr: number,
    targetTemperature: number,
  ): Promise<void> {
    const rounded = Math.round(targetTemperature * 10) / 10;
    const formatted = rounded.toFixed(1);

    await this.withLock(async () => {
      const current = this.state ?? (await this.fetchStaticXmlUnlocked());
      this.state = current;
      const area = current.heatAreas.get(heatAreaNr);
      if (!area) {
        throw new Error(`Heat area ${heatAreaNr} not found on ${this.host}`);
      }

      const attrs: Record<string, string> = {
        T_TARGET: formatted,
      };

      // Match Home Assistant's moehlenhoff_alpha2 behavior:
      // when in Day (1) or Night (2) mode, also update the corresponding preset setpoint.
      if (area.mode === 1) {
        if (current.cooling) {
          attrs.T_COOL_DAY = formatted;
        } else {
          attrs.T_HEAT_DAY = formatted;
        }
      } else if (area.mode === 2) {
        if (current.cooling) {
          attrs.T_COOL_NIGHT = formatted;
        } else {
          attrs.T_HEAT_NIGHT = formatted;
        }
      }

      const inner = Object.entries(attrs)
        .map(([k, v]) => `<${k}>${v}</${k}>`)
        .join('');
      const command = `<HEATAREA nr="${heatAreaNr}">${inner}</HEATAREA>`;

      await this.sendCommandUnlocked(current.id, command);

      // Optimistically update local cache
      area.tTarget = rounded;
      if (area.mode === 1) {
        if (current.cooling) {
          area.tCoolDay = rounded;
        } else {
          area.tHeatDay = rounded;
        }
      } else if (area.mode === 2) {
        if (current.cooling) {
          area.tCoolNight = rounded;
        } else {
          area.tHeatNight = rounded;
        }
      }
    });
  }

  public async setHeatAreaMode(heatAreaNr: number, mode: HeatAreaMode): Promise<void> {
    await this.withLock(async () => {
      const current = this.state ?? (await this.fetchStaticXmlUnlocked());
      this.state = current;
      const area = current.heatAreas.get(heatAreaNr);
      if (!area) {
        throw new Error(`Heat area ${heatAreaNr} not found on ${this.host}`);
      }

      const command = `<HEATAREA nr="${heatAreaNr}"><HEATAREA_MODE>${mode}</HEATAREA_MODE></HEATAREA>`;
      await this.sendCommandUnlocked(current.id, command);

      area.mode = mode;
      if (mode === 1) {
        area.tTarget = current.cooling ? area.tCoolDay : area.tHeatDay;
      } else if (mode === 2) {
        area.tTarget = current.cooling ? area.tCoolNight : area.tHeatNight;
      }
    });
  }

  public async setCooling(enabled: boolean): Promise<void> {
    const value = enabled ? 1 : 0;
    await this.withLock(async () => {
      const current = this.state ?? (await this.fetchStaticXmlUnlocked());
      this.state = current;
      await this.sendCommandUnlocked(current.id, `<COOLING>${value}</COOLING>`);

      const startedAt = Date.now();
      while (true) {
        await this.delay(this.commandPollIntervalMs);
        const refreshed = await this.fetchStaticXmlUnlocked();
        if (refreshed.cooling === enabled) {
          this.state = refreshed;
          return;
        }
        const elapsed = Date.now() - startedAt;
        if (elapsed >= this.commandTimeoutMs) {
          throw new Error(
            `Timed out after ${Math.round(elapsed / 1000)}s waiting for COOLING=${value} on ${this.host}`,
          );
        }
      }
    });
  }

  public getPrimaryIoDevice(heatAreaNr: number): Alpha2IoDevice | undefined {
    const current = this.state;
    if (!current) {
      return undefined;
    }
    return current.ioDevices.find((io) => io.isOn && io.heatAreaNr === heatAreaNr);
  }
}
