#!/usr/bin/env node
import { runCli } from "./cli/router";
import { theme } from "./ui/theme";

runCli(process.argv.slice(2)).catch((err: unknown) => {
  const msg = err instanceof Error ? err.message : String(err);
  process.stderr.write(`${theme.errTag()} ${msg}\n`);
  process.exit(1);
});
