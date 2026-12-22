'use server';

/**
 * @fileOverview Live web recipe scraper using TheMealDB, Wikibooks Cookbook, and Wikipedia (no API key required).
 */

import type { GetRecipeInput } from '@/types/recipe';
import { scrapeRecipe } from '@/services/scraper';

export type GetRecipeOutput = string;

export async function getRecipeFlow(input: GetRecipeInput): Promise<GetRecipeOutput> {
  try {
    return await scrapeRecipe(input.dishName, input.state);
  } catch (error) {
    console.error('Error scraping recipe:', error);
    return `Sorry, I was unable to fetch a live recipe for ${input.dishName} at the moment.`;
  }
}
