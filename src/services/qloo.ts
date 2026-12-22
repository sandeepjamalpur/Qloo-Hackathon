/**
 * Placeholder Qloo API service module.
 * The previous contents accidentally duplicated the client-side DynamicImage JSX
 * component inside a `.ts` file, breaking TypeScript parsing.
 */
export function isQlooConfigured(): boolean {
  return Boolean(process.env.QLOO_API_KEY?.trim());
}