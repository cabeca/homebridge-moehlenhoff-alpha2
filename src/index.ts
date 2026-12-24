import type { API } from 'homebridge';
import { MoehlenhoffAlpha2Platform } from './platform';
import { PLATFORM_NAME } from './settings';

export = (api: API): void => {
  api.registerPlatform(PLATFORM_NAME, MoehlenhoffAlpha2Platform);
};
