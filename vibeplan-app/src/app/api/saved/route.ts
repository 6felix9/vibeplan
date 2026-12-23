import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { getDb } from "@/lib/db";
import { singaporeToday, toActivities, type DealRow } from "@/lib/deals";
import type { SavedDeal } from "@/lib/homeActivities";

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

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const sessionId = SessionIdSchema.parse(searchParams.get("sessionId"));

    const rows = await getDb()`
      select d.id, d.title, d.category, d.description, d.image_url, d.price, d.time_info,
        d.location, d.discount, d.vibe, d.tags,
        coalesce(d.expires_on < ${singaporeToday()}::date, false) as expired
      from saved_activities s join deals d on d.id = s.deal_id
      where s.session_id = ${sessionId}
      order by s.created_at desc, d.id`;

    const activities = await toActivities(rows as DealRow[]);
    const saved: SavedDeal[] = activities.map((activity, index) => ({
      ...activity,
      expired: rows[index].expired,
    }));
    return NextResponse.json({ saved });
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
