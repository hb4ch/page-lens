const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { extractJson } = require("../page-lens/lib/prompts.js");
const { parseModels } = require("../native-host/pi-bridge.js");

test("extracts strict and fenced model JSON", () => {
  assert.deepEqual(extractJson('{"summary":"好","operations":[]}'), { summary: "好", operations: [] });
  assert.deepEqual(extractJson('```json\n{"operations":[]}\n```'), { operations: [] });
  assert.throws(() => extractJson("不是 JSON"));
});

test("parses Pi model table without credentials", () => {
  const models = parseModels("provider model context max-out\nopenai gpt-test 128K 8K\nkimi-coding k3 1M 128K\n");
  assert.deepEqual(models.map((item) => item.id), ["openai/gpt-test", "kimi-coding/k3"]);
  assert.equal(Object.hasOwn(models[0], "apiKey"), false);
});

test("manifest references only existing local files", () => {
  const root = path.join(__dirname, "..", "page-lens");
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  assert.equal(manifest.manifest_version, 3);
  for (const script of manifest.content_scripts[0].js) assert.ok(fs.existsSync(path.join(root, script)), script);
  for (const icon of Object.values(manifest.icons)) assert.ok(fs.existsSync(path.join(root, icon)), icon);
  assert.ok(fs.existsSync(path.join(root, manifest.side_panel.default_path)));
  assert.ok(fs.existsSync(path.join(root, manifest.background.service_worker)));
});
