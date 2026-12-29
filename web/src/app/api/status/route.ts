import { requireIdentity } from "../../../../cursor/identity";
import { sql } from "@/lib/db";
import { isLeadStatus } from "@/lib/leadTypes";

export const dynamic = "force-dynamic";

type StatusRow = {
  lead_id: string;
  status: string;
  notes: string;
};

function viewerKey(identity: { stage?: string; sub: string }): string {
  return `${identity.stage ?? "local"}:${identity.sub}`;
}

export async function GET(request: Request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  const rows = await sql<StatusRow>(
    "select lead_id, status, notes from lead_status where viewer_sub = $1",
    [viewerKey(identity)],
  );
  return Response.json(
    { statuses: rows },
    { headers: { "cache-control": "private, no-store" } },
  );
}

export async function POST(request: Request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;

  let body: { leadId?: string; status?: string; notes?: string };
  try {
    body = (await request.json()) as { leadId?: string; status?: string; notes?: string };
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const leadId = (body.leadId ?? "").trim();
  const status = (body.status ?? "New").trim();
  const notes = (body.notes ?? "").slice(0, 2000);
  if (!leadId || leadId.length > 500) {
    return Response.json({ error: "leadId is required" }, { status: 400 });
  }
  if (!isLeadStatus(status)) {
    return Response.json({ error: "Unknown status" }, { status: 400 });
  }

  await sql(
    `insert into lead_status (viewer_sub, lead_id, status, notes, updated_at)
     values ($1, $2, $3, $4, now())
     on conflict (viewer_sub, lead_id)
     do update set status = excluded.status, notes = excluded.notes, updated_at = now()`,
    [viewerKey(identity), leadId, status, notes],
  );

  return Response.json(
    { ok: true, leadId, status, notes },
    { headers: { "cache-control": "private, no-store" } },
  );
}
