import {
  MAX_NOTES,
  STATUSES,
  normalizeStatus,
  safeHttpUrl,
  type Lead,
  type LeadStatus,
  type LeadsPayload,
  type SavedLead,
} from "../shared/leads";

type State = { status: LeadStatus; notes: string; hasNotes: boolean };
type Filters = Record<string, string>;

const PAGE_SIZE = 30;
const FILTER_IDS = [
  "q", "category", "contract", "eligibility", "shift", "pay", "minPay", "payUnit",
  "posted", "closing", "minScore", "status", "source", "bucket", "sort",
];
const FALLBACK_DEFAULTS: Filters = {
  contract: "contract,part_time,freelance",
  eligibility: "ph,worldwide",
  shift: "morning,async",
  pay: "dollar_or_unstated",
  minScore: "40",
  sort: "score",
};
const CATEGORY_LABELS: Record<string, string> = {
  ai_automation: "AI automation",
  ai_agents: "AI agents and LLMs",
  ai_implementation: "AI implementation",
  other: "Other",
};
const DOLLAR = new Set(["USD", "AUD", "CAD", "NZD", "SGD", "HKD", "BND", "FJD", "TWD"]);

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const control = (id: string) => $<HTMLInputElement | HTMLSelectElement>(id);
const list = $<HTMLElement>("list");
const more = $<HTMLButtonElement>("more");
const errorBox = $<HTMLElement>("error");

let leads: Lead[] = [];
let defaults: Filters = { ...FALLBACK_DEFAULTS };
let canEdit = false;
const states = new Map<string, State>();
const queues = new Map<string, Promise<void>>();
const pending = new Map<string, () => void>();
let limit = PAGE_SIZE;

const stateOf = (id: string): State => states.get(id) ?? { status: "New", notes: "", hasNotes: false };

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
  if (response.status === 401) throw new Error("Sign in to change status or notes.");
  if (response.status === 429) throw new Error("Too many saves. Wait a minute and try again.");
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return (await response.json()) as T;
}

// ---- Filters and the URL -------------------------------------------------

function readFilters(): Filters {
  const params = new URLSearchParams(window.location.search);
  const useDefaults = ![...params.keys()].some((key) => FILTER_IDS.includes(key));
  const values: Filters = {};
  for (const id of FILTER_IDS) {
    const fallback = id === "payUnit" ? "hour" : id === "sort" ? "score" : ["q", "minPay", "minScore"].includes(id) ? "" : "all";
    values[id] = params.get(id) ?? (useDefaults ? defaults[id] ?? fallback : fallback);
  }
  return values;
}

function applyFilters(values: Filters) {
  for (const id of FILTER_IDS) {
    const node = control(id);
    node.value = values[id];
    if (node.value !== values[id] && node instanceof HTMLSelectElement) node.value = node.options[0]?.value ?? "";
  }
}

function writeUrl() {
  const params = new URLSearchParams();
  for (const id of FILTER_IDS) {
    const value = control(id).value;
    if (value && !(id === "payUnit" && value === "hour")) params.set(id, value);
  }
  const query = params.toString();
  window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname);
}

function daysSince(value: string | null): number | null {
  const time = new Date(value ?? "").getTime();
  return Number.isNaN(time) ? null : (Date.now() - time) / 86_400_000;
}

function matches(lead: Lead, f: Filters): boolean {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length) {
    const text = [lead.title, lead.company, lead.location, lead.summary, lead.salary, lead.employment_type].join(" ").toLowerCase();
    if (!words.every((word) => text.includes(word))) return false;
  }
  if (f.category !== "all" && lead.category !== f.category) return false;
  if (f.contract !== "all" && !f.contract.split(",").includes(lead.contract_type)) return false;
  if (f.eligibility !== "all" && !f.eligibility.split(",").includes(lead.eligibility)) return false;
  if (f.shift !== "all" && !f.shift.split(",").includes(lead.schedule_kind)) return false;
  const stated = Boolean(lead.pay_currency) || (lead.salary && lead.salary !== "Salary not listed");
  if (f.pay === "stated" && !stated) return false;
  if (f.pay === "dollar_or_unstated" && stated && !DOLLAR.has(lead.pay_currency)) return false;
  const minPay = Number(f.minPay);
  if (f.minPay && minPay > 0) {
    const value = f.payUnit === "month" ? lead.pay_monthly_usd : lead.pay_hourly_usd;
    if (value === null || value < minPay) return false;
  }
  if (f.posted !== "all") {
    const age = daysSince(lead.posted_at ?? lead.collected_at);
    if (age === null || age > Number(f.posted)) return false;
  }
  if (f.closing !== "all") {
    const left = daysSince(lead.closes_at);
    const soon = left !== null && left >= -3 && left <= 0;
    if (f.closing === "soon" && !soon) return false;
    if (f.closing === "open" && soon) return false;
  }
  if (f.minScore && lead.score < Number(f.minScore)) return false;
  if (f.status !== "all" && stateOf(lead.id).status !== f.status) return false;
  if (f.source !== "all" && lead.attribution !== f.source) return false;
  if (f.bucket !== "all" && lead.bucket !== f.bucket) return false;
  return true;
}

// ---- Saving --------------------------------------------------------------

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
    } catch (error) {
      indicator.textContent = error instanceof Error ? error.message : "Not saved.";
      indicator.classList.add("error");
    }
  };
  queues.set(lead.id, (queues.get(lead.id) ?? Promise.resolve()).then(run));
}

// ---- Cards ---------------------------------------------------------------

function card(lead: Lead): HTMLElement {
  const node = el("article", `card ${lead.bucket}`);
  const top = el("div", "card-top");
  top.append(
    el("span", "pill", lead.bucket === "match" ? "Match" : "Needs review"),
    el("span", "score", `Fit ${lead.score} · Hire speed ${lead.hire_speed}`),
  );
  const company = el("p", "company", `${lead.company} · ${shortLocation(lead.location)}`);
  company.title = lead.location;
  node.append(top, el("h2", "", lead.title), company);
  node.append(el("p", "details", [lead.employment_type, lead.salary, lead.schedule].filter(Boolean).join(" · ")));
  const tags = el("p", "tags");
  for (const tag of [CATEGORY_LABELS[lead.category] ?? "Other", lead.contract_type.replace("_", "-"), lead.eligibility === "ph" ? "Philippines named" : lead.eligibility]) {
    tags.append(el("span", "tag", tag));
  }
  node.append(tags);
  if (lead.reasons) node.append(el("p", "reasons", `Check: ${lead.reasons}`));
  if (lead.summary) node.append(el("p", "excerpt", lead.summary));

  const source = el("p", "source", `Source: ${lead.attribution}`);
  const posted = formatDate(lead.posted_at ?? lead.collected_at, false);
  if (posted) source.append(` · Posted ${posted}`);
  const closes = formatDate(lead.closes_at, false);
  if (closes) source.append(` · Closes ${closes}`);
  const url = safeHttpUrl(lead.url);
  if (url) {
    const link = el("a", "", "Open listing");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    source.append(" · ", link);
  }
  node.append(source);

  const state = stateOf(lead.id);
  if (!canEdit) {
    const line = el("p", "status-line", `Status: ${state.status}`);
    if (state.hasNotes) line.append(" · Private note hidden");
    node.append(line);
    return node;
  }

  const indicator = el("span", "saving");
  indicator.setAttribute("aria-live", "polite");
  const select = el("select");
  for (const status of STATUSES) select.append(new Option(status, status));
  select.value = state.status;
  const statusLabel = el("label", "", "Status");
  statusLabel.append(select);

  const notes = el("textarea");
  notes.rows = 2;
  notes.maxLength = MAX_NOTES;
  notes.placeholder = "Add a private note";
  notes.value = state.notes;
  const notesLabel = el("label", "notes", "Notes");
  notesLabel.append(notes);

  let timer: number | undefined;
  const flush = () => {
    window.clearTimeout(timer);
    if (pending.delete(lead.id)) save(lead, indicator);
  };
  select.addEventListener("change", () => {
    states.set(lead.id, { ...stateOf(lead.id), status: select.value as LeadStatus });
    pending.set(lead.id, flush);
    flush();
  });
  notes.addEventListener("input", () => {
    states.set(lead.id, { ...stateOf(lead.id), notes: notes.value });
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

function render() {
  for (const flush of [...pending.values()]) flush();
  const f = Object.fromEntries(FILTER_IDS.map((id) => [id, control(id).value])) as Filters;
  const shown = leads.filter((lead) => matches(lead, f));
  const rank = (lead: Lead) => (lead.bucket === "match" ? 0 : 1);
  shown.sort((a, b) => {
    if (f.sort === "speed") return b.hire_speed - a.hire_speed || b.score - a.score;
    if (f.sort === "newest") {
      return (b.posted_at ?? b.collected_at).localeCompare(a.posted_at ?? a.collected_at) || b.score - a.score;
    }
    return b.score - a.score || rank(a) - rank(b);
  });
  $("count").textContent = `${shown.length} of ${leads.length} leads`;
  list.replaceChildren(...shown.slice(0, limit).map(card));
  if (!shown.length) {
    list.append(el("p", "empty", leads.length ? "No leads match these filters." : "No leads collected yet."));
  }
  more.hidden = shown.length <= limit;
}

async function start() {
  try {
    const [payload, { saved }, session] = await Promise.all([
      api<LeadsPayload>("/api/leads"),
      api<{ saved: SavedLead[] }>("/api/status"),
      api<{ authEnabled: boolean; canEdit: boolean; signedIn: boolean }>("/api/session"),
    ]);
    canEdit = session.canEdit;
    defaults = { ...FALLBACK_DEFAULTS, ...(payload.defaults ?? {}) };
    leads = [...payload.leads];
    const known = new Set(leads.map((lead) => lead.id));
    for (const row of saved) {
      states.set(row.lead_id, {
        status: normalizeStatus(row.status),
        notes: row.notes,
        hasNotes: Boolean((row as SavedLead & { has_notes?: boolean }).has_notes),
      });
      if (!known.has(row.lead_id) && row.snapshot) leads.push(row.snapshot);
    }
    if (session.authEnabled) {
      const links = $("authLinks");
      if (session.signedIn) {
        const form = el("form");
        form.method = "post";
        form.action = "/logout";
        const button = el("button", "secondary", "Sign out");
        button.type = "submit";
        form.append(button);
        links.append(form);
      } else {
        const link = el("a", "", "Sign in to edit");
        link.href = "/login-page";
        links.append(link);
      }
    }
    const matchesCount = leads.filter((lead) => lead.bucket === "match").length;
    const updated = formatDate(payload.generated_at, true);
    $("meta").textContent =
      `${updated ? `Updated ${updated} · ` : ""}${matchesCount} ${matchesCount === 1 ? "match" : "matches"} · ${leads.length - matchesCount} need review`;
    for (const status of STATUSES) $<HTMLSelectElement>("status").append(new Option(status, status));
    for (const name of [...new Set(leads.map((lead) => lead.attribution))].sort()) {
      $<HTMLSelectElement>("source").append(new Option(name, name));
    }
    applyFilters(readFilters());
    writeUrl();
    for (const id of FILTER_IDS) {
      control(id).addEventListener("input", () => {
        limit = PAGE_SIZE;
        writeUrl();
        render();
      });
    }
    $("reset").addEventListener("click", () => {
      window.history.replaceState(null, "", window.location.pathname);
      applyFilters(readFilters());
      writeUrl();
      render();
    });
    $("copy").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(window.location.href);
        $("copy").textContent = "Link copied";
      } catch {
        $("copy").textContent = "Copy the address bar";
      }
    });
    window.addEventListener("popstate", () => {
      applyFilters(readFilters());
      render();
    });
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
    showError("Could not load leads. Reload the page to try again.");
  }
}

void start();
