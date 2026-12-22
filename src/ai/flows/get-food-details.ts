'use server';

/**
 * @fileOverview Live web scraper for Indian food details (no API key required).
 */

import { scrapeUnifiedSearch } from '@/services/scraper';

export interface GetFoodDetailsInput {
  query: string;
}

export interface GetFoodDetailsOutput {
  name: string;
  description: string;
  origin: string;
}

export async function getFoodDetails(input: GetFoodDetailsInput): Promise<GetFoodDetailsOutput> {
  const [item] = await scrapeUnifiedSearch({ query: input.query, category: 'Food' });
  if (!item) {
    throw new Error(`No live food details found for "${input.query}".`);
  }
  return {
    name: item.name,
    description: item.description,
    origin: item.state || 'India',
  };
}
