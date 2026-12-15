/**
 * Checks files for the workspace's private strings (the same list bench/lib/harness.ts anonymises: workspace
 * name and slug, issue titles, descriptions, comment text, people's names and emails) and for the API key.
 * Prints only counts and file names, never the strings it finds.
 *
 *   npx bun bench/leak-check.ts <file>...
 */
import { readFileSync } from "node:fs";
import { Anonymiser, KEY } from "./lib/harness.ts";

const files = process.argv.slice(2);
if (!files.length) {
  process.stderr.write("usage: bun bench/leak-check.ts <file>...\n");
  process.exit(2);
}
const anon = await Anonymiser.build();
let bad = 0;
for (const f of files) {
  const text = readFileSync(f, "utf8");
  const leaks = anon.leaks(text);
  const key = KEY && text.includes(KEY) ? 1 : 0;
  const keyLike = /lin_api_[A-Za-z0-9]{20,}/.test(text) ? 1 : 0;
  if (leaks.length || key || keyLike) bad++;
  process.stdout.write(`${leaks.length || key || keyLike ? "LEAK" : "ok  "}  ${f}  private strings: ${leaks.length}, key: ${key}, key-like: ${keyLike}\n`);
}
process.exit(bad ? 1 : 0);
