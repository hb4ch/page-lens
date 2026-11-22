(function (root) {
  const ACTIONS = new Set(["replace_text", "insert_note", "insert_image", "update_style", "highlight", "remove_element"]);
  const STYLE_PROPERTIES = new Set(["font-size", "line-height", "color", "background-color", "max-width", "margin", "padding", "border-radius"]);
  const NODE_ID = /^n\d{1,6}$/;

  function assertText(value, name, max = 20000) {
    if (typeof value !== "string" || !value.trim() || value.length > max) throw new Error(`${name} 无效`);
  }

  function validatePlan(plan) {
    if (!plan || typeof plan !== "object" || !Array.isArray(plan.operations)) throw new Error("操作计划格式无效");
    if (plan.operations.length > 40) throw new Error("单次最多允许 40 项 DOM 操作");
    if (plan.summary != null && (typeof plan.summary !== "string" || plan.summary.length > 500)) throw new Error("操作说明无效");
    plan.operations.forEach((operation, index) => {
      if (!operation || !ACTIONS.has(operation.action)) throw new Error(`操作 ${index + 1} 类型不受支持`);
      if (!NODE_ID.test(operation.nodeId || "")) throw new Error(`操作 ${index + 1} 的 nodeId 无效`);
      if (["replace_text", "insert_note", "insert_image"].includes(operation.action) && operation.text != null) assertText(operation.text, "文本");
      if (operation.action === "replace_text") assertText(operation.text, "替换文本");
      if (operation.action === "insert_note") {
        assertText(operation.text, "注释");
        if (operation.title != null) assertText(operation.title, "标题", 120);
      }
      if (operation.action === "insert_image") {
        if (!operation.query && !operation.url) throw new Error("配图需要 query 或明确的图片 URL");
        if (operation.query) assertText(operation.query, "图片搜索词", 180);
        if (operation.url && !/^https:\/\//i.test(operation.url)) throw new Error("图片 URL 必须使用 HTTPS");
        if (operation.sourceUrl && !/^https?:\/\//i.test(operation.sourceUrl)) throw new Error("图片来源 URL 无效");
        assertText(operation.alt || operation.caption || "补充配图", "图片替代文本", 300);
        if (operation.caption && operation.caption.length > 500) throw new Error("图片说明过长");
      }
      if (operation.action === "update_style") {
        if (!operation.styles || typeof operation.styles !== "object") throw new Error("样式操作缺少 styles");
        for (const [property, value] of Object.entries(operation.styles)) {
          if (!STYLE_PROPERTIES.has(property)) throw new Error(`不允许修改样式 ${property}`);
          if (typeof value !== "string" || value.length > 100 || /url\s*\(|expression|javascript:|@import/i.test(value)) throw new Error(`样式 ${property} 的值不安全`);
        }
      }
      if (operation.action === "highlight" && operation.color && !/^#[0-9a-f]{3,8}$/i.test(operation.color)) throw new Error("高亮颜色无效");
    });
    return plan;
  }

  function rememberAttribute(element, name) {
    const existed = element.hasAttribute(name);
    const value = element.getAttribute(name);
    return () => existed ? element.setAttribute(name, value) : element.removeAttribute(name);
  }

  function assertUsableNode(node) {
    if (!node || !node.isConnected) throw new Error("目标节点已不存在，请重新读取页面");
    if (node.closest("form, button, input, textarea, select, [contenteditable='true'], [role='button']")) throw new Error("不允许修改表单或交互控件");
  }

  function createNote(operation) {
    const aside = document.createElement("aside");
    aside.className = "page-lens-note";
    aside.setAttribute("data-page-lens-added", "note");
    aside.style.cssText = "display:block;box-sizing:border-box;margin:16px 0;padding:14px 16px;border-left:3px solid #4c7a5d;border-radius:8px;background:#f2f7f3;color:#24352a;font:14px/1.65 -apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC',sans-serif;";
    const title = document.createElement("strong");
    title.textContent = operation.title || "页览注释";
    title.style.cssText = "display:block;margin-bottom:4px;font-size:12px;color:#356247;";
    const text = document.createElement("div");
    text.textContent = operation.text;
    aside.append(title, text);
    return aside;
  }

  function createFigure(operation, resolved) {
    const figure = document.createElement("figure");
    figure.setAttribute("data-page-lens-added", "image");
    figure.style.cssText = "box-sizing:border-box;margin:20px 0;padding:10px;border:1px solid #e1e5df;border-radius:10px;background:#fafbf9;text-align:center;";
    const image = document.createElement("img");
    image.src = resolved.url;
    image.alt = operation.alt || operation.caption || "补充配图";
    image.loading = "lazy";
    image.referrerPolicy = "no-referrer";
    image.style.cssText = "display:block;max-width:100%;height:auto;margin:0 auto;border-radius:6px;";
    const caption = document.createElement("figcaption");
    caption.style.cssText = "margin-top:8px;color:#687067;font:12px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC',sans-serif;text-align:left;";
    caption.textContent = operation.caption || operation.alt || "补充配图";
    if (resolved.sourceUrl) {
      caption.append(document.createTextNode(" · "));
      const source = document.createElement("a");
      source.href = resolved.sourceUrl;
      source.target = "_blank";
      source.rel = "noopener noreferrer";
      source.textContent = resolved.license ? `来源：Wikimedia Commons（${resolved.license}）` : "图片来源";
      source.style.color = "#356247";
      caption.append(source);
    }
    figure.append(image, caption);
    return figure;
  }

  function createEngine(notify) {
    const transactions = [];
    let count = 0;
    const changed = () => { if (notify) notify(count); };

    async function applyPlan(rawPlan, nodes, searchImage) {
      const plan = validatePlan(rawPlan);
      const undoOperations = [];
      const errors = [];
      let applied = 0;
      for (let index = 0; index < plan.operations.length; index += 1) {
        const operation = plan.operations[index];
        try {
          const node = nodes.get(operation.nodeId);
          assertUsableNode(node);
          if (operation.action === "replace_text") {
            const originalNodes = Array.from(node.childNodes);
            const restoreMarker = rememberAttribute(node, "data-page-lens-modified");
            node.replaceChildren(document.createTextNode(operation.text));
            node.setAttribute("data-page-lens-modified", "text");
            undoOperations.push(() => { node.replaceChildren(...originalNodes); restoreMarker(); });
          } else if (operation.action === "insert_note") {
            const addition = createNote(operation);
            node.after(addition);
            undoOperations.push(() => addition.remove());
          } else if (operation.action === "insert_image") {
            const resolved = operation.url
              ? { url: operation.url, sourceUrl: operation.sourceUrl || "", license: "" }
              : await searchImage(operation.query);
            const addition = createFigure(operation, resolved);
            node.after(addition);
            undoOperations.push(() => addition.remove());
          } else if (operation.action === "update_style") {
            const restoreStyle = rememberAttribute(node, "style");
            for (const [property, value] of Object.entries(operation.styles)) node.style.setProperty(property, value);
            undoOperations.push(restoreStyle);
          } else if (operation.action === "highlight") {
            const restoreStyle = rememberAttribute(node, "style");
            node.style.setProperty("background-color", operation.color || "#fff0a6");
            node.style.setProperty("border-radius", "3px");
            undoOperations.push(restoreStyle);
          } else if (operation.action === "remove_element") {
            const parent = node.parentNode;
            const next = node.nextSibling;
            node.remove();
            undoOperations.push(() => parent.insertBefore(node, next && next.parentNode === parent ? next : null));
          }
          applied += 1;
          count += 1;
          changed();
        } catch (error) {
          errors.push(`第 ${index + 1} 项：${error.message}`);
        }
      }
      if (applied) transactions.push({ undoOperations, count: applied });
      return { ok: true, applied, errors, count };
    }

    function undo() {
      const transaction = transactions.pop();
      if (!transaction) return { ok: true, count };
      for (const inverse of transaction.undoOperations.reverse()) {
        try { inverse(); count = Math.max(0, count - 1); } catch (_) {}
      }
      changed();
      return { ok: true, count };
    }

    function restore() {
      while (transactions.length) undo();
      changed();
      return { ok: true, count };
    }

    return { applyPlan, undo, restore, status: () => ({ ok: true, count }) };
  }

  const api = { validatePlan, createEngine, STYLE_PROPERTIES };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.PageLensDOM = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
