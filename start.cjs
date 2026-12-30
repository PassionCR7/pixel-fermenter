"use strict";

const { spawn } = require("node:child_process");
const path = require("node:path");

const electronPath = require("electron");
const childEnvironment = { ...process.env };
delete childEnvironment.ELECTRON_RUN_AS_NODE;

const child = spawn(electronPath, [path.join(__dirname, "electron-main.cjs")], {
  cwd: __dirname,
  detached: true,
  stdio: "ignore",
  windowsHide: true,
  env: childEnvironment
});

child.once("error", (error) => {
  console.error(`Unable to start 8bit Picture: ${error.message}`);
  process.exitCode = 1;
});
child.unref();
