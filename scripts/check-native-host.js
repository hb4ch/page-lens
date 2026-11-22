const { spawn } = require("node:child_process");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const launcher = process.argv[2] || path.join(root, "native-host", "pi-bridge-launcher.sh");
const child = spawn(launcher, [], { stdio: ["pipe", "pipe", "pipe"] });
let stdout = Buffer.alloc(0);
let stderr = "";
const timer = setTimeout(() => {
  console.error("桥接器响应超时");
  child.kill();
  process.exitCode = 2;
}, 15000);

child.stderr.on("data", (chunk) => { stderr += chunk.toString("utf8"); });
child.on("error", (error) => {
  clearTimeout(timer);
  console.error(`桥接器启动失败：${error.message}`);
  process.exitCode = 1;
});
child.stdout.on("data", (chunk) => {
  stdout = Buffer.concat([stdout, chunk]);
  while (stdout.length >= 4 && stdout.length >= stdout.readUInt32LE(0) + 4) {
    const length = stdout.readUInt32LE(0);
    const message = JSON.parse(stdout.subarray(4, length + 4).toString("utf8"));
    stdout = stdout.subarray(length + 4);
    clearTimeout(timer);
    if (message.ok && Array.isArray(message.models)) {
      console.log(`桥接响应正常，发现 ${message.models.length} 个模型。`);
    } else {
      console.error(`桥接返回错误：${message.error || JSON.stringify(message)}`);
      process.exitCode = 1;
    }
    if (stderr.trim()) console.error(`桥接诊断：${stderr.trim().slice(0, 1200)}`);
    child.stdin.end();
  }
});
child.on("close", (code) => {
  if (!stdout.length && code) {
    clearTimeout(timer);
    console.error(`桥接器异常退出（${code}）：${stderr.trim() || "无错误输出"}`);
    process.exitCode = 1;
  }
});
const body = Buffer.from(JSON.stringify({ id: "diagnostic", type: "list_models" }));
const header = Buffer.alloc(4);
header.writeUInt32LE(body.length);
child.stdin.write(Buffer.concat([header, body]));
