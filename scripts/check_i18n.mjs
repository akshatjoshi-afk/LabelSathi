import fs from "node:fs";
import path from "node:path";

// Accept an explicit path argument so it works from any cwd.
// Usage: node scripts/check_i18n.mjs [src-dir]
// Default: <repo-root>/frontend/src
const _scriptDir = path.dirname(decodeURIComponent(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")));
const SRC_DIR = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.resolve(_scriptDir, "../frontend/src");
const DEVANAGARI_RE = /[\u0900-\u097F]/;

function walk(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walk(full));
    } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      results.push(full);
    }
  }
  return results;
}

let failed = false;
let warnings = 0;

for (const file of walk(SRC_DIR)) {
  const rel = path.relative(SRC_DIR, file).replace(/\\/g, "/");
  const content = fs.readFileSync(file, "utf8");

  const allowedDevanagari =
    rel === "i18n/ui_strings.ts" || rel === "components/Logo.tsx";

  if (!allowedDevanagari && DEVANAGARI_RE.test(content)) {
    console.error(`[FAIL] Devanagari character found outside ui_strings.ts / Logo.tsx: ${rel}`);
    failed = true;
  }

  if (rel.endsWith(".tsx") && rel !== "components/Logo.tsx") {
    const jsxTextMatches = content.match(/>([A-Za-z][A-Za-z0-9\s,'".!?-]{2,})</g) || [];
    for (const match of jsxTextMatches) {
      const inner = match.slice(1, -1).trim();
      if (!inner.includes("{") && inner !== "LabelSaathi") {
        console.warn(`[WARN] Possible untranslated JSX text in ${rel}: "${inner}"`);
        warnings++;
      }
    }
  }
}

console.log(`i18n check complete: ${warnings} warning(s).`);
if (failed) {
  process.exit(1);
}
