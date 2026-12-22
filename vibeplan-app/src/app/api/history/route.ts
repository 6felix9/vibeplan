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

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const { sessionId } = SessionQuerySchema.parse({
      sessionId: searchParams.get("sessionId"),
    });
    const rows = await getDb()`
      select id, created_at, query, itinerary, constraints, retrieval_mode
      from itinerary_history
      where session_id = ${sessionId}
      order by created_at desc`;

    const history = rows.map((row) => {
      const { title, summary } = row.itinerary as Itinerary;
      const constraints = row.constraints as ItineraryConstraints | null;
      return {
        ...row,
        title,
        summary: summary.description,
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
