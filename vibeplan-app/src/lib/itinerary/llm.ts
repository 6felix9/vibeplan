/** SoCLaaS connection for the itinerary agent and search embeddings. Null when no key is set. */
export function getLlmConfig() {
  const apiKey = process.env.SOCLAAS_API_KEY;
  if (!apiKey) return null;

  return {
    apiKey,
    baseURL: process.env.SOCLAAS_BASE_URL || "https://soclaas-api.comp.nus.edu.sg/v1",
    model: process.env.SOCLAAS_MODEL || "muse-glimmer-1.5",
    // The lowest level muse-glimmer accepts; it rejects "none".
    reasoningEffort: "low",
  } as const;
}

export type LlmConfig = NonNullable<ReturnType<typeof getLlmConfig>>;
