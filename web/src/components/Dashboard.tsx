"use client";

import { useMemo, useState } from "react";
import { STATUSES, type LeadRecord, type LeadStatus, safeHttpUrl } from "@/lib/leadTypes";

type StatusMap = Record<string, { status: LeadStatus; notes: string }>;

type Props = {
  viewerName: string;
  generatedAt: string | null;
  matches: LeadRecord[];
  review: LeadRecord[];
  initialStatuses: StatusMap;
};

function formatCollectedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Manila",
  }).format(date)} PHT`;
}

function searchHaystack(lead: LeadRecord): string {
  const text = `${lead.title} ${lead.company} ${lead.location} ${lead.source} ${lead.salary} ${lead.excerpt} ${lead.llm_summary ?? ""}`.toLowerCase();
  if (text.includes("geospatial") || text.includes("remote sensing")) {
    return `${text} gis`;
  }
  return text;
}

export function Dashboard({ viewerName, generatedAt, matches, review, initialStatuses }: Props) {
  const [query, setQuery] = useState("");
  const [bucket, setBucket] = useState<"all" | "match" | "review">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | LeadStatus>("all");
  const [statuses, setStatuses] = useState<StatusMap>(initialStatuses);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const leads = useMemo(() => {
    const combined = [
      ...matches.map((lead) => ({ ...lead, bucket: "match" as const })),
      ...review.map((lead) => ({ ...lead, bucket: "review" as const })),
    ];
    const needle = query.trim().toLowerCase();
    return combined.filter((lead) => {
      if (bucket !== "all" && lead.bucket !== bucket) return false;
      const current = statuses[lead.id]?.status ?? "New";
      if (statusFilter !== "all" && current !== statusFilter) return false;
      if (!needle) return true;
      return searchHaystack(lead).includes(needle);
    });
  }, [matches, review, query, bucket, statusFilter, statuses]);

  async function save(leadId: string, status: LeadStatus, notes: string) {
    setSavingId(leadId);
    setError(null);
    setStatuses((current) => ({ ...current, [leadId]: { status, notes } }));
    try {
      const response = await fetch("/api/status", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ leadId, status, notes }),
      });
      if (!response.ok) {
        throw new Error("Could not save status");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save status");
    } finally {
      setSavingId(null);
    }
  }

  return (
    <main className="shell">
      <header className="hero">
        <p className="eyebrow">Private job tracker</p>
        <h1>Collected leads</h1>
        <p className="lede">
          Signed in as {viewerName}. Browse the latest digest, search or filter, and mark each lead.
        </p>
        <p className="meta">
          {generatedAt ? `Last collected ${formatCollectedAt(generatedAt)}.` : "No digest has been collected yet."}{" "}
          {matches.length} matches · {review.length} needs review
        </p>
      </header>

      <section className="filters" aria-label="Search and filters">
        <label>
          Search
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Title, company, location, source"
          />
        </label>
        <label>
          Section
          <select value={bucket} onChange={(event) => setBucket(event.target.value as typeof bucket)}>
            <option value="all">All leads</option>
            <option value="match">Matches</option>
            <option value="review">Needs review</option>
          </select>
        </label>
        <label>
          Status
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
          >
            <option value="all">All statuses</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        </label>
      </section>

      {error ? <p className="error">{error}</p> : null}
      <p className="count">{leads.length} shown</p>

      <section className="list">
        {leads.length === 0 ? (
          <p className="empty">No leads match these filters. Run the daily digest or loosen the search.</p>
        ) : (
          leads.map((lead) => {
            const current = statuses[lead.id] ?? { status: "New" as LeadStatus, notes: "" };
            return (
              <article key={lead.id} className={`card ${lead.bucket}`}>
                <div className="card-top">
                  <span className="pill">{lead.bucket === "match" ? "Match" : "Needs review"}</span>
                  <span className="score">Score {lead.score}</span>
                </div>
                <h2>{lead.title}</h2>
                <p className="company">
                  {lead.company} · {lead.location}
                </p>
                <p className="details">
                  {lead.employment_type} · {lead.salary} · {lead.schedule}
                </p>
                <p className="excerpt">{lead.llm_summary || lead.excerpt}</p>
                <p className="source">
                  Source: {lead.attribution} ·{" "}
                  <a href={safeHttpUrl(lead.url)} target="_blank" rel="noreferrer">
                    Open listing
                  </a>
                </p>
                <div className="actions">
                  <label>
                    Status
                    <select
                      value={current.status}
                      onChange={(event) =>
                        save(lead.id, event.target.value as LeadStatus, current.notes)
                      }
                    >
                      {STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="notes">
                    Notes
                    <textarea
                      defaultValue={current.notes}
                      rows={2}
                      onBlur={(event) => save(lead.id, current.status, event.target.value)}
                    />
                  </label>
                  {savingId === lead.id ? <span className="saving">Saving…</span> : null}
                </div>
              </article>
            );
          })
        )}
      </section>
    </main>
  );
}
