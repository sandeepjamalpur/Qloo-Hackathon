'use server';

/**
 * @fileOverview Live web image fetcher from Wikipedia & Wikimedia Commons (no API key required).
 */

import { scrapeBestImageUrl } from '@/services/scraper';

export type GenerateImageUrlInput = string;
export type GenerateImageUrlOutput = string;

export async function generateImageUrl(query: GenerateImageUrlInput): Promise<GenerateImageUrlOutput> {
  try {
    return await scrapeBestImageUrl(query);
  } catch (error) {
    console.error(`Error scraping image for "${query}":`, error);
    return 'https://placehold.co/800x600.png';
  }
}
