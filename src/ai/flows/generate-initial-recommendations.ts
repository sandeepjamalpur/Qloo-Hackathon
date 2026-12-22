'use server';

/**
 * @fileOverview Live web-scraped cultural recommendations (no API key required).
 */

import { scrapeCulturalRecommendations } from '@/services/scraper';

export interface GenerateInitialRecommendationsInput {
  prompt: string;
}

export interface RecommendationItem {
  id: string;
  name: string;
  category: string;
  description?: string;
  image: string;
  reason: string;
  state?: string;
  reviews?: string[];
}

export interface GenerateInitialRecommendationsOutput {
  recommendations: RecommendationItem[];
  error?: string;
}

export async function generateInitialRecommendations(
  input: GenerateInitialRecommendationsInput
): Promise<GenerateInitialRecommendationsOutput> {
  try {
    const items = await scrapeCulturalRecommendations(input.prompt);
    return {
      recommendations: items.map((item) => ({
        id: item.id,
        name: item.name,
        category: item.category,
        description: item.description,
        image: item.image,
        reason: item.reason || `Live web result matching "${input.prompt}".`,
        state: item.state,
        reviews: item.reviews,
      })),
    };
  } catch (error) {
    console.error('Error scraping recommendations:', error);
    return {
      recommendations: [],
      error: 'Unable to fetch live web updates right now. Please try again.',
    };
  }
}
