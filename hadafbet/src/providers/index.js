import { config } from '../config.js';
import { createSimulator } from './simulator.js';
import { createOddsApi } from './the-odds-api.js';

/**
 * A provider is { name, simulated, start(), stop() } and pushes normalised
 * matches through store.upsert(name, matches). Add new feeds here.
 */
export function createProvider(store) {
  switch (config.provider) {
    case 'simulator':
      return createSimulator({ secondsPerMinute: config.simSecondsPerMinute, store });
    case 'the-odds-api':
      return createOddsApi({ ...config.oddsApi, store });
    default:
      throw new Error(`Unknown PROVIDER: ${config.provider}`);
  }
}
