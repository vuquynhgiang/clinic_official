import { spawn } from "node:child_process";

const commands = process.platform === "win32"
  ? ["npm.cmd", ["run", "dev:web"]]
  : ["npm", ["run", "dev:web"]];
const mobileCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const children = [
  spawn(commands[0], commands[1], { stdio: "inherit", env: process.env }),
  spawn(mobileCommand, ["run", "dev:mobile"], { stdio: "inherit", env: process.env }),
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
