'use server';

/**
 * @fileOverview Live web-scraped cultural item summary & grounded sentiment analysis (no API key required).
 */

import { scrapeAndSummarizeItem } from '@/services/scraper';

export interface SummarizeCulturalItemInput {
  name: string;
  description: string;
  reviews: string[];
}

export interface SummarizeCulturalItemOutput {
  summary: string;
  positiveThemes: string[];
  negativeThemes: string[];
  sentimentScore: number;
}

export async function summarizeCulturalItem(
  input: SummarizeCulturalItemInput
): Promise<SummarizeCulturalItemOutput> {
  return await scrapeAndSummarizeItem(input);
}
