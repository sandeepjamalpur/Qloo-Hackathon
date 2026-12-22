'use server';

/**
 * @fileOverview Live web scraper for Indian temple details (no API key required).
 */

import { scrapeUnifiedSearch } from '@/services/scraper';

export interface GetTempleDetailsInput {
  query: string;
}

export interface GetTempleDetailsOutput {
  name: string;
  description: string;
  state: string;
}

export async function getTempleDetails(
  input: GetTempleDetailsInput
): Promise<GetTempleDetailsOutput> {
  const [item] = await scrapeUnifiedSearch({ query: input.query, category: 'Temple' });
  if (!item) {
    throw new Error(`No live temple details found for "${input.query}".`);
  }
  return {
    name: item.name,
    description: item.description,
    state: item.state || 'India',
  };
}
