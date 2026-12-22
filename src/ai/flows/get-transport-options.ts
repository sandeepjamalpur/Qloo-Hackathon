'use server';

/**
 * @fileOverview Live destination connectivity scraper (no API key required).
 */

import type { GetTransportOptionsInput, TransportOptions } from '@/types/schemas';
import { scrapeTransportInfo } from '@/services/scraper';

export type { GetTransportOptionsInput, TransportOptions };

export async function getTransportOptions(
  input: GetTransportOptionsInput
): Promise<TransportOptions> {
  return await scrapeTransportInfo(input);
}
