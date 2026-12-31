import { CATEGORIES, DEFAULT_EXCLUDES, DEFAULT_PROFILE, type FinderJob, type SourceCount } from "../shared/finder";
import { SHEET_COLUMNS, fileStem, scoreJob, toCsv, todayStamp, type Profile, type SheetRow } from "../shared/sheet";
import { readCv } from "./cv";
import { buildXlsx } from "./xlsx";

type SearchResponse = {
  jobs: FinderJob[];
  counts: SourceCount[];
  links: { name: string; url: string }[];
  cached: boolean;
  ai: { picks: { id: string; fit: number; why: string }[]; relatedTitles: string[]; skillGaps: string[]; tips: string[] };
};

type Tracked = {
  id: string;
  job: FinderJob;
  row: SheetRow;
  status: string;
  notes: string;
  appliedOn: string;
  history: { at: string; status: string }[];
};

const STATUSES = ["Saved", "Applied", "Interview", "Offer", "Rejected", "Closed"];
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let jobs: FinderJob[] = [];
let rows: SheetRow[] = [];
let view: "table" | "cards" = window.matchMedia("(min-width: 720px)").matches ? "table" : "cards";
let sortColumn = "";
let sortDir = 1;
let tracked: Tracked[] = loadTracked();

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function profile(): Profile {
  return {
    cvText: $<HTMLTextAreaElement>("cvText").value,
    roles: $<HTMLInputElement>("roles").value,
    location: $<HTMLInputElement>("location").value,
    timezone: $<HTMLInputElement>("location").value,
    currency: $<HTMLSelectElement>("payCurrency").value,
    workType: $<HTMLInputElement>("workType").value,
  };
}

function loadTracked(): Tracked[] {
  try {
    return JSON.parse(localStorage.getItem("job-assistant-tracker") || "[]") as Tracked[];
  } catch {
    return [];
  }
}

function saveTracked() {
  localStorage.setItem("job-assistant-tracker", JSON.stringify(tracked));
}

function showStep(step: string) {
  for (const panel of document.querySelectorAll<HTMLElement>("[data-panel]")) panel.hidden = panel.dataset.panel !== step;
  for (const button of document.querySelectorAll<HTMLButtonElement>("#steps button")) button.classList.toggle("active", button.dataset.step === step);
}

function excludes(): string[] {
  return $<HTMLInputElement>("exclude").value.split(",").map((item) => item.trim().toLowerCase()).filter(Boolean);
}

function visibleJobs(): FinderJob[] {
  const workplace = $<HTMLSelectElement>("workplace").value;
  const region = $<HTMLSelectElement>("region").value;
  const contract = $<HTMLInputElement>("contract").value.trim().toLowerCase();
  const minSalary = Number($<HTMLInputElement>("minSalary").value);
  const currency = $<HTMLSelectElement>("currency").value;
  const posted = $<HTMLSelectElement>("posted").value;
  const source = $<HTMLSelectElement>("source").value;
  const hasSalary = $<HTMLSelectElement>("hasSalary").value;
  const blocked = excludes();
  return jobs.filter((job) => {
    const text = `${job.title} ${job.company} ${job.description}`.toLowerCase();
    if (blocked.some((word) => text.includes(word))) return false;
    if (workplace !== "all" && job.workplace !== workplace) return false;
    if (region === "worldwide" && job.region !== "worldwide" && job.region !== "ph") return false;
    if (region === "apac" && !["apac", "ph", "worldwide"].includes(job.region)) return false;
    if (region === "ph" && !["ph", "worldwide", "apac"].includes(job.region)) return false;
    if (contract && !`${job.contract} ${job.title}`.toLowerCase().includes(contract)) return false;
    if (hasSalary === "yes" && !job.salary && job.salaryMin === null) return false;
    if (minSalary > 0 && (job.salaryMin === null || job.salaryMin < minSalary || (job.currency && job.currency !== currency))) return false;
    if (posted !== "all" && job.postedAt) {
      const age = (Date.now() - new Date(job.postedAt).getTime()) / 86400000;
      if (Number.isFinite(age) && age > Number(posted)) return false;
    }
    if (source !== "all" && job.source !== source) return false;
    return true;
  });
}

function visibleRows(): SheetRow[] {
  const ids = new Set(visibleJobs().map((job) => job.id));
  const shown = rows.filter((row) => ids.has(rowId(row)));
  const sort = $<HTMLSelectElement>("sort").value;
  shown.sort((a, b) => {
    if (sortColumn) return sortDir * String(a[sortColumn as keyof SheetRow]).localeCompare(String(b[sortColumn as keyof SheetRow]), undefined, { numeric: true });
    if (sort === "pay") return b.Pay.localeCompare(a.Pay, undefined, { numeric: true });
    if (sort === "date") return b["Posted Date"].localeCompare(a["Posted Date"]);
    return Number(b["Fit Score"]) - Number(a["Fit Score"]);
  });
  shown.forEach((row, index) => {
    row.Rank = String(index + 1);
  });
  return shown;
}

function rowId(row: SheetRow): string {
  return jobs.find((job) => job.url === row.Link)?.id || row.Link;
}

function download(blob: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

function renderTable(shown: SheetRow[]) {
  const head = $("sheet").querySelector("thead");
  const body = $("sheet").querySelector("tbody");
  if (!head || !body) return;
  const header = el("tr");
  for (const column of SHEET_COLUMNS) {
    const cell = el("th", "", column);
    cell.addEventListener("click", () => {
      sortDir = sortColumn === column ? -sortDir : 1;
      sortColumn = column;
      render();
    });
    header.append(cell);
  }
  head.replaceChildren(header);
  body.replaceChildren(
    ...shown.map((row) => {
      const tr = el("tr");
      for (const column of SHEET_COLUMNS) {
        const td = el("td");
        if ((column === "Link" || column === "How to Apply") && row[column].startsWith("http")) {
          const link = el("a", "", "Open");
          link.href = row[column];
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          td.append(link);
        } else td.textContent = row[column];
        tr.append(td);
      }
      return tr;
    }),
  );
}

function renderCards(shown: FinderJob[]) {
  $("list").replaceChildren(
    ...shown.map((job) => {
      const card = el("article", "card");
      const row = rows.find((item) => item.Link === job.url);
      card.append(el("h2", "", job.title), el("p", "company", `${job.company} · ${job.source}`));
      card.append(el("p", "details", `Fit ${row?.["Fit Score"] || ""} · ${row?.["Fit Reason"] || ""}`));
      const actions = el("div", "filter-actions");
      const details = el("button", "secondary", "View details");
      details.type = "button";
      details.addEventListener("click", () => {
        $("drawerTitle").textContent = job.title;
        $("drawerMeta").textContent = `${job.company} · ${job.location}`;
        $("drawerBody").textContent = job.description || "No description was provided.";
        $<HTMLAnchorElement>("drawerApply").href = job.url;
        $("drawer").hidden = false;
      });
      const apply = el("a", "", "Apply");
      apply.href = job.url;
      apply.target = "_blank";
      apply.rel = "noopener noreferrer";
      const save = el("button", "secondary", "Save");
      save.type = "button";
      save.addEventListener("click", () => remember(job, "Saved"));
      actions.append(details, apply, save);
      card.append(actions);
      return card;
    }),
  );
}

function remember(job: FinderJob, status: string) {
  const existing = tracked.find((item) => item.id === job.id);
  const row = rows.find((item) => item.Link === job.url) || scoreJob(job, profile(), todayStamp());
  if (existing) {
    existing.status = status;
    existing.history.push({ at: new Date().toISOString(), status });
    if (status === "Applied") existing.appliedOn = todayStamp();
  } else {
    tracked.push({
      id: job.id,
      job,
      row,
      status,
      notes: "",
      appliedOn: status === "Applied" ? todayStamp() : "",
      history: [{ at: new Date().toISOString(), status }],
    });
  }
  row.Status = status;
  if (status === "Applied") row.Applied = todayStamp();
  saveTracked();
  renderBoard();
  renderFollow();
}

function render() {
  const shownRows = visibleRows();
  const shownJobs = visibleJobs();
  $("count").textContent = jobs.length ? `${shownRows.length} of ${jobs.length} jobs` : "";
  $("resultTools").hidden = !jobs.length;
  $("sheetWrap").hidden = view !== "table" || !jobs.length;
  $("list").hidden = view !== "cards";
  if (view === "table") renderTable(shownRows);
  else renderCards(shownJobs);
  renderMatch();
  fillJobSelects();
}

function renderMatch() {
  $("matchList").replaceChildren(
    ...visibleRows().slice(0, 20).map((row) => el("p", "", `${row["Fit Score"]}/10 · ${row.Title} · ${row["Fit Reason"]} ${row["Long Shot"] === "Yes" ? row["Long Shot Reason"] : ""}`)),
  );
}

function fillJobSelects() {
  for (const id of ["applyJob", "prepJob"]) {
    const select = $<HTMLSelectElement>(id);
    const current = select.value;
    select.replaceChildren(...jobs.map((job) => new Option(`${job.title} · ${job.company}`, job.id)));
    if (current) select.value = current;
  }
}

function renderBoard() {
  $("board").replaceChildren(
    ...STATUSES.map((status) => {
      const column = el("section", "board-col");
      column.append(el("h3", "", status));
      for (const item of tracked.filter((entry) => entry.status === status)) {
        const card = el("article", "card");
        card.append(el("strong", "", item.job.title), el("p", "meta", item.job.company));
        const notes = el("textarea");
        notes.value = item.notes;
        notes.addEventListener("change", () => {
          item.notes = notes.value;
          saveTracked();
        });
        const select = el("select");
        for (const name of STATUSES) select.append(new Option(name, name));
        select.value = item.status;
        select.addEventListener("change", () => remember(item.job, select.value));
        card.append(notes, select, el("p", "meta", item.history.map((entry) => entry.status).join(" → ")));
        column.append(card);
      }
      return column;
    }),
  );
}

function renderFollow() {
  const due = tracked.filter((item) => item.status === "Applied" && item.appliedOn && (Date.now() - new Date(item.appliedOn).getTime()) / 86400000 >= 7);
  $("followList").replaceChildren(
    ...(due.length ? due : []).map((item) => {
      const box = el("article", "card");
      const draft = `Hello,\n\nI applied for ${item.job.title} on ${item.appliedOn}. I am still interested and glad to share any extra detail.\n\nThank you.`;
      box.append(el("h3", "", item.job.title), el("p", "", `Follow up is due. Applied ${item.appliedOn}.`), el("pre", "", draft));
      const copy = el("button", "secondary", "Copy draft");
      copy.type = "button";
      copy.addEventListener("click", () => navigator.clipboard.writeText(draft));
      const ics = el("button", "secondary", "Download calendar reminder");
      ics.type = "button";
      ics.addEventListener("click", () => {
        const stamp = item.appliedOn.replace(/-/g, "");
        const body = `BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nSUMMARY:Follow up on ${item.job.title}\nDTSTART;VALUE=DATE:${stamp}\nEND:VEVENT\nEND:VCALENDAR\n`;
        download(new Blob([body], { type: "text/calendar" }), `follow-up-${item.appliedOn}.ics`);
      });
      box.append(copy, ics);
      return box;
    }),
  );
  if (!due.length) $("followList").append(el("p", "meta", "No follow-ups are due. A reminder appears 7 days after you mark a job applied."));
}

async function search() {
  $("error").hidden = true;
  $("status").textContent = "Searching public sources…";
  const response = await fetch("/api/finder/search", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query: $<HTMLInputElement>("query").value, category: $<HTMLSelectElement>("category").value, profile: `${profile().roles}\n${profile().cvText}` }),
  });
  const data = (await response.json()) as SearchResponse & { error?: string };
  if (!response.ok) throw new Error(data.error || "Search failed");
  jobs = data.jobs;
  const found = todayStamp();
  rows = jobs.map((job) => scoreJob(job, profile(), found));
  for (const pick of data.ai.picks) {
    const job = jobs.find((item) => item.id === pick.id);
    const row = rows.find((item) => item.Link === job?.url);
    if (row) {
      row["Fit Score"] = String(pick.fit);
      row["Fit Reason"] = pick.why;
    }
  }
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
  render();
}

async function ask(path: string, body: unknown): Promise<Record<string, string>> {
  const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return (await response.json()) as Record<string, string>;
}

function start() {
  const saved = JSON.parse(localStorage.getItem("job-assistant-profile") || "null") as Profile | null;
  $<HTMLTextAreaElement>("cvText").value = saved?.cvText || DEFAULT_PROFILE;
  $<HTMLInputElement>("roles").value = saved?.roles || "AI automation engineer";
  $<HTMLInputElement>("location").value = saved?.location || "Philippines, Asia/Manila";
  $<HTMLInputElement>("workType").value = saved?.workType || "Remote contract or part-time";
  if (saved?.currency) $<HTMLSelectElement>("payCurrency").value = saved.currency;
  $<HTMLInputElement>("exclude").value = localStorage.getItem("finder-exclude") || DEFAULT_EXCLUDES.join(", ");
  const category = $<HTMLSelectElement>("category");
  for (const name of CATEGORIES) category.append(new Option(name, name));
  category.value = "AI & Automation";
  showStep("profile");
  for (const button of document.querySelectorAll<HTMLButtonElement>("#steps button")) {
    button.addEventListener("click", () => showStep(button.dataset.step || "profile"));
  }
  $("saveProfile").addEventListener("click", () => {
    localStorage.setItem("job-assistant-profile", JSON.stringify(profile()));
    $("profileStatus").textContent = "Saved on this device only.";
  });
  $("cvFile").addEventListener("change", async () => {
    const file = $<HTMLInputElement>("cvFile").files?.[0];
    if (!file) return;
    try {
      $<HTMLTextAreaElement>("cvText").value = await readCv(file);
      $("profileStatus").textContent = "CV text loaded. It stays in this browser.";
    } catch (error) {
      $("profileStatus").textContent = error instanceof Error ? error.message : "Could not read that file.";
    }
  });
  $("searchForm").addEventListener("submit", (event) => {
    event.preventDefault();
    search().catch((error) => {
      $("error").hidden = false;
      $("error").textContent = error instanceof Error ? error.message : "Search failed";
    });
  });
  for (const id of ["workplace", "region", "contract", "minSalary", "currency", "posted", "source", "hasSalary", "sort", "exclude"]) {
    $(id).addEventListener("input", render);
  }
  $("viewTable").addEventListener("click", () => {
    view = "table";
    render();
  });
  $("viewCards").addEventListener("click", () => {
    view = "cards";
    render();
  });
  $("downloadCsv").addEventListener("click", () => download(new Blob([toCsv(visibleRows())], { type: "text/csv;charset=utf-8" }), `${fileStem($<HTMLInputElement>("query").value)}.csv`));
  $("downloadXlsx").addEventListener("click", () => download(buildXlsx(visibleRows()), `${fileStem($<HTMLInputElement>("query").value)}.xlsx`));
  $("makeKit").addEventListener("click", async () => {
    const job = jobs.find((item) => item.id === $<HTMLSelectElement>("applyJob").value);
    if (!job) return;
    const kit = await ask("/api/assistant/kit", { profile: profile(), job });
    const box = $("kit");
    box.replaceChildren(el("pre", "", kit.cover || ""), el("p", "", kit.bullets || ""), el("p", "", kit.answers || ""));
    const apply = el("a", "", "Apply now");
    apply.href = job.url;
    apply.target = "_blank";
    apply.rel = "noopener noreferrer";
    const mark = el("button", "", "Mark applied");
    mark.type = "button";
    mark.addEventListener("click", () => remember(job, "Applied"));
    box.append(apply, mark);
  });
  $("makePrep").addEventListener("click", async () => {
    const job = jobs.find((item) => item.id === $<HTMLSelectElement>("prepJob").value);
    if (!job) return;
    const prep = await ask("/api/assistant/prep", { profile: profile(), job });
    $("prep").textContent = prep.prepare || "";
  });
  $("mockFeedback").addEventListener("click", async () => {
    const job = jobs.find((item) => item.id === $<HTMLSelectElement>("prepJob").value);
    const result = await ask("/api/assistant/interview", { profile: profile(), job, answer: $<HTMLTextAreaElement>("mockAnswer").value });
    $("feedback").textContent = result.feedback || "";
  });
  $("subscribe").addEventListener("click", async () => {
    const response = await fetch("/api/alerts/subscribe", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: $<HTMLInputElement>("alertEmail").value,
        frequency: $<HTMLSelectElement>("alertFrequency").value,
        timezone: $<HTMLInputElement>("alertTimezone").value,
        query: $<HTMLInputElement>("query").value,
        category: $<HTMLSelectElement>("category").value,
      }),
    });
    const data = (await response.json()) as { message?: string; error?: string };
    $("alertStatus").textContent = data.message || data.error || "Could not subscribe.";
  });
  $("exportJson").addEventListener("click", () => download(new Blob([JSON.stringify({ profile: profile(), tracked }, null, 2)], { type: "application/json" }), "job-assistant-backup.json"));
  $("exportTrackCsv").addEventListener("click", () => download(new Blob([toCsv(tracked.map((item) => item.row))], { type: "text/csv;charset=utf-8" }), "tracked-jobs.csv"));
  $("exportTrackXlsx").addEventListener("click", () => download(buildXlsx(tracked.map((item) => item.row)), "tracked-jobs.xlsx"));
  $("importJson").addEventListener("change", async () => {
    const file = $<HTMLInputElement>("importJson").files?.[0];
    if (!file) return;
    const data = JSON.parse(await file.text()) as { tracked?: Tracked[] };
    if (Array.isArray(data.tracked)) {
      tracked = data.tracked;
      saveTracked();
      renderBoard();
    }
  });
  $("closeDrawer").addEventListener("click", () => {
    $("drawer").hidden = true;
  });
  renderBoard();
  renderFollow();
}

start();
