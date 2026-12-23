import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { getDb } from "@/lib/db";
import { createDealRepository } from "@/lib/itinerary/repository";
import { generateItinerary } from "@/lib/itinerary/pipeline";
import { checkItineraryRateLimit, SESSION_LIMIT } from "@/lib/itinerary/rateLimit";
import type { ItineraryApiResponse } from "@/lib/itinerary/types";

export const runtime = "nodejs";
// Covers the 30s agent timeout plus the fallback searches.
export const maxDuration = 60;

const ItineraryRouteRequestSchema = z.object({
  query: z.string().trim().min(1),
  sessionId: z.string().trim().min(1).max(100),
});

/** Returns the new history ID, or null if saving failed: the user still gets the plan. */
async function saveToHistory(sessionId: string, query: string, response: ItineraryApiResponse) {
  try {
    const [row] = await getDb()`
      insert into itinerary_history (session_id, query, itinerary, constraints, retrieval_mode)
      values (${sessionId}, ${query}, ${JSON.stringify(response.itinerary)}::jsonb,
        ${JSON.stringify(response.constraints)}::jsonb, ${response.retrievalMode})
      returning id`;
    return row.id as string;
  } catch (error) {
    console.error("Saving itinerary to history failed:", error);
    return null;
  }
}

export async function POST(request: Request) {
  try {
    const body = ItineraryRouteRequestSchema.parse(await request.json());
    console.info("[itinerary:route] request", JSON.stringify({
      query: body.query,
      hasSessionId: Boolean(body.sessionId),
    }));

    // Vercel sets x-forwarded-for itself; the first entry is the client.
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || null;
    const { allowed, resetAt } = await checkItineraryRateLimit(body.sessionId, ip);
    if (!allowed) {
      return NextResponse.json(
        {
          error: "Daily limit reached",
          limit: SESSION_LIMIT,
          resetAt: resetAt?.toISOString() ?? null,
        },
        { status: 429 }
      );
    }

    const response = await generateItinerary(body, createDealRepository());
    const historyId = await saveToHistory(body.sessionId, body.query, response);
    return NextResponse.json({ ...response, historyId });
  } catch (error) {
    console.error("Itinerary generation failed:", error);

    if (error instanceof ZodError) {
      return NextResponse.json(
        {
          error: "Invalid itinerary request",
          details: error.issues,
        },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        error: "Failed to generate itinerary",
      },
      { status: 500 }
    );
  }
}
