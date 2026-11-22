(() => {
  const nodes = new Map();
  const nodeIds = new WeakMap();
  let nextNodeId = 1;
  const MAX_TEXT = 60000;
  const MAX_OUTLINE_NODES = 180;
  const ALLOWED_TAGS = new Set(["H1", "H2", "H3", "H4", "H5", "H6", "P", "LI", "BLOCKQUOTE", "PRE", "TD", "TH", "FIGCAPTION", "SUMMARY"]);

  function notifyModifications(count) {
    chrome.runtime.sendMessage({ type: "page:modified", tabId: null, count }).catch(() => {});
  }
  const engine = PageLensDOM.createEngine(notifyModifications);

  function contentRoot() {
    return document.querySelector("article") || document.querySelector("main") || document.querySelector("[role='main']") || document.body;
  }

  function cleanText(text) {
    return String(text || "").replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  }

  function isVisible(element) {
    const style = getComputedStyle(element);
    return style.display !== "none" && style.visibility !== "hidden" && !element.closest("script,style,noscript,template,nav,header,footer,form,button,[aria-hidden='true']");
  }

  function registerNode(element) {
    if (nodeIds.has(element)) return nodeIds.get(element);
    const id = `n${nextNodeId++}`;
    nodeIds.set(element, id);
    nodes.set(id, element);
    return id;
  }

  function getOutline() {
    const root = contentRoot();
    if (!root) return [];
    const candidates = Array.from(root.querySelectorAll([...ALLOWED_TAGS].join(",")));
    const outline = [];
    let totalLength = 0;
    for (const element of candidates) {
      if (outline.length >= MAX_OUTLINE_NODES || totalLength >= MAX_TEXT) break;
      if (!ALLOWED_TAGS.has(element.tagName) || !isVisible(element)) continue;
      if (element.tagName === "LI" && element.querySelector("p,li")) continue;
      if (element.closest("[data-page-lens-added]")) continue;
      const fullText = cleanText(element.innerText || element.textContent);
      if (fullText.length < 2) continue;
      const remaining = MAX_TEXT - totalLength;
      const text = fullText.slice(0, Math.min(5000, remaining));
      outline.push({
        nodeId: registerNode(element),
        tag: element.tagName.toLowerCase(),
        text,
        truncated: text.length < fullText.length
      });
      totalLength += text.length;
    }
    return outline;
  }

  function selectedText() {
    const selection = window.getSelection();
    return cleanText(selection ? selection.toString() : "").slice(0, MAX_TEXT);
  }

  function getPage(scope, includeOutline) {
    const selection = scope === "selection";
    const text = scope === "none" ? "" : selection ? selectedText() : cleanText(contentRoot()?.innerText || "").slice(0, MAX_TEXT);
    return {
      title: document.title,
      url: location.href.split("#")[0],
      scope,
      text,
      outline: includeOutline && scope === "page" ? getOutline() : []
    };
  }

  async function searchImage(query) {
    const result = await chrome.runtime.sendMessage({ type: "image:search", query });
    if (!result?.ok) throw new Error(result?.error || "图片搜索失败");
    return result.image;
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message?.type) return false;
    if (message.type === "page:get-content") {
      try { sendResponse({ ok: true, page: getPage(message.scope || "page", Boolean(message.includeOutline)) }); }
      catch (error) { sendResponse({ ok: false, error: error.message }); }
      return false;
    }
    if (message.type === "page:apply-operations") {
      engine.applyPlan(message.plan, nodes, searchImage)
        .then(sendResponse)
        .catch((error) => sendResponse({ ok: false, error: error.message }));
      return true;
    }
    if (message.type === "page:undo") { sendResponse(engine.undo()); return false; }
    if (message.type === "page:restore") { sendResponse(engine.restore()); return false; }
    if (message.type === "page:modification-status") { sendResponse(engine.status()); return false; }
    return false;
  });
})();
