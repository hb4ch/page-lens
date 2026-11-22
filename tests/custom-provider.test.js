const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadBackground(custom, events) {
  const sandbox = {
    module: { exports: {} }, exports: {}, URL, URLSearchParams, TextDecoder,
    AbortController, ReadableStream, Response,
    fetch: async () => { throw new Error("fetch not mocked"); },
    chrome: {
      runtime: {
        onInstalled: { addListener() {} }, onMessage: { addListener() {} },
        sendMessage: async (message) => { events.push(message); }
      },
      sidePanel: { setPanelBehavior: async () => {} },
      storage: { local: { get: async () => ({ settings: { custom } }) } }
    }
  };
  const filename = path.join(__dirname, "..", "page-lens", "background.js");
  const code = fs.readFileSync(filename, "utf8") + "\nmodule.exports = { customChat, readEventStream };";
  vm.runInNewContext(code, sandbox, { filename });
  return sandbox;
}

test("OpenAI-compatible provider handles streamed deltas", async () => {
  const events = [];
  const custom = { endpoint: "https://example.test/v1/chat/completions", model: "test-model", apiKey: "secret" };
  const sandbox = loadBackground(custom, events);
  sandbox.fetch = async (_url, options) => {
    assert.equal(options.headers.Authorization, "Bearer secret");
    assert.equal(JSON.parse(options.body).stream, true);
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"你好"}}]}\n\n'));
        controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"，网页"}}]}\n\ndata: [DONE]\n\n'));
        controller.close();
      }
    });
    return new Response(stream, { headers: { "content-type": "text/event-stream" } });
  };
  await sandbox.module.exports.customChat({ requestId: "custom-1", messages: [{ role: "user", content: "你好" }] });
  const deltas = events.filter((event) => event.event === "delta").map((event) => event.text).join("");
  assert.equal(deltas, "你好，网页");
  assert.ok(events.some((event) => event.event === "done"));
  assert.ok(!JSON.stringify(events).includes("secret"));
});
