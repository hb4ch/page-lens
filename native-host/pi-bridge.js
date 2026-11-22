#!/usr/bin/env node
"use strict";

const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const children = new Map();
let inputBuffer = Buffer.alloc(0);

const DEBUG = process.env.PAGE_LENS_DEBUG === "1";
function debug(event, details = {}) {
  if (!DEBUG) return;
  try {
    const logPath = path.join(__dirname, "..", "diagnostics", "native-host-runtime.log");
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.appendFileSync(logPath, `${JSON.stringify({ time: new Date().toISOString(), pid: process.pid, event, ...details })}\n`);
  } catch (_) {}
}
if (DEBUG) {
  debug("started", { cwd: process.cwd(), node: process.version, path: process.env.PATH || "" });
  process.on("exit", (code) => debug("exit", { code }));
  process.on("uncaughtException", (error) => { debug("uncaughtException", { message: error.message, stack: error.stack }); process.exit(1); });
  process.on("unhandledRejection", (error) => { debug("unhandledRejection", { message: String(error) }); process.exit(1); });
}

function send(message) {
  const body = Buffer.from(JSON.stringify(message), "utf8");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  process.stdout.write(Buffer.concat([header, body]));
}

function findPi() {
  const candidates = [
    process.env.PI_BIN,
    "/opt/homebrew/bin/pi",
    "/usr/local/bin/pi",
    "/usr/bin/pi"
  ].filter(Boolean);
  for (const candidate of candidates) {
    try { fs.accessSync(candidate, fs.constants.X_OK); return candidate; } catch (_) {}
  }
  const found = spawnSync("which", ["pi"], { encoding: "utf8" });
  if (found.status === 0 && found.stdout.trim()) return found.stdout.trim().split("\n")[0];
  throw new Error("找不到 pi 命令，请在安装脚本中配置 PI_BIN");
}

function piEnvironment() {
  const runtimeDirs = [
    path.dirname(process.execPath),
    process.env.PI_BIN ? path.dirname(process.env.PI_BIN) : "",
    "/opt/homebrew/bin",
    "/usr/local/bin",
    process.env.PATH || ""
  ].filter(Boolean);
  return { ...process.env, PATH: [...new Set(runtimeDirs)].join(":"), PI_TELEMETRY: "0" };
}

function parseModels(output) {
  const models = [];
  const seen = new Set();
  for (const line of String(output || "").split(/\r?\n/)) {
    const match = /^(\S+)\s+(\S+)\s+(\S+)/.exec(line.trim());
    if (!match || match[1] === "provider") continue;
    const [, provider, model] = match;
    const id = `${provider}/${model}`;
    if (seen.has(id)) continue;
    seen.add(id);
    models.push({ id, provider, model, label: `${provider} / ${model}` });
  }
  return models;
}

function validateModel(model) {
  if (typeof model !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._/:+-]{0,300}$/.test(model)) throw new Error("Pi 模型 ID 无效");
}

function listModels(id) {
  const result = spawnSync(findPi(), ["--offline", "--list-models"], {
    encoding: "utf8", timeout: 25000, env: piEnvironment(), maxBuffer: 4 * 1024 * 1024
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error((result.stderr || "pi --list-models 执行失败").slice(0, 1000));
  send({ id, type: "result", ok: true, models: parseModels(result.stdout) });
}

function checkModel(id, model) {
  validateModel(model);
  const result = spawnSync(findPi(), ["auth", "check", "--model", model, "--json", "--no-refresh"], {
    encoding: "utf8", timeout: 25000, env: piEnvironment(), maxBuffer: 1024 * 1024
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    let detail = "模型凭证不可用，请先在 Pi 中完成登录或配置";
    try {
      const data = JSON.parse(result.stdout);
      if (data.error) detail = String(data.error).slice(0, 600);
    } catch (_) {
      if (result.stderr) detail = result.stderr.slice(0, 600);
    }
    throw new Error(detail);
  }
  send({ id, type: "result", ok: true });
}

function startChat(id, message) {
  validateModel(message.model);
  if (typeof message.prompt !== "string" || !message.prompt.trim()) throw new Error("发送给 Pi 的内容为空");
  if (message.prompt.length > 500000 || String(message.system || "").length > 100000) throw new Error("发送给 Pi 的内容过长");
  const args = [
    "--print", "--mode", "text", "--no-session", "--no-tools",
    "--no-extensions", "--no-skills", "--no-context-files",
    "--model", message.model,
    "--system-prompt", String(message.system || "你是页览网页助手。"),
    "--", message.prompt
  ];
  const child = spawn(findPi(), args, {
    env: piEnvironment(),
    stdio: ["ignore", "pipe", "pipe"]
  });
  children.set(id, child);
  let fullText = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => {
    const text = chunk.toString("utf8");
    fullText += text;
    if (fullText.length <= 2 * 1024 * 1024) send({ id, type: "delta", text });
  });
  child.stderr.on("data", (chunk) => { stderr = (stderr + chunk.toString("utf8")).slice(-6000); });
  child.on("error", (error) => {
    children.delete(id);
    send({ id, type: "error", error: error.message });
  });
  child.on("close", (code, signal) => {
    if (!children.has(id)) return;
    children.delete(id);
    if (code === 0) send({ id, type: "done", text: fullText });
    else send({ id, type: "error", error: `Pi 调用失败${signal ? `（${signal}）` : ""}：${stderr.slice(-1200) || `退出码 ${code}`}` });
  });
}

function cancelChat(id) {
  const child = children.get(id);
  if (!child) return;
  children.delete(id);
  child.kill("SIGTERM");
  setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  }, 1500).unref();
}

async function handleMessage(message) {
  const { id, type } = message;
  if (!id || typeof type !== "string") return;
  try {
    if (type === "list_models") listModels(id);
    else if (type === "check") checkModel(id, message.model);
    else if (type === "chat") startChat(id, message);
    else if (type === "cancel") cancelChat(id);
    else throw new Error("未知桥接请求");
  } catch (error) {
    send({ id, type: type === "chat" ? "error" : "result", ok: false, error: error.message });
  }
}

function consumeInput(chunk) {
  inputBuffer = Buffer.concat([inputBuffer, chunk]);
  while (inputBuffer.length >= 4) {
    const length = inputBuffer.readUInt32LE(0);
    if (length > 1024 * 1024) {
      process.stderr.write("Native message exceeds 1 MiB\n");
      process.exit(2);
    }
    if (inputBuffer.length < length + 4) return;
    const body = inputBuffer.subarray(4, length + 4).toString("utf8");
    inputBuffer = inputBuffer.subarray(length + 4);
    try { handleMessage(JSON.parse(body)); }
    catch (error) { process.stderr.write(`${error.message}\n`); }
  }
}

if (require.main === module) {
  process.stdin.on("data", consumeInput);
  process.stdin.on("end", () => {
    debug("stdin-ended", { activeChildren: children.size });
    for (const id of [...children.keys()]) cancelChat(id);
    process.exit(0);
  });
}

module.exports = { parseModels };
