'use server';

/**
 * @fileOverview Unified live web-scraping search across Food, Temples, Festivals, and Places.
 */

import type { CulturalItem } from '@/types';
import type { UnifiedSearchInput } from '@/types/schemas';
import { scrapeUnifiedSearch } from '@/services/scraper';

export type { UnifiedSearchInput };
export type UnifiedSearchOutput = CulturalItem[];

export async function unifiedSearch(input: UnifiedSearchInput): Promise<UnifiedSearchOutput> {
  try {
    return await scrapeUnifiedSearch(input);
  } catch (error) {
    console.error('Error during live web search:', error);
    return [];
  }
}
