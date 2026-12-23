import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";

const SessionIdSchema = z.string().trim().min(1).max(100);
const DealIdSchema = z.string().min(1).max(200);

const SaveSchema = z.object({
  sessionId: SessionIdSchema,
  /** Newest first. */
  dealIds: z.array(DealIdSchema).min(1).max(1000),
});

const UnsaveSchema = z.object({
  sessionId: SessionIdSchema,
  dealId: DealIdSchema,
});

function errorResponse(error: unknown, message: string) {
  console.error(`${message}:`, error);

  if (error instanceof ZodError) {
    return NextResponse.json(
      { error: "Invalid saved deals request", details: error.issues },
      { status: 400 }
    );
  }
  return NextResponse.json({ error: message }, { status: 500 });
}

/** The IDs this browser saved. The Saved page shows everyone's deals and reads them itself. */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const sessionId = SessionIdSchema.parse(searchParams.get("sessionId"));

    const rows = await getDb()`
      select deal_id from saved_activities
      where session_id = ${sessionId}
      order by created_at desc, deal_id`;
    return NextResponse.json({ savedIds: rows.map((row) => row.deal_id) });
  } catch (error) {
    return errorResponse(error, "Failed to load saved deals");
  }
}

/** Saves the deals that exist and reports the IDs that do not. */
export async function POST(request: Request) {
  try {
    const { sessionId, dealIds } = SaveSchema.parse(await request.json());

    // Each deal is a millisecond older than the one before it, which keeps their order.
    const unknown = await getDb()`
      with wanted as (
        select * from unnest(${dealIds}::text[]) with ordinality as w (id, position)
      ), inserted as (
        insert into saved_activities (session_id, deal_id, created_at)
        select ${sessionId}, id, now() - position * interval '1 millisecond'
        from wanted join deals using (id)
        on conflict do nothing
      )
      select id from wanted where id not in (select id from deals)`;

    return NextResponse.json({ ok: true, unknownIds: unknown.map((row) => row.id) });
  } catch (error) {
    return errorResponse(error, "Failed to save deals");
  }
}

export async function DELETE(request: Request) {
  try {
    const { sessionId, dealId } = UnsaveSchema.parse(await request.json());
    await getDb()`
      delete from saved_activities
      where session_id = ${sessionId} and deal_id = ${dealId}`;
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error, "Failed to remove saved deal");
  }
}
