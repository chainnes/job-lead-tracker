import { headers } from "next/headers";
import { getIdentity } from "../../cursor/identity";
import { Dashboard } from "@/components/Dashboard";
import { sql } from "@/lib/db";
import { type LeadStatus } from "@/lib/leadTypes";
import { loadLeads } from "@/lib/leads";

export const dynamic = "force-dynamic";

type StatusRow = {
  lead_id: string;
  status: LeadStatus;
  notes: string;
};

export default async function HomePage() {
  const identity = await getIdentity(await headers());
  const leads = await loadLeads();
  const viewerName = identity.verified
    ? identity.kind === "key"
      ? identity.name || "API key"
      : identity.name || identity.email || "Signed-in viewer"
    : "Viewer";

  let initialStatuses: Record<string, { status: LeadStatus; notes: string }> = {};
  if (identity.verified) {
    const viewerSub = `${identity.stage ?? "local"}:${identity.sub}`;
    const rows = await sql<StatusRow>(
      "select lead_id, status, notes from lead_status where viewer_sub = $1",
      [viewerSub],
    );
    initialStatuses = Object.fromEntries(
      rows.map((row) => [row.lead_id, { status: row.status, notes: row.notes }]),
    );
  }

  return (
    <Dashboard
      viewerName={viewerName}
      generatedAt={leads.generated_at}
      matches={leads.matches}
      review={leads.review}
      initialStatuses={initialStatuses}
    />
  );
}
