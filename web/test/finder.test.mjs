import assert from "node:assert/strict";
import { test } from "node:test";
import { dedupeKey, deepLinks, stripHtml } from "../shared/finder.ts";

test("dedupe ignores tracking parameters and matches title plus company", () => {
  const a = dedupeKey({ url: "https://www.example.com/jobs/1?utm_source=x", title: "AI Engineer", company: "Acme" });
  const b = dedupeKey({ url: "https://example.com/jobs/1", title: "AI Engineer", company: "Acme" });
  assert.equal(a, b);
});

test("descriptions are stripped of markup", () => {
  assert.equal(stripHtml("<p>Hello <script>alert(1)</script>world</p>"), "Hello world");
});

test("restricted sites get search links instead of scraped results", () => {
  const links = deepLinks("AI automation");
  assert.equal(links.length, 5);
  assert.ok(links.every((link) => link.url.startsWith("https://")));
  assert.ok(links.some((link) => link.name === "LinkedIn" && link.url.includes("AI%20automation")));
});
