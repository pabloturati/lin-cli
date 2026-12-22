import { type Context, type Parsed, GLOBAL_OPTIONS, str } from "../context.ts";
import { EXIT, LinError } from "../errors.ts";
import { describeCommands, SCHEMAS, schemaIds } from "../contract.ts";
import { CONTRACT, VERSION } from "../version.ts";

/** `lin contract`: flags and help are in src/commands/index.ts (contract). */
export async function run(ctx: Context, args: Parsed): Promise<void> {
  const name = str(args.values.schema);
  if (name !== undefined) {
    const s = SCHEMAS[name];
    if (!s) {
      const candidates = Object.keys(SCHEMAS);
      throw new LinError("unknown_schema", EXIT.usage, `unknown schema: ${name}`, `valid: ${candidates.join(", ")}`, { candidates });
    }
    ctx.out.json(s);
    return;
  }
  // The registry is in src/cli.ts; it is imported here, not at the top, so nothing loads before it is needed.
  const { COMMANDS } = await import("../cli.ts");
  const doc = { contract: CONTRACT, version: VERSION, schemas: schemaIds(), ...describeCommands(GLOBAL_OPTIONS, COMMANDS) };
  if (ctx.json) {
    ctx.out.json(doc);
    return;
  }
  ctx.out.line(`lin ${VERSION}, JSON contract ${CONTRACT} (docs/CONTRACT.md)`);
  ctx.out.line(`schemas: ${Object.keys(doc.schemas).join(", ")}`);
  ctx.out.line(`commands: ${doc.commands.length}; print one schema with: lin contract --schema NAME`);
  ctx.out.line("everything, as JSON: lin contract --json");
}
