type AiBinding = { run: (model: string, input: Record<string, unknown>) => Promise<unknown> };

export async function askAi(ai: AiBinding | undefined, prompt: string): Promise<string | null> {
  if (!ai) return null;
  try {
    const raw = await ai.run("@cf/zai-org/glm-4.7-flash", {
      messages: [
        {
          role: "system",
          content: "Write plainly. Do not use the words leverage, passionate, or excited. Do not use em dashes.",
        },
        { role: "user", content: prompt.slice(0, 6000) },
      ],
    });
    if (typeof raw === "string") return raw.trim();
    const response = (raw as { response?: unknown }).response;
    if (typeof response === "string") return response.trim();
    return null;
  } catch (error) {
    console.log(JSON.stringify({ message: "workers ai failed", error: error instanceof Error ? error.message : "unknown" }));
    return null;
  }
}

export function keywordKit(title: string, profile: string): { cover: string; bullets: string[]; answers: string[]; prepare: string } {
  return {
    cover: `Hello,\n\nI am applying for ${title}. My recent work covers the tools in this posting, and I can start with a short paid trial if that helps.\n\nThank you.`,
    bullets: ["Move the closest matching project to the top of the CV.", "Name the tools from the posting that you have already used."],
    answers: ["I can work the hours listed, or confirm the overlap before starting.", "My notice period is short and I can share recent work samples."],
    prepare: `Brush up on the tools named for ${title}. Show one project with the same outcome. Practice: how would you deliver the first two weeks of this role? Profile note: ${profile.slice(0, 80)}`,
  };
}
