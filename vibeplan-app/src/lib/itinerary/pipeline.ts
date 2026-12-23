import { z } from "zod";
import { getLlmConfig, type LlmConfig } from "@/lib/itinerary/llm";
import {
  logItineraryStep,
  summarizeDeals,
  type ItineraryLogContext,
} from "@/lib/itinerary/logging";
import type { DealRepository } from "@/lib/itinerary/repository";
import {
  DEAL_CATEGORIES,
  ItineraryConstraintsSchema,
  ItinerarySchema,
  type Deal,
  type DealSearchInput,
  type Itinerary,
  type ItineraryApiResponse,
  type ItineraryConstraints,
} from "@/lib/itinerary/types";
import {
  dealToActivity,
  getDealCost,
  withDerivedItineraryMetadata,
} from "@/lib/itinerary/ui";

const MAX_SEARCHES = 3;
const RESULTS_PER_SEARCH = 8;
const MIN_STOPS = 2;
const MAX_STOPS = 5;
// Leaves room for the fallback inside the itinerary route's maxDuration.
const AGENT_TIMEOUT_MS = 30_000;

const ItineraryRequestSchema = z.object({
  query: z.string().trim().min(1),
  userId: z.string().optional(),
});

type ItineraryRequest = z.infer<typeof ItineraryRequestSchema>;

// Every field is required-but-nullable: strict tool schemas reject optional fields.
const AgentSearchSchema = z.object({
  query: z
    .string()
    .min(1)
    .describe("What to look for, in plain words, e.g. 'omakase dinner' or 'bubble tea 1-for-1'."),
  area: z.string().nullable().describe("One Singapore neighbourhood or mall the user named, e.g. Bugis, or null. Never 'Singapore'."),
  max_price: z.number().nullable().describe("Max price in S$ for one deal, or null."),
  categories: z
    .array(z.enum(DEAL_CATEGORIES))
    .nullable()
    .describe(
      "Restrict to these categories, or null for all. Artsy: art and crafts. Event: festivals, shows, pop-ups. Offer and Promo are always included."
    ),
  vibe: z.string().nullable().describe("Mood words such as 'romantic, chill', or null."),
});

// The agent picks deals by ID and writes the words; code fills in every deal fact.
const AgentPlanSchema = z.object({
  constraints: ItineraryConstraintsSchema,
  title: z.string(),
  summary: z.object({
    intro: z.string(),
    description: z.string(),
    duration: z.string(),
    area: z.string(),
    perks: z.string(),
  }),
  activities: z
    .array(
      z.object({
        dealId: z.string().describe("ID of a deal returned by search_deals."),
        dealTitle: z.string().describe("That deal's title, copied exactly."),
        time: z.string().describe("Clock time to arrive, e.g. '7:00 PM'. Never a date or validity period."),
        description: z
          .string()
          .describe("One or two sentences: why this stop fits, plus pacing or travel tips."),
      })
    )
    .min(MIN_STOPS)
    .max(MAX_STOPS),
});

type AgentPlan = z.infer<typeof AgentPlanSchema>;

const AGENT_INSTRUCTIONS = `You plan short Singapore itineraries (${MIN_STOPS}-${MAX_STOPS} stops) built only from live deals.

1. Call search_deals between 1 and ${MAX_SEARCHES} times. Prefer focused searches, one per kind of stop (e.g. dinner, dessert, an activity), over one blended search. If a search returns few or no deals, search again with fewer filters.
2. Pick ${MIN_STOPS}-${MAX_STOPS} deals that fit the request's area, budget, timing and vibe, in a sensible order with short hops and no time clashes.
3. Call submit_plan with the plan. Use only deal IDs that search_deals returned. Do not restate prices, addresses or links: those are filled in from the deal records. Describe only what the deal records say; never mention venues, activities or perks that are not in them.
4. If no deal covers part of the request, say so in the summary instead of implying it is covered.
5. Skip deals whose validity ends before, or starts after, the day being planned. That day is today unless the user names another.

constraints describes the user's request: budget (S$ total) and other fields are null when the user did not say.`;

function agentInstructions() {
  const today = new Date().toLocaleDateString("en-SG", {
    dateStyle: "full",
    timeZone: "Asia/Singapore",
  });
  return `Today is ${today} in Singapore.\n\n${AGENT_INSTRUCTIONS}`;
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
  const categoryHints: Record<string, (typeof DEAL_CATEGORIES)[number]> = {
    food: "Food",
    dinner: "Food",
    cafe: "Food",
    dessert: "Food",
    game: "Games",
    sport: "Sports",
    artsy: "Artsy",
    gallery: "Artsy",
    outdoor: "Outdoor",
    shopping: "Shopping",
    festival: "Event",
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

function constraintsToSearch(constraints: ItineraryConstraints): DealSearchInput {
  return {
    query: constraints.query,
    area: constraints.area,
    max_price: constraints.budget,
    categories: constraints.categories,
    date: constraints.date,
    vibe: constraints.vibe,
    limit: RESULTS_PER_SEARCH,
  };
}

function dealsToItinerary(query: string, constraints: ItineraryConstraints, deals: Deal[]): Itinerary {
  const selectedDeals = deals.length >= MIN_STOPS ? deals.slice(0, 4) : [];

  if (selectedDeals.length < MIN_STOPS) {
    throw new Error("Not enough live deals found to build an itinerary.");
  }

  const total = selectedDeals.reduce((sum, deal) => {
    return sum + (getDealCost(deal) ?? 0);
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

// What the agent sees per deal: enough to choose and order stops, nothing it should copy.
function dealForAgent(deal: Deal) {
  return {
    id: deal.id,
    title: deal.title,
    description: deal.description.slice(0, 300),
    category: deal.category,
    location: deal.location,
    price: deal.price_text ?? "not listed",
    price_sgd: getDealCost(deal),
    validity: deal.best_time,
    tags: deal.tags,
  };
}

function makeSearchDealsTool(
  createTool: typeof import("@openai/agents").tool,
  repository: DealRepository,
  context: ItineraryLogContext,
  retrieved: Map<string, Deal>,
  pendingSearches: Set<Promise<Deal[]>>
) {
  let calls = 0;

  return createTool({
    name: "search_deals",
    description: `Search live Singapore deals by meaning plus optional filters. Returns up to ${RESULTS_PER_SEARCH} deals. Call at most ${MAX_SEARCHES} times.`,
    parameters: AgentSearchSchema,
    async execute(input) {
      const call = (calls += 1);
      if (call > MAX_SEARCHES) {
        logItineraryStep(context, "tool.search_deals.limit", { call });
        return `Search limit of ${MAX_SEARCHES} reached. Build the plan from deals already returned.`;
      }

      logItineraryStep(context, "tool.search_deals.start", { call, input });
      const search = repository
        .searchDeals(
          {
            query: input.query,
            area: input.area,
            max_price: input.max_price,
            categories: input.categories ?? undefined,
            vibe: input.vibe,
            limit: RESULTS_PER_SEARCH,
          },
          context.debugId
        )
        .then((found) => {
          for (const deal of found) retrieved.set(deal.id, deal);
          return found;
        });
      pendingSearches.add(search);
      const deals = await search.finally(() => pendingSearches.delete(search));
      logItineraryStep(context, "tool.search_deals.done", {
        call,
        count: deals.length,
        totalRetrieved: retrieved.size,
        topDeals: summarizeDeals(deals),
      });

      if (deals.length === 0) {
        return "No deals matched. Try again with fewer filters (drop area, price or categories) or broader words.";
      }
      return JSON.stringify(deals.map(dealForAgent));
    },
  });
}

function planToItinerary(plan: AgentPlan, retrieved: Map<string, Deal>, context: ItineraryLogContext) {
  // Models sometimes pair one deal's ID with another deal's text. The title says which deal
  // the text is about, so it wins when it names a different retrieved deal.
  const deals = Array.from(retrieved.values());
  const activities = plan.activities.map((activity) => {
    if (retrieved.get(activity.dealId)?.title === activity.dealTitle) return activity;
    const named = deals.find((deal) => deal.title === activity.dealTitle);
    return named ? { ...activity, dealId: named.id } : activity;
  });

  const seen = new Set<string>();
  const stops = activities.filter((activity) => {
    if (!retrieved.has(activity.dealId) || seen.has(activity.dealId)) return false;
    seen.add(activity.dealId);
    return true;
  });
  const rejectedDealIds = activities
    .map((activity) => activity.dealId)
    .filter((id) => !retrieved.has(id));

  logItineraryStep(context, "agent.plan_checked", {
    requested: plan.activities.map((activity) => activity.dealId),
    kept: stops.map((stop) => stop.dealId),
    rejectedDealIds,
  });

  if (stops.length < MIN_STOPS) return null;

  return {
    title: plan.title,
    summary: {
      ...plan.summary,
      // Replaced by withDerivedItineraryMetadata from the real deal prices.
      budget: "",
    },
    activities: stops.map((stop, index) => ({
      ...dealToActivity(retrieved.get(stop.dealId)!, index + 1, stop.time),
      description: stop.description,
    })),
  } satisfies Itinerary;
}

async function runAgentPipeline(
  request: ItineraryRequest,
  repository: DealRepository,
  llm: LlmConfig
): Promise<ItineraryApiResponse> {
  const { Agent, OpenAIProvider, Runner, tool } = await import("@openai/agents");
  const context = { debugId: createDebugId() };
  const retrieved = new Map<string, Deal>();
  const pendingSearches = new Set<Promise<Deal[]>>();
  const timeout = AbortSignal.timeout(AGENT_TIMEOUT_MS);
  let constraints = fallbackConstraints(request.query);
  let itinerary: Itinerary | null = null;

  logItineraryStep(context, "pipeline.start", {
    query: request.query,
    model: llm.model,
    repositoryMode: repository.mode,
  });

  // The plan comes back through a tool, not outputType: some SoCLaaS models skip the
  // search and invent deal IDs when tools and a response schema are sent together.
  const submitPlan = tool({
    name: "submit_plan",
    description: "Submit the finished plan. Call once, after search_deals has returned deals.",
    parameters: AgentPlanSchema,
    async execute(plan) {
      // Tool calls from one turn run concurrently: let that turn's searches start and finish
      // before checking IDs.
      await new Promise((resolve) => setTimeout(resolve, 0));
      while (pendingSearches.size) await Promise.allSettled(pendingSearches);

      if (timeout.aborted) return "Too late: the run timed out.";
      if (itinerary) return "Already accepted.";
      // Kept even if the plan is rejected: the fallback reads the request better with these.
      constraints = { ...plan.constraints, query: plan.constraints.query || request.query };
      const checked = planToItinerary(plan, retrieved, context);
      if (!checked) {
        return `Rejected: fewer than ${MIN_STOPS} stops use a deal ID returned by search_deals. Fix the IDs and submit again.`;
      }
      itinerary = checked;
      return "Accepted.";
    },
  });

  const agent = new Agent({
    name: "Itinerary Agent",
    model: llm.model,
    instructions: agentInstructions(),
    tools: [makeSearchDealsTool(tool, repository, context, retrieved, pendingSearches), submitPlan],
    // Every turn must call a tool, and the run ends once a plan is accepted.
    modelSettings: { reasoning: { effort: llm.reasoningEffort }, toolChoice: "required" },
    resetToolChoice: false,
    toolUseBehavior: () =>
      itinerary
        ? { isFinalOutput: true, isInterrupted: undefined, finalOutput: "Accepted." }
        : { isFinalOutput: false, isInterrupted: undefined },
  });

  const runner = new Runner({
    // The SDK's client for any OpenAI-compatible API; baseURL points it at SoCLaaS.
    modelProvider: new OpenAIProvider({
      apiKey: llm.apiKey,
      baseURL: llm.baseURL,
      useResponses: false,
    }),
    // The SDK otherwise sends traces, including prompts, to OpenAI.
    tracingDisabled: true,
  });

  try {
    // Up to MAX_SEARCHES search turns plus the plan, with two turns of slack for a rejected plan.
    const run = runner.run(agent, request.query, {
      maxTurns: MAX_SEARCHES + 3,
      signal: timeout,
    });
    // The signal alone is not enough: the client sleeps through it when a 429 says Retry-After.
    const timedOut = new Promise<never>((_, reject) => {
      timeout.addEventListener("abort", () => reject(timeout.reason), { once: true });
    });
    await Promise.race([run, timedOut]);
  } catch (error) {
    logItineraryStep(context, "agent.error", {
      message: error instanceof Error ? error.message : String(error),
    });
  }

  if (!itinerary) {
    // The agent failed or picked too few real deals: build the plan in code from what was found.
    // After a timeout, skip query embeddings: they come from the same slow host.
    const keywordOnly = timeout.aborted;
    let deals = Array.from(retrieved.values());
    if (deals.length < MIN_STOPS) {
      logItineraryStep(context, "fallback.search", { retrievedCount: deals.length });
      deals = await repository.searchDeals(
        { ...constraintsToSearch(constraints), keywordOnly },
        context.debugId
      );
    }
    if (deals.length < MIN_STOPS) {
      deals = await repository.searchDeals(
        { query: request.query, limit: RESULTS_PER_SEARCH, keywordOnly },
        context.debugId
      );
    }
    logItineraryStep(context, "fallback.deterministic", { candidateCount: deals.length });
    itinerary = dealsToItinerary(request.query, constraints, deals);
  }

  logItineraryStep(context, "pipeline.done", {
    title: itinerary.title,
    activityCount: itinerary.activities.length,
  });

  return {
    itinerary: withDerivedItineraryMetadata(ItinerarySchema.parse(itinerary), constraints),
    constraints,
    retrievalMode: repository.mode,
  };
}

export async function generateItinerary(
  rawRequest: unknown,
  repository: DealRepository
): Promise<ItineraryApiResponse> {
  const request = ItineraryRequestSchema.parse(rawRequest);

  const llm = getLlmConfig();
  if (!llm) {
    const constraints = fallbackConstraints(request.query);
    const deals = await repository.searchDeals(constraintsToSearch(constraints));

    return {
      itinerary: withDerivedItineraryMetadata(
        ItinerarySchema.parse(dealsToItinerary(request.query, constraints, deals)),
        constraints
      ),
      constraints,
      retrievalMode: repository.mode,
    };
  }

  return runAgentPipeline(request, repository, llm);
}
