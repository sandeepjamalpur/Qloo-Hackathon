
'use server';

import { generateInitialRecommendations as genRecs, GenerateInitialRecommendationsOutput } from '@/ai/flows/generate-initial-recommendations';
import type { GenerateInitialRecommendationsInput } from '@/ai/flows/generate-initial-recommendations';
import { unifiedSearch as search, UnifiedSearchOutput } from '@/ai/flows/search-by-category';
import type { UnifiedSearchInput } from '@/ai/flows/search-by-category';
import { answerFoodQuestion as answer, AnswerFoodQuestionInput, AnswerFoodQuestionOutput } from '@/ai/flows/answer-food-question';
import { generateImageUrl as genImg, GenerateImageUrlInput, GenerateImageUrlOutput } from '@/ai/flows/generate-image-url';
import { getRecipeFlow } from '@/ai/flows/get-recipe';
import type { GetRecipeOutput } from '@/ai/flows/get-recipe';
import { getTransportOptions as getTransport } from '@/ai/flows/get-transport-options';
import { scrapePlaceFullGuide, type PlaceFullGuide } from '@/services/scraper';
import type { GetTransportOptionsInput, TransportOptions } from '@/types/schemas';
import type { GetRecipeInput as GetRecipeInputType } from '@/types/recipe';

export type { PlaceFullGuide };

export async function generateInitialRecommendations(
  input: GenerateInitialRecommendationsInput
): Promise<GenerateInitialRecommendationsOutput & { error?: string }> {
  return await genRecs(input);
}

export async function unifiedSearch(input: UnifiedSearchInput): Promise<UnifiedSearchOutput> {
  return await search(input);
}

export async function answerFoodQuestion(input: AnswerFoodQuestionInput): Promise<AnswerFoodQuestionOutput> {
  return await answer(input);
}

export async function generateImage(query: GenerateImageUrlInput): Promise<GenerateImageUrlOutput> {
  return await genImg(query);
}

export async function getRecipe(input: GetRecipeInputType): Promise<GetRecipeOutput> {
  return getRecipeFlow(input);
}

export async function getTransportOptions(input: GetTransportOptionsInput): Promise<TransportOptions> {
  return await getTransport(input);
}

export async function getPlaceFullGuide(placeName: string, state?: string): Promise<PlaceFullGuide> {
  return await scrapePlaceFullGuide(placeName, state);
}

