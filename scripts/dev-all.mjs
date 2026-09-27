import { execFileSync, spawn } from "node:child_process";
import { resolve } from "node:path";

const npmCli = process.env.npm_execpath ?? resolve("node_modules/npm/bin/npm-cli.js");
const runNpm = (args) => spawn(process.execPath, [npmCli, ...args], { stdio: "inherit", env: process.env, windowsVerbatimArguments: false });

function reportPortOwner(port) {
  if (process.platform !== "win32") return;
  try {
    const output = execFileSync("netstat", ["-ano"], { encoding: "utf8", windowsHide: true });
    const pids = [...new Set(output.split(/\r?\n/).filter((line) => line.includes(`:${port}`) && /LISTENING\s+\d+/.test(line)).map((line) => line.trim().split(/\s+/).at(-1)).filter(Boolean))];
    if (pids.length) {
      console.warn(`[dev:all] Mobile port ${port} is already in use by PID(s): ${pids.join(", ")}`);
      for (const pid of pids) console.warn(`[dev:all] To stop it manually: taskkill /PID ${pid} /T /F`);
    }
  } catch { /* netstat may be unavailable; Expo will print its own port error. */ }
}

reportPortOwner(8081);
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
