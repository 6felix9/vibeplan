import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { createDealRepository } from "@/lib/itinerary/repository";
import { generateItinerary } from "@/lib/itinerary/pipeline";
import { checkItineraryRateLimit, SESSION_LIMIT } from "@/lib/itinerary/rateLimit";

export const runtime = "nodejs";
// Covers the 30s agent timeout plus the fallback searches.
export const maxDuration = 60;

const ItineraryRouteRequestSchema = z.object({
  query: z.string().trim().min(1),
  sessionId: z.string().trim().min(1),
});

export async function POST(request: Request) {
  try {
    const body = ItineraryRouteRequestSchema.parse(await request.json());
    console.info("[itinerary:route] request", JSON.stringify({
      query: body.query,
      hasSessionId: Boolean(body.sessionId),
    }));

    // Vercel sets x-forwarded-for itself; the first entry is the client.
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || null;
    const { allowed, resetAt } = checkItineraryRateLimit(body.sessionId, ip);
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

    // History is not stored until the Neon migration, so there is no historyId.
    const response = await generateItinerary(body, createDealRepository());
    return NextResponse.json({ ...response, historyId: null });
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
