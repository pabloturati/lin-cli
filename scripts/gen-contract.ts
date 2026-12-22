// Generates schemas/v2/commands.json (command IDs, paths and flags) from the COMMANDS registry.
// Usage: npm run gen:contract           (rewrites the file)
//        npx bun scripts/gen-contract.ts --check   (exit 1 if the committed file is stale)
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { COMMANDS } from "../src/cli.ts";
import { GLOBAL_OPTIONS } from "../src/context.ts";
import { renderCommandsFile } from "../src/contract.ts";

const ROOT = join(import.meta.dir, "..");
const OUT = join(ROOT, "schemas", "v2", "commands.json");

export function render(): string {
  return renderCommandsFile(GLOBAL_OPTIONS, COMMANDS);
}

if (import.meta.main) {
  const text = render();
  if (process.argv.includes("--check")) {
    let current = "";
    try {
      current = readFileSync(OUT, "utf8");
    } catch {}
    if (current !== text) {
      console.error("schemas/v2/commands.json is stale: run npm run gen:contract");
      process.exit(1);
    }
    console.log("commands.json is up to date");
  } else {
    writeFileSync(OUT, text);
    console.log(`wrote ${OUT.slice(ROOT.length + 1)}`);
  }
}
