import { spawn } from "node:child_process";
import { resolve } from "node:path";

const npmCli = process.env.npm_execpath ?? resolve("node_modules/npm/bin/npm-cli.js");
const runNpm = (args) => spawn(process.execPath, [npmCli, ...args], { stdio: "inherit", env: process.env, windowsVerbatimArguments: false });
const children = [
  runNpm(["run", "dev:web"]),
  runNpm(["run", "dev:mobile"]),
];

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) child.kill("SIGINT");
  setTimeout(() => process.exit(code), 250);
}

for (const child of children) child.on("exit", (code) => { if (!shuttingDown && code !== 0) shutdown(code ?? 1); });
process.on("SIGINT", () => shutdown());
process.on("SIGTERM", () => shutdown());
