/* CSS guard for the Pages sources.
   Two shapes must never come back:
   1. A class attribute token containing a dot (class="pg pg-x.en"):
      one dotted token never matches the compound selector it was
      written for, and the page's whole design silently dies.
   2. A .pg-*.en compound selector in a page <style> block: its
      specificity is +0,1,0 over the Japanese .pg-* form, so rules
      that are dormant in Japanese can fire in English only.
   The family's English wrappers use the suffix form (pg-x-en),
   whose specificity equals the Japanese form by construction.
   Run: node <this file>   (scans docs/ from the repo root) */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const docsDir = new URL("./docs/", `file://${process.cwd()}/`);
const root = docsDir.pathname;
const files = [];
(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === "dist") continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".md")) files.push(p);
  }
})(root);

const problems = [];
for (const f of files) {
  const rel = f.slice(root.length);
  let src = readFileSync(f, "utf8");
  // Documentation shows markup inside fenced code blocks; that text
  // is rendered as code, never as DOM, so it is out of scope.
  src = src.replace(/^(```|~~~)[\s\S]*?^\1/gm, "");
  for (const m of src.matchAll(/(?<![:\w-])class="([^"]*)"/g)) {
    for (const tok of m[1].split(/\s+/)) {
      if (tok.includes("."))
        problems.push(`${rel}: class token "${tok}" contains a dot`);
    }
  }
  for (const m of src.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
    for (const s of m[1].matchAll(/\.pg-[A-Za-z0-9_-]+\.en(?![A-Za-z0-9_-])/g))
      problems.push(`${rel}: compound selector "${s[0]}" in page styles`);
  }
}
if (problems.length) {
  console.error("css-guard: FAILED");
  for (const p of problems) console.error("  " + p);
  process.exit(1);
}
console.log(`css-guard: ${files.length} pages clean`);
