const test = require("node:test");
const assert = require("node:assert/strict");
const { validatePlan } = require("../page-lens/lib/dom-ops.js");

const base = (operation) => ({ summary: "测试", operations: [operation] });

test("accepts safe DOM operations", () => {
  const plan = base({ action: "replace_text", nodeId: "n12", text: "翻译后的正文" });
  assert.equal(validatePlan(plan), plan);
  assert.doesNotThrow(() => validatePlan(base({ action: "insert_image", nodeId: "n2", query: "solar system diagram", alt: "太阳系示意图" })));
  assert.doesNotThrow(() => validatePlan(base({ action: "update_style", nodeId: "n2", styles: { "font-size": "18px" } })));
});

test("rejects arbitrary script-like or unsafe operations", () => {
  assert.throws(() => validatePlan(base({ action: "evaluate", nodeId: "n1", text: "alert(1)" })), /类型不受支持/);
  assert.throws(() => validatePlan(base({ action: "insert_image", nodeId: "n1", url: "javascript:alert(1)", alt: "bad" })), /HTTPS|query/);
  assert.throws(() => validatePlan(base({ action: "update_style", nodeId: "n1", styles: { "background-image": "url(https://bad.test)" } })), /不允许/);
  assert.throws(() => validatePlan(base({ action: "update_style", nodeId: "n1", styles: { color: "url(javascript:bad)" } })), /不安全/);
});

test("limits operation count and node identifiers", () => {
  assert.throws(() => validatePlan(base({ action: "highlight", nodeId: "body", color: "#fff000" })), /nodeId/);
  const operations = Array.from({ length: 41 }, () => ({ action: "highlight", nodeId: "n1" }));
  assert.throws(() => validatePlan({ operations }), /40/);
});
