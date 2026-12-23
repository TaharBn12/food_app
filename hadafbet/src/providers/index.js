import { config } from '../config.js';
import { createEspn } from '../shared/espn.js';
import { createOddsApi } from './the-odds-api.js';

/**
 * A provider is { name, start(), stop() } and pushes normalised
 * matches through store.upsert(name, matches). Add new feeds here.
 */
export function createProvider(store) {
  switch (config.provider) {
    case 'espn':
      return createEspn({ store });
    case 'the-odds-api':
      return createOddsApi({ ...config.oddsApi, store });
    default:
      throw new Error(`Unknown PROVIDER: ${config.provider}`);
  }
}
