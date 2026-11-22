const nativeRequests = new Map();
const nativeChats = new Set();
const customControllers = new Map();
let nativePort = null;

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});

function postToPanel(message) {
  chrome.runtime.sendMessage(message).catch(() => {});
}

function emitChat(requestId, event, extra = {}) {
  postToPanel({ type: "llm:event", requestId, event, ...extra });
}

function ensureNative() {
  if (nativePort) return nativePort;
  nativePort = chrome.runtime.connectNative("com.yelan.pi.bridge");
  nativePort.onMessage.addListener(handleNativeMessage);
  nativePort.onDisconnect.addListener(() => {
    const error = chrome.runtime.lastError;
    const reason = error ? error.message : "Pi 本机桥接已断开";
    nativePort = null;
    for (const [id, pending] of nativeRequests) {
      clearTimeout(pending.timer);
      pending.reject(new Error(reason));
      nativeRequests.delete(id);
    }
    for (const id of nativeChats) emitChat(id, "error", { error: reason });
    nativeChats.clear();
  });
  return nativePort;
}

function handleNativeMessage(message) {
  if (!message || !message.id) return;
  if (["delta", "done", "error"].includes(message.type) && nativeChats.has(message.id)) {
    if (message.type !== "delta") nativeChats.delete(message.id);
    emitChat(message.id, message.type, { text: message.text || "", error: message.error });
    return;
  }
  const pending = nativeRequests.get(message.id);
  if (!pending) return;
  clearTimeout(pending.timer);
  nativeRequests.delete(message.id);
  if (message.ok === false || message.type === "error") pending.reject(new Error(message.error || "Pi 桥接请求失败"));
  else pending.resolve(message);
}

function nativeRequest(type, payload = {}, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const id = `req_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const timer = setTimeout(() => {
      nativeRequests.delete(id);
      reject(new Error("Pi 桥接请求超时"));
    }, timeoutMs);
    nativeRequests.set(id, { resolve, reject, timer });
    try { ensureNative().postMessage({ id, type, ...payload }); }
    catch (error) {
      clearTimeout(timer);
      nativeRequests.delete(id);
      reject(error);
    }
  });
}

function piConversation(messages) {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const prompt = messages.filter((m) => m.role !== "system").map((m) => {
    const role = m.role === "assistant" ? "助手" : "用户";
    return `${role}：\n${m.content}`;
  }).join("\n\n");
  return { system, prompt };
}

async function startPiChat(message) {
  const settings = (await chrome.storage.local.get("settings")).settings || {};
  const model = settings.piModel;
  if (!model) throw new Error("请先在设置中选择一个 Pi 模型");
  ensureNative();
  nativeChats.add(message.requestId);
  const { system, prompt } = piConversation(message.messages);
  nativePort.postMessage({ id: message.requestId, type: "chat", model, system, prompt });
}

function normalizeContent(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((part) => part.text || "").join("");
  return "";
}

async function readEventStream(response, onText) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        const json = JSON.parse(data);
        const text = normalizeContent(json.choices?.[0]?.delta?.content);
        if (text) onText(text);
      } catch (_) {}
    }
  }
}

async function customChat(message) {
  const settings = (await chrome.storage.local.get("settings")).settings || {};
  const custom = message.custom || settings.custom || {};
  if (!custom.endpoint || !custom.model) throw new Error("请先填写自定义 Endpoint 和模型名称");
  const url = new URL(custom.endpoint);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Endpoint 仅支持 HTTP 或 HTTPS");
  const controller = new AbortController();
  customControllers.set(message.requestId, controller);
  try {
    const headers = { "Content-Type": "application/json" };
    if (custom.apiKey) headers.Authorization = `Bearer ${custom.apiKey}`;
    const response = await fetch(url.href, {
      method: "POST",
      headers,
      body: JSON.stringify({ model: custom.model, messages: message.messages, stream: true }),
      signal: controller.signal
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 600);
      throw new Error(`模型接口返回 ${response.status}：${detail}`);
    }
    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("text/event-stream")) {
      await readEventStream(response, (text) => emitChat(message.requestId, "delta", { text }));
    } else {
      const data = await response.json();
      const text = normalizeContent(data.choices?.[0]?.message?.content);
      if (text) emitChat(message.requestId, "delta", { text });
    }
    emitChat(message.requestId, "done");
  } finally {
    customControllers.delete(message.requestId);
  }
}

async function testCustom(custom) {
  const requestId = `test_${Date.now()}`;
  let received = "";
  const listener = (message) => {
    if (message.type === "llm:event" && message.requestId === requestId && message.event === "delta") received += message.text || "";
  };
  chrome.runtime.onMessage.addListener(listener);
  try {
    await customChat({ requestId, custom, messages: [{ role: "user", content: "只回复 OK" }] });
    return { ok: true, received: Boolean(received) };
  } catch (error) {
    return { ok: false, error: error.message };
  } finally {
    chrome.runtime.onMessage.removeListener(listener);
  }
}

async function searchImage(query) {
  const params = new URLSearchParams({
    action: "query", format: "json", generator: "search",
    gsrsearch: String(query || "").slice(0, 180), gsrnamespace: "6", gsrlimit: "6",
    prop: "imageinfo", iiprop: "url|extmetadata", iiurlwidth: "1200"
  });
  const response = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, {
    headers: { "Accept": "application/json" }
  });
  if (!response.ok) throw new Error(`图片搜索失败（${response.status}）`);
  const data = await response.json();
  const pages = Object.values(data.query?.pages || {});
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    const url = info?.thumburl || info?.url;
    if (!info || !url || !/^https:\/\//.test(url)) continue;
    return {
      url,
      sourceUrl: info.descriptionurl || "https://commons.wikimedia.org/",
      license: info.extmetadata?.LicenseShortName?.value || ""
    };
  }
  throw new Error("没有找到合适的开放许可图片");
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;
  if (message.type === "pi:list-models") {
    nativeRequest("list_models", {}, 30000)
      .then((result) => sendResponse({ ok: true, models: result.models || [] }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (message.type === "pi:check") {
    nativeRequest("check", { model: message.model }, 30000)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (message.type === "custom:test") {
    testCustom(message.custom).then(sendResponse);
    return true;
  }
  if (message.type === "llm:start") {
    const task = message.provider === "pi" ? startPiChat(message) : customChat(message);
    task.then(() => sendResponse({ ok: true })).catch((error) => {
      emitChat(message.requestId, "error", { error: error.message });
      sendResponse({ ok: false, error: error.message });
    });
    return true;
  }
  if (message.type === "llm:cancel") {
    const controller = customControllers.get(message.requestId);
    if (controller) controller.abort();
    if (nativeChats.has(message.requestId) && nativePort) {
      nativePort.postMessage({ id: message.requestId, type: "cancel" });
      nativeChats.delete(message.requestId);
    }
    sendResponse({ ok: true });
    return false;
  }
  if (message.type === "image:search") {
    searchImage(message.query)
      .then((image) => sendResponse({ ok: true, image }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  return false;
});
