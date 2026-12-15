#!/usr/bin/env bun
// Entry point (the build entry). All logic lives in cli.ts so importing it has no side effects.
import { argvShape, lastRunStats, main } from "./cli.ts";
import { writeTrace } from "./trace.ts";

const startupMs = performance.now();

// No top-level await: `bun build --bytecode` emits CommonJS.
async function entry() {
  const argv = process.argv.slice(2);
  const started = performance.now();
  const r = await main(argv);
  writeTrace({
    cmd: r.cmd,
    argv,
    shape: argvShape(r.cmd),
    exit: r.exit,
    errorCode: r.errorCode,
    startupMs,
    wallMs: performance.now() - started + startupMs,
    stdoutBytes: r.out.bytes,
    endpoint: process.env.LIN_API_URL || "https://api.linear.app/graphql",
    stats: lastRunStats(),
  });
  process.exitCode = r.exit;
}

void entry();
