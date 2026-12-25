const $ = (id) => document.getElementById(id);
const Prompts = globalThis.PageLensPrompts;

const state = {
  mode: "chat",
  settings: null,
  page: null,
  tab: null,
  history: [],
  busy: false,
  requestId: null,
  rawResponse: "",
  assistantElement: null,
  assistantLabel: "页览",
  modificationCount: 0
};

function showError(message) {
  $("error-text").textContent = String(message || "发生未知错误");
  $("error-banner").classList.remove("hidden");
}

function clearError() { $("error-banner").classList.add("hidden"); }

async function activeTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tabs[0]) throw new Error("找不到当前标签页");
  state.tab = tabs[0];
  return tabs[0];
}

async function getPageContent(includeOutline = false) {
  const tab = await activeTab();
  const scope = $("context-scope").value;
  if (!/^https?:/.test(tab.url || "")) throw new Error("当前浏览器页面不支持读取，请打开普通网页");
  let result;
  try {
    result = await chrome.tabs.sendMessage(tab.id, { type: "page:get-content", scope, includeOutline });
  } catch (_) {
    throw new Error("尚未连接到网页，请刷新页面后重试");
  }
  if (!result?.ok) throw new Error(result?.error || "无法读取网页");
  state.page = result.page;
  updateTabHeader(tab);
  return result.page;
}

function updateTabHeader(tab) {
  $("page-title").textContent = tab.title || state.page?.title || "当前网页";
  $("page-title").title = tab.title || "";
  const holder = $("page-favicon");
  holder.replaceChildren();
  if (tab.favIconUrl && /^https?:/.test(tab.favIconUrl)) {
    const image = new Image();
    image.src = tab.favIconUrl;
    image.alt = "";
    image.onerror = () => image.remove();
    holder.append(image);
  }
}

async function refreshPage() {
  try {
    const tab = await activeTab();
    updateTabHeader(tab);
    if (/^https?:/.test(tab.url || "")) {
      const result = await chrome.tabs.sendMessage(tab.id, { type: "page:get-content", scope: $("context-scope").value, includeOutline: false });
      if (result?.ok) state.page = result.page;
      await refreshModifications();
    }
  } catch (_) {
    $("page-title").textContent = state.tab?.title || "刷新网页以启用页览";
  }
}

function updateModelLabel() {
  const settings = state.settings;
  if (!settings) { $("model-label").textContent = "模型未配置"; return; }
  $("model-label").textContent = settings.provider === "pi"
    ? `Pi · ${settings.piModel || "未选择模型"}`
    : `自定义 · ${settings.custom?.model || "未配置模型"}`;
}

function addInlineMarkdown(parent, text) {
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g;
  let last = 0;
  for (const match of String(text).matchAll(pattern)) {
    if (match.index > last) parent.append(document.createTextNode(text.slice(last, match.index)));
    const token = match[0];
    if (token.startsWith("`")) {
      const code = document.createElement("code");
      code.textContent = token.slice(1, -1);
      parent.append(code);
    } else if (token.startsWith("**")) {
      const strong = document.createElement("strong");
      strong.textContent = token.slice(2, -2);
      parent.append(strong);
    } else {
      const parts = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
      const link = document.createElement("a");
      link.textContent = parts[1];
      link.href = parts[2];
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      parent.append(link);
    }
    last = match.index + token.length;
  }
  if (last < text.length) parent.append(document.createTextNode(text.slice(last)));
}

function renderMarkdown(element, text) {
  element.replaceChildren();
  const lines = String(text || "").split(/\r?\n/);
  let list = null;
  let paragraph = [];
  const flushParagraph = () => {
    if (!paragraph.length) return;
    const p = document.createElement("p");
    addInlineMarkdown(p, paragraph.join("\n"));
    element.append(p);
    paragraph = [];
  };
  lines.forEach((line) => {
    const bullet = /^\s*(?:[-*•]|\d+[.)])\s+(.+)$/.exec(line);
    if (bullet) {
      flushParagraph();
      if (!list) { list = document.createElement("ul"); element.append(list); }
      const li = document.createElement("li");
      addInlineMarkdown(li, bullet[1]);
      list.append(li);
    } else if (!line.trim()) {
      flushParagraph();
      list = null;
    } else {
      if (list) list = null;
      paragraph.push(line);
    }
  });
  flushParagraph();
}

function scrollToLatest() {
  requestAnimationFrame(() => { $("conversation").scrollTop = $("conversation").scrollHeight; });
}

function addMessage(role, text, label = "页览") {
  $("empty-state").classList.add("hidden");
  const wrapper = document.createElement("section");
  wrapper.className = `message ${role}`;
  const inner = document.createElement("div");
  inner.className = "message-inner";
  if (role === "assistant") {
    const labelElement = document.createElement("div");
    labelElement.className = "message-label";
    labelElement.textContent = label;
    inner.append(labelElement);
  }
  const content = document.createElement("div");
  content.className = role === "assistant" ? "message-content" : "";
  if (role === "assistant") renderMarkdown(content, text);
  else content.textContent = text;
  inner.append(content);
  wrapper.append(inner);
  $("conversation").append(wrapper);
  scrollToLatest();
  return content;
}

function setBusy(busy) {
  state.busy = busy;
  $("send-button").classList.toggle("hidden", busy);
  $("stop-button").classList.toggle("hidden", !busy);
  $("prompt-input").disabled = false;
  document.querySelectorAll(".mode-button").forEach((button) => { button.disabled = busy; });
  $("context-scope").disabled = busy;
  updateSendState();
}

function updateSendState() {
  $("send-button").disabled = state.busy || !$("prompt-input").value.trim();
}

function autoResize() {
  const input = $("prompt-input");
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
}

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".mode-button").forEach((button) => {
    const active = button.dataset.mode === mode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  const enhance = mode === "enhance";
  document.body.classList.toggle("enhancing", enhance);
  updateModificationToolbar();
  $("quick-actions").classList.toggle("hidden", enhance);
  $("enhance-examples").classList.toggle("hidden", !enhance);
  $("empty-title").textContent = enhance ? "优化这一页" : "读懂这一页";
  $("empty-description").textContent = enhance ? "直接修改网页内容，随时可以撤销。" : "快速抓住要点，或从一个问题开始。";
  $("prompt-input").placeholder = enhance ? "描述你想做的修改…" : "关于这一页，问点什么…";
  if (enhance) refreshModifications();
}

function startAssistantRequest(label) {
  state.assistantLabel = label;
  state.rawResponse = "";
  state.assistantElement = addMessage("assistant", state.mode === "enhance" ? "正在规划页面修改…" : "", label);
  if (state.mode === "chat") state.assistantElement.classList.add("typing-cursor");
  setBusy(true);
}

function finishRequest() {
  if (state.assistantElement) state.assistantElement.classList.remove("typing-cursor");
  state.requestId = null;
  state.assistantElement = null;
  setBusy(false);
}

async function sendChat(kind, directText) {
  if (state.busy) return;
  clearError();
  const prompt = directText || Prompts.requestPrompt(kind);
  if (!prompt.trim()) return;
  try {
    await getPageContent(false);
    if ($("context-scope").value !== "none" && !state.page.text) throw new Error("没有提取到网页内容，可选择“不使用网页内容”");
    const visibleText = kind === "summary" ? "总结本页" : kind === "discussion" ? "开始讨论" : prompt;
    addMessage("user", visibleText);
    state.history.push({ role: "user", content: prompt });
    const messages = [
      { role: "system", content: `${Prompts.BASE_SYSTEM}\n\n${Prompts.buildPageContext(state.page)}` },
      ...state.history.slice(-10)
    ];
    const label = kind === "summary" ? "总结" : kind === "discussion" ? "讨论" : "页览";
    startAssistantRequest(label);
    state.requestId = `chat_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    $("prompt-input").value = "";
    autoResize();
    const response = await chrome.runtime.sendMessage({
      type: "llm:start",
      requestId: state.requestId,
      provider: state.settings?.provider || "pi",
      messages
    });
    if (response && !response.ok && state.requestId) showError(response.error);
  } catch (error) {
    showError(error.message);
    if (state.busy) finishRequest();
  }
}

async function sendEnhancement(text) {
  if (state.busy || !text.trim()) return;
  clearError();
  try {
    const tab = await activeTab();
    if (!/^https?:/.test(tab.url || "")) throw new Error("当前浏览器页面不支持网页增强");
    let pageResult;
    try {
      pageResult = await chrome.tabs.sendMessage(tab.id, { type: "page:get-content", scope: "page", includeOutline: true });
    } catch (_) {
      throw new Error("尚未连接到网页，请刷新页面后重试");
    }
    if (!pageResult?.ok) throw new Error(pageResult?.error || "无法读取网页");
    const page = pageResult.page;
    state.page = page;
    updateTabHeader(tab);
    if (!page.outline?.length) throw new Error("当前页面没有可增强的正文节点");
    const targetTabId = tab.id;
    addMessage("user", text);
    startAssistantRequest("网页增强");
    state.assistantElement.dataset.targetTabId = String(targetTabId);
    state.requestId = `agent_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const messages = [
      { role: "system", content: Prompts.ENHANCE_SYSTEM },
      { role: "user", content: `网页标题：${page.title}\n网页地址：${page.url}\n\n可用 DOM 节点大纲：\n${JSON.stringify(page.outline)}\n\n用户修改意图：${text}` }
    ];
    $("prompt-input").value = "";
    autoResize();
    const response = await chrome.runtime.sendMessage({
      type: "llm:start", requestId: state.requestId,
      provider: state.settings?.provider || "pi", messages
    });
    if (response && !response.ok && state.requestId) showError(response.error);
  } catch (error) {
    showError(error.message);
    if (state.busy) finishRequest();
  }
}

async function applyEnhancement() {
  const raw = state.rawResponse;
  const content = state.assistantElement;
  const requestId = state.requestId;
  const targetTabId = Number(content.dataset.targetTabId);
  try {
    content.classList.remove("typing-cursor");
    renderMarkdown(content, "正在校验并应用页面修改…");
    const plan = Prompts.extractJson(raw);
    if (!targetTabId) throw new Error("原标签页已不可用");
    const result = await chrome.tabs.sendMessage(targetTabId, { type: "page:apply-operations", plan });
    if (!result?.ok) throw new Error(result?.error || "DOM 操作未通过校验");
    const failureText = result.errors?.length ? `\n\n部分操作未完成：${result.errors.slice(0, 3).join("；")}` : "";
    renderMarkdown(content, `${plan.summary || "页面修改完成"}\n\n已应用 ${result.applied} 项修改。${failureText}`);
    if (state.tab?.id === targetTabId) await refreshModifications();
  } catch (error) {
    renderMarkdown(content, "未能修改页面。");
    showError(error.message);
  } finally {
    if (state.requestId === requestId) finishRequest();
  }
}

async function stopRequest() {
  if (!state.requestId) return;
  const id = state.requestId;
  await chrome.runtime.sendMessage({ type: "llm:cancel", requestId: id });
  if (state.assistantElement) {
    if (state.mode === "chat" && state.rawResponse) {
      renderMarkdown(state.assistantElement, state.rawResponse);
      state.history.push({ role: "assistant", content: state.rawResponse });
    } else if (state.mode === "enhance") renderMarkdown(state.assistantElement, "已停止，未应用页面修改。");
  }
  finishRequest();
}

async function refreshModifications() {
  try {
    const tab = await activeTab();
    const result = await chrome.tabs.sendMessage(tab.id, { type: "page:modification-status" });
    state.modificationCount = result?.count || 0;
  } catch (_) { state.modificationCount = 0; }
  updateModificationToolbar();
}

function updateModificationToolbar() {
  const count = state.modificationCount;
  $("enhance-toolbar").classList.toggle("hidden", state.mode !== "enhance" || !count);
  $("modification-status").textContent = count ? `已修改 ${count} 处` : "";
  $("undo-change").disabled = !count;
  $("restore-page").disabled = !count;
}

async function undoChange(restoreAll = false) {
  try {
    const tab = await activeTab();
    const result = await chrome.tabs.sendMessage(tab.id, { type: restoreAll ? "page:restore" : "page:undo" });
    if (!result?.ok) throw new Error(result?.error || "操作失败");
    state.modificationCount = result.count || 0;
    updateModificationToolbar();
  } catch (error) { showError(error.message); }
}

function resetConversation() {
  if (state.busy) stopRequest();
  state.history = [];
  const emptyState = $("empty-state");
  $("conversation").replaceChildren(emptyState);
  emptyState.classList.remove("hidden");
  clearError();
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message.type === "page:modified" && sender.tab?.id === state.tab?.id) {
    state.modificationCount = message.count || 0;
    updateModificationToolbar();
  }
  if (message.type !== "llm:event" || message.requestId !== state.requestId) return;
  if (message.event === "delta") {
    state.rawResponse += message.text || "";
    if (state.mode === "chat" && state.assistantElement) {
      renderMarkdown(state.assistantElement, state.rawResponse);
      state.assistantElement.classList.add("typing-cursor");
      scrollToLatest();
    }
  } else if (message.event === "done") {
    if (state.mode === "enhance") { applyEnhancement(); return; }
    if (state.assistantElement) renderMarkdown(state.assistantElement, state.rawResponse || "模型没有返回内容");
    state.history.push({ role: "assistant", content: state.rawResponse });
    finishRequest();
  } else if (message.event === "error") {
    showError(message.error || "模型调用失败");
    if (state.assistantElement && !state.rawResponse) renderMarkdown(state.assistantElement, "本次请求未完成。");
    finishRequest();
  }
});

document.querySelectorAll(".mode-button").forEach((button) => button.addEventListener("click", () => setMode(button.dataset.mode)));
document.querySelectorAll("[data-action]").forEach((button) => button.addEventListener("click", () => sendChat(button.dataset.action)));
document.querySelectorAll("[data-prompt]").forEach((button) => button.addEventListener("click", () => {
  $("prompt-input").value = button.dataset.prompt;
  autoResize();
  updateSendState();
  $("prompt-input").focus();
}));
$("send-button").addEventListener("click", () => {
  const text = $("prompt-input").value.trim();
  if (state.mode === "enhance") sendEnhancement(text); else sendChat(null, text);
});
$("stop-button").addEventListener("click", stopRequest);
$("prompt-input").addEventListener("input", () => { autoResize(); updateSendState(); });
$("prompt-input").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    const text = event.target.value.trim();
    if (text && !state.busy) state.mode === "enhance" ? sendEnhancement(text) : sendChat(null, text);
  }
});
$("context-scope").addEventListener("change", () => refreshPage());
$("new-chat").addEventListener("click", resetConversation);
$("open-settings").addEventListener("click", () => chrome.runtime.openOptionsPage());
$("model-settings").addEventListener("click", () => chrome.runtime.openOptionsPage());
$("dismiss-error").addEventListener("click", clearError);
$("undo-change").addEventListener("click", () => undoChange(false));
$("restore-page").addEventListener("click", () => undoChange(true));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.settings) {
    state.settings = changes.settings.newValue;
    updateModelLabel();
  }
});
chrome.tabs.onActivated.addListener(() => { if (!state.busy) refreshPage(); });
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (tabId === state.tab?.id && changeInfo.status === "complete" && !state.busy) refreshPage();
});

(async function init() {
  state.settings = (await chrome.storage.local.get("settings")).settings || { provider: "pi" };
  updateModelLabel();
  setMode("chat");
  await refreshPage();
})();
