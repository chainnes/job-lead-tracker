import {
  CATEGORIES,
  DEFAULT_EXCLUDES,
  DEFAULT_PROFILE,
  type FinderJob,
  type SourceCount,
} from "../shared/finder";

type SearchResponse = {
  jobs: FinderJob[];
  counts: SourceCount[];
  links: { name: string; url: string }[];
  cached: boolean;
  ai: { picks: { id: string; fit: number; why: string }[]; relatedTitles: string[]; skillGaps: string[]; tips: string[]; usedAi: boolean };
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let jobs: FinderJob[] = [];
let fits = new Map<string, { fit: number; why: string }>();

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function excludes(): string[] {
  return $<HTMLInputElement>("exclude").value.split(",").map((item) => item.trim().toLowerCase()).filter(Boolean);
}

function visible(): FinderJob[] {
  const workplace = $<HTMLSelectElement>("workplace").value;
  const region = $<HTMLSelectElement>("region").value;
  const contract = $<HTMLInputElement>("contract").value.trim().toLowerCase();
  const minSalary = Number($<HTMLInputElement>("minSalary").value);
  const currency = $<HTMLSelectElement>("currency").value;
  const posted = $<HTMLSelectElement>("posted").value;
  const source = $<HTMLSelectElement>("source").value;
  const hasSalary = $<HTMLSelectElement>("hasSalary").value;
  const blocked = excludes();
  const shown = jobs.filter((job) => {
    const text = `${job.title} ${job.company} ${job.description}`.toLowerCase();
    if (blocked.some((word) => text.includes(word))) return false;
    if (workplace !== "all" && job.workplace !== workplace) return false;
    if (region === "worldwide" && job.region !== "worldwide" && job.region !== "ph") return false;
    if (region === "apac" && job.region !== "apac" && job.region !== "ph" && job.region !== "worldwide") return false;
    if (region === "ph" && job.region !== "ph" && job.region !== "worldwide" && job.region !== "apac") return false;
    if (contract && !`${job.contract} ${job.title}`.toLowerCase().includes(contract)) return false;
    if (hasSalary === "yes" && !job.salary && job.salaryMin === null) return false;
    if (minSalary > 0) {
      if (job.salaryMin === null || job.salaryMin < minSalary) return false;
      if (job.currency && job.currency !== currency) return false;
    }
    if (posted !== "all" && job.postedAt) {
      const age = (Date.now() - new Date(job.postedAt).getTime()) / 86400000;
      if (Number.isFinite(age) && age > Number(posted)) return false;
    }
    if (source !== "all" && job.source !== source) return false;
    return true;
  });
  const sort = $<HTMLSelectElement>("sort").value;
  shown.sort((a, b) => {
    if (sort === "pay") return (b.salaryMin || 0) - (a.salaryMin || 0);
    if (sort === "date") return (b.postedAt || "").localeCompare(a.postedAt || "");
    return (fits.get(b.id)?.fit || 0) - (fits.get(a.id)?.fit || 0);
  });
  return shown;
}

function openDrawer(job: FinderJob) {
  $("drawerTitle").textContent = job.title;
  $("drawerMeta").textContent = `${job.company} · ${job.source} · ${job.location}`;
  $("drawerBody").textContent = job.description || "No description was provided.";
  const apply = $<HTMLAnchorElement>("drawerApply");
  apply.href = job.url;
  $("drawer").hidden = false;
}

async function save(job: FinderJob, button: HTMLButtonElement) {
  button.disabled = true;
  button.textContent = "Saving…";
  const response = await fetch("/api/finder/save", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ job }),
  });
  button.textContent = response.ok ? "Saved" : "Could not save";
  button.disabled = response.ok;
}

function render() {
  const shown = visible();
  $("count").textContent = `${shown.length} of ${jobs.length} jobs`;
  $("list").replaceChildren(
    ...shown.map((job) => {
      const card = el("article", "card");
      const top = el("div", "card-top");
      top.append(el("span", "pill", job.source), el("span", "score", fits.get(job.id) ? `Fit ${fits.get(job.id)?.fit}/10` : ""));
      card.append(top, el("h2", "", job.title), el("p", "company", `${job.company} · ${job.location} · ${job.workplace}`));
      card.append(el("p", "details", [job.salary || "Salary not listed", job.contract, job.postedAt ? job.postedAt.slice(0, 10) : ""].filter(Boolean).join(" · ")));
      const tags = el("p", "tags");
      for (const tag of job.tags) tags.append(el("span", "tag", tag));
      card.append(tags);
      if (fits.get(job.id)?.why) card.append(el("p", "reasons", fits.get(job.id)?.why || ""));
      const actions = el("div", "filter-actions");
      const details = el("button", "secondary", "View details");
      details.type = "button";
      details.addEventListener("click", () => openDrawer(job));
      const apply = el("a", "", "Apply");
      apply.href = job.url;
      apply.target = "_blank";
      apply.rel = "noopener noreferrer";
      const saveButton = el("button", "secondary", "Save to tracker");
      saveButton.type = "button";
      saveButton.addEventListener("click", () => save(job, saveButton));
      actions.append(details, apply, saveButton);
      card.append(actions);
      return card;
    }),
  );
}

function renderAi(ai: SearchResponse["ai"]) {
  fits = new Map(ai.picks.map((pick) => [pick.id, pick]));
  $("aiPanel").hidden = false;
  $("picks").replaceChildren(
    ...ai.picks.map((pick) => {
      const job = jobs.find((item) => item.id === pick.id);
      return el("p", "", `${pick.fit}/10 · ${job?.title || "Job"} — ${pick.why}`);
    }),
  );
  $("suggestions").replaceChildren(
    el("p", "", `Related titles: ${ai.relatedTitles.join(", ") || "None"}`),
    el("p", "", `Skill gaps: ${ai.skillGaps.join(", ") || "None"}`),
    el("p", "", `Tips: ${ai.tips.join(" ") || "None"}`),
  );
}

async function search() {
  $("error").hidden = true;
  $("status").textContent = "Searching public sources…";
  const query = $<HTMLInputElement>("query").value;
  const category = $<HTMLSelectElement>("category").value;
  const profile = $<HTMLTextAreaElement>("profile").value;
  localStorage.setItem("finder-profile", profile);
  localStorage.setItem("finder-exclude", $<HTMLInputElement>("exclude").value);
  const response = await fetch("/api/finder/search", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query, category, profile }),
  });
  const data = (await response.json()) as SearchResponse & { error?: string };
  if (!response.ok) throw new Error(data.error || "Search failed");
  jobs = data.jobs;
  const source = $<HTMLSelectElement>("source");
  source.replaceChildren(new Option("All sources", "all"), ...[...new Set(jobs.map((job) => job.source))].map((name) => new Option(name, name)));
  $("deeplinks").replaceChildren(
    ...data.links.map((link) => {
      const anchor = el("a", "", `Open this search on ${link.name}`);
      anchor.href = link.url;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      return anchor;
    }),
  );
  $("counts").textContent = data.counts.map((item) => `${item.source}: ${item.status === "ok" ? item.count : item.status}`).join(" · ");
  $("status").textContent = data.cached ? "Showing a cached search from the last few hours." : `${jobs.length} jobs after merging duplicates.`;
  renderAi(data.ai);
  render();
}

function start() {
  const category = $<HTMLSelectElement>("category");
  for (const name of CATEGORIES) category.append(new Option(name, name));
  category.value = "AI & Automation";
  $<HTMLTextAreaElement>("profile").value = localStorage.getItem("finder-profile") || DEFAULT_PROFILE;
  $<HTMLInputElement>("exclude").value = localStorage.getItem("finder-exclude") || DEFAULT_EXCLUDES.join(", ");
  $("searchForm").addEventListener("submit", (event) => {
    event.preventDefault();
    search().catch((error) => {
      $("error").hidden = false;
      $("error").textContent = error instanceof Error ? error.message : "Search failed";
    });
  });
  $("rerank").addEventListener("click", () => {
    search().catch(() => undefined);
  });
  for (const id of ["workplace", "region", "contract", "minSalary", "currency", "posted", "source", "hasSalary", "sort", "exclude"]) {
    $(id).addEventListener("input", render);
  }
  $("closeDrawer").addEventListener("click", () => {
    $("drawer").hidden = true;
  });
}

start();
