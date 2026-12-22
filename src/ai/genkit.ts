import { genkit } from 'genkit';
import { googleAI } from '@genkit-ai/googleai';

export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'googleai/gemini-2.5-flash';
export const GEMINI_IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL || 'googleai/gemini-2.5-flash-image';

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim());
}

export const ai = genkit({
  plugins: [googleAI()],
  model: GEMINI_MODEL,
});
