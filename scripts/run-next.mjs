import { spawn } from "node:child_process";
import path from "node:path";

const nextBin = path.resolve(process.cwd(), "node_modules/next/dist/bin/next");
const existing = process.env.NODE_OPTIONS ?? "";
const nodeOptions = existing.includes("--use-system-ca")
  ? existing
  : `${existing} --use-system-ca`.trim();

const child = spawn(process.execPath, [nextBin, ...process.argv.slice(2)], {
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_OPTIONS: nodeOptions,
  },
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
  } else {
    process.exit(code ?? 0);
  }
});
