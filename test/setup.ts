import { setDefaultTimeout } from "bun:test";

// Per-test timeout for the whole suite (bun's default is 5,000 ms). Tests that start the CLI as a
// subprocess can be slow when the machine is busy; this is room for that, not a retry.
setDefaultTimeout(20_000);
