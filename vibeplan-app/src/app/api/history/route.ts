import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { getDb } from "@/lib/db";
import type { Itinerary, ItineraryConstraints } from "@/lib/itinerary/types";

export const runtime = "nodejs";

const SessionQuerySchema = z.object({
  sessionId: z.string().trim().min(1),
});

const DeleteHistorySchema = z.object({
  sessionId: z.string().trim().min(1),
  id: z.string().uuid(),
});

const MAX_PLANS = 50;

/** Everyone's newest plans. `isMine` marks the ones this browser made and can delete. */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const { sessionId } = SessionQuerySchema.parse({
      sessionId: searchParams.get("sessionId"),
    });
    const rows = await getDb()`
      select id, created_at, query, itinerary, constraints, retrieval_mode,
        session_id = ${sessionId} as is_mine
      from itinerary_history
      order by created_at desc
      limit ${MAX_PLANS}`;

    const history = rows.map((row) => {
      const itinerary = row.itinerary as Itinerary;
      // Everyone can read this, so leave out what the person typed. Older plans built without
      // the agent quote it in their description.
      const description = itinerary.summary.description.replace(` for: "${row.query}"`, "");
      const summary = { ...itinerary.summary, description };
      const constraints = row.constraints as ItineraryConstraints | null;
      return {
        id: row.id,
        created_at: row.created_at,
        itinerary: { ...itinerary, summary },
        constraints: constraints && { ...constraints, query: "" },
        retrieval_mode: row.retrieval_mode,
        isMine: row.is_mine,
        title: itinerary.title,
        summary: description,
        area: summary.area,
        budget: summary.budget,
        vibe: constraints?.vibe ?? null,
      };
    });

    return NextResponse.json({ history });
  } catch (error) {
    console.error("History fetch failed:", error);

    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Invalid history request", details: error.issues },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { error: "Failed to load itinerary history" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const body = DeleteHistorySchema.parse(await request.json());
    await getDb()`
      delete from itinerary_history
      where session_id = ${body.sessionId} and id = ${body.id}`;

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("History delete failed:", error);

    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Invalid history delete request", details: error.issues },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { error: "Failed to delete itinerary history" },
      { status: 500 }
    );
  }
}
