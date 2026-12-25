import type {
  API,
  Characteristic,
  DynamicPlatformPlugin,
  Logging,
  PlatformAccessory,
  PlatformConfig,
  Service,
} from 'homebridge';
import { Alpha2Client } from './alpha2/client';
import type {
  Alpha2AccessoryContext,
  Alpha2BaseConfig,
  MoehlenhoffPlatformConfig,
} from './alpha2/types';
import { Alpha2ThermostatAccessory } from './platformAccessory';
import { PLATFORM_NAME, PLUGIN_NAME } from './settings';

interface BaseRuntime {
  config: Alpha2BaseConfig;
  client: Alpha2Client;
}

const STALE_REMOVAL_POLLS = 3;

export class MoehlenhoffAlpha2Platform implements DynamicPlatformPlugin {
  public readonly Service: typeof Service;
  public readonly Characteristic: typeof Characteristic;

  public readonly enableCooling: boolean;
  public readonly exposeBattery: boolean;
  private readonly ignoreInactiveAreas: boolean;
  private readonly pollIntervalMs: number;
  private readonly requestTimeoutMs: number;

  private readonly cachedAccessories = new Map<string, PlatformAccessory<Alpha2AccessoryContext>>();
  private readonly handlers = new Map<string, Alpha2ThermostatAccessory>();
  private readonly missingPollCounts = new Map<string, number>();
  private readonly bases: BaseRuntime[] = [];
  private pollTimer?: NodeJS.Timeout;

  constructor(
    public readonly log: Logging,
    public readonly config: PlatformConfig,
    public readonly api: API,
  ) {
    this.Service = api.hap.Service;
    this.Characteristic = api.hap.Characteristic;

    const typedConfig = config as MoehlenhoffPlatformConfig;
    this.enableCooling = typedConfig.enableCooling === true;
    this.exposeBattery = typedConfig.exposeBattery !== false;
    this.ignoreInactiveAreas = typedConfig.ignoreInactiveAreas !== false;
    this.pollIntervalMs = Math.max(10, typedConfig.pollInterval ?? 60) * 1000;
    this.requestTimeoutMs = Math.max(3, typedConfig.requestTimeout ?? 10) * 1000;

    const baseConfigs = Array.isArray(typedConfig.bases) ? typedConfig.bases : [];
    for (const baseConfig of baseConfigs) {
      if (!baseConfig?.host) {
        continue;
      }
      this.bases.push({
        config: baseConfig,
        client: new Alpha2Client({
          host: baseConfig.host,
          timeoutMs: this.requestTimeoutMs,
        }),
      });
    }

    if (this.bases.length === 0) {
      this.log.warn('No Möhlenhoff Alpha 2 base stations configured under "bases".');
      return;
    }

    this.api.on('didFinishLaunching', () => {
      void this.start();
    });

    this.api.on('shutdown', () => {
      if (this.pollTimer) {
        clearInterval(this.pollTimer);
        this.pollTimer = undefined;
      }
    });
  }

  public configureAccessory(accessory: PlatformAccessory): void {
    this.log.debug(`Restoring cached accessory: ${accessory.displayName} (${accessory.UUID})`);
    this.cachedAccessories.set(
      accessory.UUID,
      accessory as PlatformAccessory<Alpha2AccessoryContext>,
    );
  }

  private async start(): Promise<void> {
    await this.pollAllBases(true);
    this.pollTimer = setInterval(() => {
      void this.pollAllBases(false);
    }, this.pollIntervalMs);
  }

  private async pollAllBases(isInitialDiscovery: boolean): Promise<void> {
    const activeUuids = new Set<string>();
    let allSucceeded = true;

    await Promise.all(
      this.bases.map(async ({ config: baseConfig, client }) => {
        try {
          const device = await client.updateData();
          const ignoredSet = new Set(baseConfig.ignoreHeatAreas ?? []);

          for (const area of device.heatAreas.values()) {
            if (ignoredSet.has(area.nr)) {
              continue;
            }
            if (this.ignoreInactiveAreas && !area.isActive) {
              if (isInitialDiscovery) {
                this.log.debug(
                  `[${device.id}] Skipping inactive heat area #${area.nr} (${area.name})`,
                );
              }
              continue;
            }

            const uniqueId = `${device.id}:${area.nr}`;
            const uuid = this.api.hap.uuid.generate(uniqueId);
            activeUuids.add(uuid);

            const displayName = `${baseConfig.namePrefix ?? ''}${area.name}`.trim();
            const ioDevice = client.getPrimaryIoDevice(area.nr);

            const existingHandler = this.handlers.get(uuid);
            if (existingHandler) {
              if (existingHandler.updateDisplayName(displayName)) {
                const cachedAccessory = this.cachedAccessories.get(uuid);
                if (cachedAccessory) {
                  this.log.info(
                    `Renamed thermostat (${device.id} #${area.nr}) → ${displayName}`,
                  );
                  this.api.updatePlatformAccessories([cachedAccessory]);
                }
              }
              existingHandler.updateFromState(device, area, ioDevice);
              continue;
            }

            const cached = this.cachedAccessories.get(uuid);
            if (cached) {
              this.log.info(
                `Restoring thermostat: ${displayName} (${device.id} #${area.nr}, ${area.tActual.toFixed(1)} °C → ${area.tTarget.toFixed(1)} °C)`,
              );
              cached.displayName = displayName;
              cached.context = {
                baseHost: client.host,
                deviceId: device.id,
                heatAreaNr: area.nr,
                uniqueId,
              };
              const handler = new Alpha2ThermostatAccessory(
                this,
                cached,
                client,
                device,
                area,
                ioDevice,
              );
              this.handlers.set(uuid, handler);
              this.api.updatePlatformAccessories([cached]);
            } else {
              this.log.info(
                `Adding new thermostat: ${displayName} (${device.id} #${area.nr}, ${area.tActual.toFixed(1)} °C → ${area.tTarget.toFixed(1)} °C)`,
              );
              const accessory = new this.api.platformAccessory<Alpha2AccessoryContext>(
                displayName,
                uuid,
                this.api.hap.Categories.THERMOSTAT,
              );
              accessory.context = {
                baseHost: client.host,
                deviceId: device.id,
                heatAreaNr: area.nr,
                uniqueId,
              };
              const handler = new Alpha2ThermostatAccessory(
                this,
                accessory,
                client,
                device,
                area,
                ioDevice,
              );
              this.cachedAccessories.set(uuid, accessory);
              this.handlers.set(uuid, handler);
              this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
            }
          }
        } catch (err) {
          allSucceeded = false;
          this.log.error(
            `Failed to poll Alpha 2 base station at ${client.host}: ${(err as Error).message}`,
          );
        }
      }),
    );

    // Only prune stale cached accessories when every configured base responded cleanly
    // AND an accessory has been absent for several consecutive polls, so a temporary
    // Wi-Fi hiccup or partial XML response never wipes rooms/automations in Apple Home.
    if (allSucceeded) {
      const toRemove: PlatformAccessory<Alpha2AccessoryContext>[] = [];
      for (const [uuid, accessory] of this.cachedAccessories.entries()) {
        if (activeUuids.has(uuid)) {
          this.missingPollCounts.delete(uuid);
          continue;
        }
        const misses = (this.missingPollCounts.get(uuid) ?? 0) + 1;
        if (misses < STALE_REMOVAL_POLLS) {
          this.missingPollCounts.set(uuid, misses);
          this.log.debug(
            `Thermostat accessory ${accessory.displayName} missing from poll (${misses}/${STALE_REMOVAL_POLLS}); keeping cached`,
          );
          continue;
        }
        this.log.info(
          `Removing stale thermostat accessory after ${misses} consecutive missing polls: ${accessory.displayName}`,
        );
        toRemove.push(accessory);
        this.cachedAccessories.delete(uuid);
        this.handlers.delete(uuid);
        this.missingPollCounts.delete(uuid);
      }
      if (toRemove.length > 0) {
        this.api.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, toRemove);
      }
    }
  }

  public notifyBaseUpdated(client: Alpha2Client): void {
    const device = client.getState();
    if (!device) {
      return;
    }
    for (const area of device.heatAreas.values()) {
      const uuid = this.api.hap.uuid.generate(`${device.id}:${area.nr}`);
      const handler = this.handlers.get(uuid);
      if (handler) {
        handler.updateFromState(device, area, client.getPrimaryIoDevice(area.nr));
      }
    }
  }
}
