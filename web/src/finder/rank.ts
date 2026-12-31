import type { FinderJob } from "../../shared/finder";

export type AiPick = { id: string; fit: number; why: string };
export type AiResult = {
  picks: AiPick[];
  relatedTitles: string[];
  skillGaps: string[];
  tips: string[];
  usedAi: boolean;
};

type AiBinding = { run: (model: string, input: Record<string, unknown>) => Promise<unknown> };

function rulePicks(jobs: FinderJob[], profile: string): AiResult {
  const words = profile.toLowerCase().split(/[^a-z0-9+]+/).filter((word) => word.length > 3);
  const scored = jobs
    .map((job) => {
      const text = `${job.title} ${job.description} ${job.tags.join(" ")}`.toLowerCase();
      const hits = words.filter((word) => text.includes(word)).length;
      return { job, hits };
    })
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 5);
  return {
    usedAi: false,
    picks: scored.map(({ job, hits }) => ({
      id: job.id,
      fit: Math.max(1, Math.min(10, 4 + hits)),
      why: hits ? "Matches skills and preferences in your profile." : "Closest available match from this search.",
    })),
    relatedTitles: ["AI Automation Engineer", "Workflow Automation Specialist", "AI Implementation Specialist"],
    skillGaps: ["Confirm the posting's schedule and pay before applying."],
    tips: ["Apply to the highest fit roles first.", "Open the original listing and check that the Philippines can apply."],
  };
}

export async function rankJobs(jobs: FinderJob[], profile: string, ai?: AiBinding): Promise<AiResult> {
  const fallback = rulePicks(jobs, profile);
  if (!ai || !jobs.length) return fallback;
  const catalog = jobs.slice(0, 25).map((job) => ({
    id: job.id,
    title: job.title,
    company: job.company,
    location: job.location,
    salary: job.salary,
    contract: job.contract,
  }));
  const allowed = new Set(catalog.map((job) => job.id));
  try {
    const raw = await ai.run("@cf/zai-org/glm-4.7-flash", {
      messages: [
        {
          role: "system",
          content:
            "Rank only the jobs provided. Return JSON with picks (id, fit 1-10, why one sentence), relatedTitles, skillGaps, tips. Never invent a job id.",
        },
        { role: "user", content: JSON.stringify({ profile: profile.slice(0, 1500), jobs: catalog }) },
      ],
      response_format: { type: "json_object" },
    });
    const text = typeof raw === "string" ? raw : JSON.stringify((raw as { response?: unknown }).response ?? raw);
    const parsed = JSON.parse(text.replace(/^```json|```$/g, "").trim()) as Partial<AiResult>;
    const picks = (parsed.picks || [])
      .filter((pick) => pick && allowed.has(pick.id))
      .slice(0, 5)
      .map((pick) => ({
        id: pick.id,
        fit: Math.max(1, Math.min(10, Number(pick.fit) || 1)),
        why: String(pick.why || "").slice(0, 180),
      }));
    if (!picks.length) return fallback;
    return {
      usedAi: true,
      picks,
      relatedTitles: (parsed.relatedTitles || []).map(String).slice(0, 5),
      skillGaps: (parsed.skillGaps || []).map(String).slice(0, 5),
      tips: (parsed.tips || []).map(String).slice(0, 5),
    };
  } catch {
    return fallback;
  }
}
