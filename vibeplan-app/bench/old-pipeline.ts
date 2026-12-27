// The three-agent pipeline from just before commit 25d6118, ported to today's model and search.
// Prompts, schemas and flow are unchanged. Every edit is marked "PORT".
import { z } from "zod";
import { getLlmConfig } from "@/lib/itinerary/llm"; // PORT
import {
  logItineraryStep,
  summarizeDeals,
  type ItineraryLogContext,
} from "@/lib/itinerary/logging";
import type { DealRepository } from "@/lib/itinerary/repository";
import {
  DealSearchInputSchema as CurrentSearchSchema,
  ItineraryConstraintsSchema,
  ItinerarySchema,
  type Deal,
  type Itinerary,
  type ItineraryApiResponse,
  type ItineraryConstraints,
} from "@/lib/itinerary/types";
import {
  dealToActivity,
  getDealCost, // PORT
  withDerivedItineraryMetadata,
} from "@/lib/itinerary/ui";

const DealSearchInputSchema = CurrentSearchSchema.omit({ keywordOnly: true }); // PORT: added after this version

const CuratedPlanSchema = z.object({
  title: z.string(),
  rationale: z.string(),
  selectedDealIds: z.array(z.string()).min(2).max(6),
  notes: z.array(z.string()),
});

const ItineraryRequestSchema = z.object({
  query: z.string().trim().min(1),
  userId: z.string().optional(),
});

type ItineraryRequest = z.infer<typeof ItineraryRequestSchema>;

// PORT: SoCLaaS models garble the answer when tools and a response schema are combined, so each
// agent answers through a submit tool, as today's pipeline does. The number of turns is the same.
async function submitVia<T extends z.ZodObject>(schema: T) {
  const { tool } = await import("@openai/agents");
  let output: z.infer<T> | undefined;
  return {
    get output() {
      if (!output) throw new Error("Agent finished without submitting.");
      return output;
    },
    submit: tool({
      name: "submit",
      description: "Submit your final answer. Call once, when done.",
      parameters: schema,
      async execute(value) {
        output = value as z.infer<T>;
        return "Accepted.";
      },
    }),
    settings: {
      resetToolChoice: false,
      toolUseBehavior: () =>
        output
          ? { isFinalOutput: true as const, isInterrupted: undefined, finalOutput: "Accepted." }
          : { isFinalOutput: false as const, isInterrupted: undefined },
    },
  };
}

function createDebugId() {
  return `itn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function parseBudget(query: string) {
  const match = query.match(/(?:budget|under|below|less than|max)?\s*\$?\s*(\d{2,4})/i);
  return match ? Number(match[1]) : null;
}

function parseArea(query: string) {
  const knownAreas = [
    "Orchard",
    "Somerset",
    "Bugis",
    "Tiong Bahru",
    "Chinatown",
    "Marina Bay",
    "Dhoby Ghaut",
    "Joo Chiat",
    "Haji Lane",
    "Civic District",
  ];

  return knownAreas.find((area) => query.toLowerCase().includes(area.toLowerCase())) ?? null;
}

function parseVibe(query: string) {
  const vibeWords = ["date", "chill", "artsy", "romantic", "budget", "outdoor", "indoor"];
  const found = vibeWords.filter((word) => query.toLowerCase().includes(word));
  return found.length ? found.join(", ") : null;
}

function parseCategories(query: string) {
  const categoryHints: Record<string, string> = {
    food: "Food",
    dinner: "Food",
    cafe: "Food",
    dessert: "Food",
    activity: "Activity",
    game: "Activity",
    movie: "Activity",
    artsy: "Lifestyle",
    gallery: "Lifestyle",
    market: "Lifestyle",
    lifestyle: "Lifestyle",
  };

  return Array.from(
    new Set(
      Object.entries(categoryHints)
        .filter(([hint]) => query.toLowerCase().includes(hint))
        .map(([, category]) => category)
    )
  );
}

export function fallbackConstraints(query: string): ItineraryConstraints {
  return {
    query,
    budget: parseBudget(query),
    area: parseArea(query),
    date: query.toLowerCase().includes("tonight") ? "tonight" : null,
    vibe: parseVibe(query),
    categories: parseCategories(query),
  };
}

function dealsToItinerary(query: string, constraints: ItineraryConstraints, deals: Deal[]): Itinerary {
  const selectedDeals = deals.length >= 2 ? deals.slice(0, 4) : [];

  if (selectedDeals.length < 2) {
    throw new Error("Not enough live deals found to build an itinerary.");
  }

  const total = selectedDeals.reduce((sum, deal) => {
    return sum + (getDealCost(deal) ?? 0) /* PORT: price can now be null */;
  }, 0);
  const area = constraints.area ?? selectedDeals.map((deal) => deal.location).join(", ");

  return {
    title: constraints.vibe?.includes("date")
      ? `A Walkable ${area} Date Night Under S$${constraints.budget ?? total + 20}`
      : `A Smart ${area} Plan Built From Fresh Deals`,
    summary: {
      intro:
        "This itinerary balances nearby promos, pacing, and simple transitions so the evening feels planned without becoming rigid.",
      description: `Built from live deal retrieval for: "${query}". The route prioritizes matching area, budget, category, and expiry constraints before formatting the final timeline.`,
      budget: `Around S$${total} total before optional extras`,
      duration: `${selectedDeals[0].best_time} - ${selectedDeals[selectedDeals.length - 1].best_time}`,
      area,
      perks: "Live RAG retrieval, deal-aware ranking, short hops, and budget control points",
    },
    activities: selectedDeals.map((deal, index) => dealToActivity(deal, index + 1)),
  };
}

function makeSearchDealsTool(
  createTool: typeof import("@openai/agents").tool,
  repository: DealRepository,
  context: ItineraryLogContext,
  onRetrieved: (deals: Deal[]) => void
) {
  return createTool({
    name: "search_deals",
    description:
      "Search the deals repository for itinerary candidates using semantic intent plus structured filters.",
    parameters: DealSearchInputSchema,
    async execute(input) {
      logItineraryStep(context, "tool.search_deals.start", { input });
      const deals = await repository.searchDeals(input, context.debugId);
      logItineraryStep(context, "tool.search_deals.done", {
        count: deals.length,
        topDeals: summarizeDeals(deals),
      });
      onRetrieved(deals);
      return deals;
    },
  });
}

async function runFormatterAgent(
  Agent: typeof import("@openai/agents").Agent,
  run: typeof import("@openai/agents").run,
  baseAgentConfig: { model?: string; modelSettings?: { reasoning: { effort: "low" }; toolChoice: "required" } }, // PORT
  request: ItineraryRequest,
  constraints: ItineraryConstraints,
  curated: z.infer<typeof CuratedPlanSchema>,
  selectedDeals: Deal[],
  context: ItineraryLogContext,
  attempt: 1 | 2
) {
  const answer = await submitVia(ItinerarySchema);
  const formatterAgent = new Agent({
    ...baseAgentConfig,
    ...answer.settings,
    name: attempt === 1 ? "Formatter Agent" : "Formatter Agent Retry",
    instructions:
      attempt === 1
        ? "Format the selected deals into the exact itinerary JSON schema. Use clean time blocks, concise descriptions, source links, coordinates, and realistic Singapore-dollar budget text. Include travel-time or pacing guidance inside descriptions when useful."
        : "Return only a valid itinerary object matching the exact output schema. Include a string title, complete summary object, and 2 to 6 activities. Use only the provided selectedDeals. Do not omit required fields.",
    tools: [answer.submit],
  });

  logItineraryStep(context, `formatter.attempt_${attempt}.start`, {
    selectedDealCount: selectedDeals.length,
    selectedDeals: summarizeDeals(selectedDeals),
  });

  await run(
    formatterAgent,
    JSON.stringify({
      userQuery: request.query,
      constraints,
      curated,
      selectedDeals,
    }),
    {
      maxTurns: 3,
    }
  );

  const parsed = ItinerarySchema.parse(answer.output);
  logItineraryStep(context, `formatter.attempt_${attempt}.done`, {
    title: parsed.title,
    activityCount: parsed.activities.length,
  });

  return parsed;
}

async function runOpenAiPipeline(
  request: ItineraryRequest,
  repository: DealRepository
): Promise<ItineraryApiResponse> {
  // PORT: SoCLaaS client, model and reasoning effort, all the same as today's pipeline.
  const { Agent, OpenAIProvider, Runner, tool } = await import("@openai/agents");
  const llm = getLlmConfig()!;
  const runner = new Runner({
    modelProvider: new OpenAIProvider({ apiKey: llm.apiKey, baseURL: llm.baseURL, useResponses: false }),
    tracingDisabled: true,
  });
  const run = runner.run.bind(runner) as typeof import("@openai/agents").run;
  const context = { debugId: createDebugId() };
  let retrievedDeals: Deal[] = [];
  const model = llm.model;
  const baseAgentConfig = { model, modelSettings: { reasoning: { effort: llm.reasoningEffort }, toolChoice: "required" } }; // PORT
  logItineraryStep(context, "pipeline.start", {
    query: request.query,
    model: model ?? "sdk default",
    repositoryMode: repository.mode,
  });
  const searchDealsTool = makeSearchDealsTool(tool, repository, context, (deals) => {
    retrievedDeals = deals;
  });

  const planned = await submitVia(ItineraryConstraintsSchema);
  const plannerAgent = new Agent({
    ...baseAgentConfig,
    ...planned.settings,
    name: "Planner Agent",
    instructions:
      "Parse the user's itinerary request into constraints. You must call search_deals once with the best retrieval filters before producing your final constraints. Use null when a constraint is unknown.",
    tools: [searchDealsTool, planned.submit],
  });

  logItineraryStep(context, "planner.start");
  await run(plannerAgent, request.query, {
    maxTurns: 4,
  });
  const constraints = ItineraryConstraintsSchema.parse(planned.output);
  logItineraryStep(context, "planner.done", { constraints });

  if (retrievedDeals.length === 0) {
    logItineraryStep(context, "retrieval.manual_after_planner", {
      reason: "planner did not return tool results",
    });
    retrievedDeals = await repository.searchDeals({
      query: constraints.query || request.query,
      area: constraints.area,
      max_price: constraints.budget,
      categories: constraints.categories,
      date: constraints.date,
      vibe: constraints.vibe,
      limit: 8,
    }, context.debugId);
  }

  if (retrievedDeals.length < 2) {
    logItineraryStep(context, "retrieval.relaxed_retry", {
      previousCount: retrievedDeals.length,
    });
    retrievedDeals = await repository.searchDeals({
      query: request.query,
      limit: 8,
    }, context.debugId);
  }

  if (retrievedDeals.length < 2) {
    throw new Error("Not enough live deals found to build an itinerary.");
  }

  const picked = await submitVia(CuratedPlanSchema);
  const curationAgent = new Agent({
    ...baseAgentConfig,
    ...picked.settings,
    name: "Curation Agent",
    instructions:
      "Rank the candidate deals for the requested itinerary. Select 2 to 5 deal IDs that fit the area, budget, timing, and vibe. Avoid time conflicts and keep the route coherent.",
    tools: [picked.submit],
  });
  logItineraryStep(context, "curation.start", {
    candidateCount: retrievedDeals.length,
    candidates: summarizeDeals(retrievedDeals),
  });
  await run(
    curationAgent,
    JSON.stringify({
      userQuery: request.query,
      constraints,
      candidates: retrievedDeals,
    }),
    {
      maxTurns: 3,
    }
  );
  const curated = CuratedPlanSchema.parse(picked.output);
  const selectedDealsFromCuration = curated.selectedDealIds
    .map((id) => retrievedDeals.find((deal) => deal.id === id))
    .filter((deal): deal is Deal => Boolean(deal));
  const invalidSelectedDealIds = curated.selectedDealIds.filter(
    (id) => !retrievedDeals.some((deal) => deal.id === id)
  );
  const selectedDeals =
    selectedDealsFromCuration.length >= 2
      ? selectedDealsFromCuration
      : retrievedDeals.slice(0, 4);
  logItineraryStep(context, "curation.done", {
    selectedDealIds: curated.selectedDealIds,
    validSelectedDealIds: selectedDealsFromCuration.map((deal) => deal.id),
    invalidSelectedDealIds,
    fallbackToTopDeals: selectedDealsFromCuration.length < 2,
  });

  let itinerary: Itinerary;
  try {
    itinerary = await runFormatterAgent(
      Agent,
      run,
      baseAgentConfig,
      request,
      constraints,
      curated,
      selectedDeals,
      context,
      1
    );
  } catch (error) {
    logItineraryStep(context, "formatter.attempt_1.error", {
      message: error instanceof Error ? error.message : String(error),
    });

    try {
      itinerary = await runFormatterAgent(
        Agent,
        run,
        baseAgentConfig,
        request,
        constraints,
        curated,
        selectedDeals,
        context,
        2
      );
    } catch (retryError) {
      logItineraryStep(context, "formatter.attempt_2.error", {
        message: retryError instanceof Error ? retryError.message : String(retryError),
        fallback: "deterministic_live_deals",
      });
      itinerary = dealsToItinerary(request.query, constraints, selectedDeals);
    }
  }

  logItineraryStep(context, "pipeline.done", {
    title: itinerary.title,
    activityCount: itinerary.activities.length,
  });

  return {
    itinerary: withDerivedItineraryMetadata(
      ItinerarySchema.parse(itinerary),
      constraints
    ),
    constraints,
    retrievalMode: repository.mode,
  };
}

export async function generateItinerary(
  rawRequest: unknown,
  repository: DealRepository
): Promise<ItineraryApiResponse> {
  const request = ItineraryRequestSchema.parse(rawRequest);
  const constraints = fallbackConstraints(request.query);

  if (!process.env.SOCLAAS_API_KEY) {
    const deals = await repository.searchDeals({
      query: request.query,
      area: constraints.area,
      max_price: constraints.budget,
      categories: constraints.categories,
      date: constraints.date,
      vibe: constraints.vibe,
      limit: 8,
    });

    return {
      itinerary: withDerivedItineraryMetadata(
        ItinerarySchema.parse(dealsToItinerary(request.query, constraints, deals)),
        constraints
      ),
      constraints,
      retrievalMode: repository.mode,
    };
  }

  return runOpenAiPipeline(request, repository);
}
