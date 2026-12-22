'use server';

/**
 * @fileOverview Live web food Q&A scraper using Wikipedia (no API key required).
 */

import { scrapeFoodAnswer } from '@/services/scraper';

export interface AnswerFoodQuestionInput {
  question: string;
  context: string;
}

export type AnswerFoodQuestionOutput = string;

export async function answerFoodQuestion(
  input: AnswerFoodQuestionInput
): Promise<AnswerFoodQuestionOutput> {
  return await scrapeFoodAnswer(input.question, input.context);
}
