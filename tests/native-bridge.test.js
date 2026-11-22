const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");

function frame(message) {
  const body = Buffer.from(JSON.stringify(message));
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length);
  return Buffer.concat([header, body]);
}

test("native bridge discovers models and streams a Pi response", async () => {
  const root = path.join(__dirname, "..");
  const host = spawn(process.execPath, [path.join(root, "native-host", "pi-bridge.js")], {
    env: { ...process.env, PI_BIN: path.join(root, "tests", "fixtures", "fake-pi.sh") },
    stdio: ["pipe", "pipe", "pipe"]
  });
  let buffer = Buffer.alloc(0);
  const messages = [];
  let waiter;
  host.stdout.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 4 && buffer.length >= buffer.readUInt32LE(0) + 4) {
      const length = buffer.readUInt32LE(0);
      messages.push(JSON.parse(buffer.subarray(4, length + 4).toString("utf8")));
      buffer = buffer.subarray(length + 4);
      if (waiter) waiter();
    }
  });
  const waitFor = async (predicate) => {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const found = messages.find(predicate);
      if (found) return found;
      await new Promise((resolve) => { waiter = resolve; setTimeout(resolve, 30); });
    }
    throw new Error("native bridge response timeout");
  };
  try {
    host.stdin.write(frame({ id: "list", type: "list_models" }));
    const listed = await waitFor((message) => message.id === "list" && message.type === "result");
    assert.equal(listed.ok, true);
    assert.equal(listed.models[0].id, "test/fake-model");
    host.stdin.write(frame({ id: "chat", type: "chat", model: "test/fake-model", system: "测试", prompt: "你好" }));
    const done = await waitFor((message) => message.id === "chat" && message.type === "done");
    assert.match(done.text, /第一段回复/);
    assert.match(done.text, /第二段回复/);
    assert.ok(messages.some((message) => message.id === "chat" && message.type === "delta"));
  } finally {
    host.stdin.end();
    host.kill();
  }
});
