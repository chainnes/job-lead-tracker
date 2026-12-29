import { readFile } from "node:fs/promises";
import path from "node:path";
import type { LeadsFile } from "@/lib/leadTypes";

export async function loadLeads(): Promise<LeadsFile> {
  const filePath = path.join(process.cwd(), "data", "leads.json");
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw) as LeadsFile;
  } catch {
    return { generated_at: null, emailed: false, matches: [], review: [], sources: [] };
  }
}
