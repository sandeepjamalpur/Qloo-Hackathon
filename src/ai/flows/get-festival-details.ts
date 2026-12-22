'use server';

/**
 * @fileOverview Live web scraper for Indian festival details (no API key required).
 */

import { scrapeUnifiedSearch } from '@/services/scraper';

export interface GetFestivalDetailsInput {
  query: string;
}

export interface GetFestivalDetailsOutput {
  name: string;
  description: string;
  type: 'Religious' | 'Seasonal' | 'Cultural' | 'National';
  region: string;
}

export async function getFestivalDetails(
  input: GetFestivalDetailsInput
): Promise<GetFestivalDetailsOutput> {
  const [item] = await scrapeUnifiedSearch({ query: input.query, category: 'Festival' });
  if (!item) {
    throw new Error(`No live festival details found for "${input.query}".`);
  }
  return {
    name: item.name,
    description: item.description,
    type: item.type || 'Cultural',
    region: item.state || 'Nationwide',
  };
}
