import { MAX_NOTES, STATUSES, safeHttpUrl, type Lead, type LeadStatus, type LeadsPayload, type SavedLead } from "../shared/leads";

type State = { status: LeadStatus; notes: string };

const PAGE_SIZE = 30;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const search = $<HTMLInputElement>("search");
const bucket = $<HTMLSelectElement>("bucket");
const statusFilter = $<HTMLSelectElement>("status");
const sourceFilter = $<HTMLSelectElement>("source");
const sort = $<HTMLSelectElement>("sort");
const list = $<HTMLElement>("list");
const more = $<HTMLButtonElement>("more");
const errorBox = $<HTMLElement>("error");

let leads: Lead[] = [];
const states = new Map<string, State>();
const queues = new Map<string, Promise<void>>();
const pending = new Map<string, () => void>();
let limit = PAGE_SIZE;

const stateOf = (id: string): State => states.get(id) ?? { status: "New", notes: "" };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function showError(message: string) {
  errorBox.textContent = message;
  errorBox.hidden = !message;
}

function formatDate(value: string | null, withTime: boolean): string {
  const date = new Date(value ?? "");
  if (Number.isNaN(date.getTime())) return "";
  const options: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeZone: "Asia/Manila" };
  if (withTime) options.timeStyle = "short";
  return new Intl.DateTimeFormat("en-PH", options).format(date) + (withTime ? " PHT" : "");
}

function shortLocation(location: string): string {
  if (location.length <= 120) return location || "Location not listed";
  const parts = location.split(",").map((part) => part.trim()).filter(Boolean);
  if (parts.length < 4) return `${location.slice(0, 117)}…`;
  const first = parts.find((part) => /philippines/i.test(part)) ?? parts[0];
  return `${first} and ${parts.length - 1} other places`;
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  if (response.status === 401) {
    window.location.reload();
    throw new Error("Signed out");
  }
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return (await response.json()) as T;
}

function save(lead: Lead, indicator: HTMLElement) {
  indicator.textContent = "Saving…";
  const run = async () => {
    const { status, notes } = stateOf(lead.id);
    try {
      await api("/api/status", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ leadId: lead.id, status, notes, lead }),
        keepalive: true,
      });
      indicator.textContent = "Saved";
      indicator.classList.remove("error");
    } catch {
      indicator.textContent = "Not saved. Check your connection and edit again.";
      indicator.classList.add("error");
    }
  };
  queues.set(lead.id, (queues.get(lead.id) ?? Promise.resolve()).then(run));
}

function card(lead: Lead): HTMLElement {
  const node = el("article", `card ${lead.bucket}`);
  const top = el("div", "card-top");
  top.append(el("span", "pill", lead.bucket === "match" ? "Match" : "Needs review"), el("span", "score", `Score ${lead.score}`));
  const company = el("p", "company", `${lead.company} · ${shortLocation(lead.location)}`);
  company.title = lead.location;
  node.append(top, el("h2", "", lead.title), company);
  node.append(el("p", "details", [lead.employment_type, lead.salary, lead.schedule].filter(Boolean).join(" · ")));
  if (lead.reasons) node.append(el("p", "reasons", `Check: ${lead.reasons}`));
  if (lead.summary) node.append(el("p", "excerpt", lead.summary));

  const source = el("p", "source", `Source: ${lead.attribution}`);
  const collected = formatDate(lead.collected_at, false);
  if (collected) source.append(` · Found ${collected}`);
  const url = safeHttpUrl(lead.url);
  if (url) {
    const link = el("a", "", "Open listing");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    source.append(" · ", link);
  }
  node.append(source);

  const indicator = el("span", "saving");
  indicator.setAttribute("aria-live", "polite");

  const select = el("select");
  for (const status of STATUSES) select.append(new Option(status, status));
  select.value = stateOf(lead.id).status;
  const statusLabel = el("label", "", "Status");
  statusLabel.append(select);

  const notes = el("textarea");
  notes.rows = 2;
  notes.maxLength = MAX_NOTES;
  notes.placeholder = "Add a note";
  notes.value = stateOf(lead.id).notes;
  const notesLabel = el("label", "notes", "Notes");
  notesLabel.append(notes);

  let timer: number | undefined;
  const flush = () => {
    window.clearTimeout(timer);
    if (pending.delete(lead.id)) save(lead, indicator);
  };
  select.addEventListener("change", () => {
    states.set(lead.id, { status: select.value as LeadStatus, notes: notes.value });
    pending.set(lead.id, flush);
    flush();
  });
  notes.addEventListener("input", () => {
    states.set(lead.id, { status: select.value as LeadStatus, notes: notes.value });
    indicator.textContent = "Editing…";
    pending.set(lead.id, flush);
    window.clearTimeout(timer);
    timer = window.setTimeout(flush, 800);
  });
  notes.addEventListener("blur", flush);

  const actions = el("div", "actions");
  actions.append(statusLabel, notesLabel, indicator);
  node.append(actions);
  return node;
}

function haystack(lead: Lead): string {
  const text = [lead.title, lead.company, lead.location, lead.attribution, lead.salary, lead.summary, lead.employment_type, stateOf(lead.id).notes]
    .join(" ")
    .toLowerCase();
  return /geospatial|remote sensing/.test(text) ? `${text} gis` : text;
}

function render() {
  for (const flush of [...pending.values()]) flush();
  const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = leads.filter((lead) => {
    if (bucket.value !== "all" && lead.bucket !== bucket.value) return false;
    if (statusFilter.value !== "all" && stateOf(lead.id).status !== statusFilter.value) return false;
    if (sourceFilter.value !== "all" && lead.attribution !== sourceFilter.value) return false;
    if (!words.length) return true;
    const text = haystack(lead);
    return words.every((word) => text.includes(word));
  });
  const rank = (lead: Lead) => (lead.bucket === "match" ? 0 : 1);
  shown.sort((a, b) =>
    sort.value === "score"
      ? b.score - a.score || rank(a) - rank(b)
      : b.collected_at.localeCompare(a.collected_at) || rank(a) - rank(b) || b.score - a.score,
  );
  $("count").textContent = `${shown.length} of ${leads.length} leads`;
  list.replaceChildren(...shown.slice(0, limit).map(card));
  if (!shown.length) {
    list.append(el("p", "empty", leads.length ? "No leads match these filters." : "No leads collected yet."));
  }
  more.hidden = shown.length <= limit;
}

async function start() {
  try {
    const [payload, { saved }] = await Promise.all([
      api<LeadsPayload>("/api/leads"),
      api<{ saved: SavedLead[] }>("/api/status"),
    ]);
    leads = [...payload.leads];
    const known = new Set(leads.map((lead) => lead.id));
    for (const row of saved) {
      states.set(row.lead_id, { status: row.status, notes: row.notes });
      if (!known.has(row.lead_id) && row.snapshot) leads.push(row.snapshot);
    }
    const matches = leads.filter((lead) => lead.bucket === "match").length;
    const updated = formatDate(payload.generated_at, true);
    $("meta").textContent =
      `${updated ? `Updated ${updated} · ` : ""}${matches} ${matches === 1 ? "match" : "matches"} · ${leads.length - matches} need review`;
    for (const status of STATUSES) statusFilter.append(new Option(status, status));
    for (const name of [...new Set(leads.map((lead) => lead.attribution))].sort()) {
      sourceFilter.append(new Option(name, name));
    }
    for (const control of [search, bucket, statusFilter, sourceFilter, sort]) {
      control.addEventListener("input", () => {
        limit = PAGE_SIZE;
        render();
      });
    }
    more.addEventListener("click", () => {
      limit += PAGE_SIZE;
      render();
    });
    window.addEventListener("pagehide", () => {
      for (const flush of [...pending.values()]) flush();
    });
    render();
  } catch {
    $("meta").textContent = "";
    showError("Could not load your leads. Reload the page to try again.");
  }
}

void start();
