const $ = (id) => document.getElementById(id);
let piModels = [];

function selectedProvider() {
  return document.querySelector('input[name="provider"]:checked').value;
}

function updateProviderCards() {
  document.querySelectorAll(".provider-card").forEach((card) => {
    card.classList.toggle("selected", card.querySelector("input").checked);
  });
  const provider = selectedProvider();
  $("pi-settings").classList.toggle("hidden", provider !== "pi");
  $("custom-settings").classList.toggle("hidden", provider !== "custom");
}

function getCustomConfig() {
  return {
    endpoint: $("custom-endpoint").value.trim(),
    model: $("custom-model").value.trim(),
    apiKey: $("custom-key").value
  };
}

async function saveSettings(showMessage = true) {
  const settings = {
    provider: selectedProvider(),
    piModel: $("pi-model").value,
    custom: getCustomConfig()
  };
  await chrome.storage.local.set({ settings });
  updateModelOptions();
  if (showMessage) {
    $("save-status").textContent = "已保存";
    setTimeout(() => { $("save-status").textContent = ""; }, 1800);
  }
}

function updateModelOptions() {
  const current = $("pi-model").value;
  $("pi-model").replaceChildren();
  if (!piModels.length) {
    const option = new Option("未发现模型", "");
    $("pi-model").add(option);
    return;
  }
  piModels.forEach((item) => $("pi-model").add(new Option(item.label, item.id)));
  if (piModels.some((item) => item.id === current)) $("pi-model").value = current;
}

async function loadPiModels(silent = false) {
  $("pi-connection-label").textContent = "正在连接本机桥接服务…";
  $("pi-status-dot").classList.remove("connected");
  if (!silent) $("refresh-pi").disabled = true;
  try {
    const result = await chrome.runtime.sendMessage({ type: "pi:list-models" });
    if (!result.ok) throw new Error(result.error || "无法连接 Pi Agent");
    piModels = result.models || [];
    const settings = (await chrome.storage.local.get("settings")).settings || {};
    updateModelOptions();
    if (settings.piModel && piModels.some((item) => item.id === settings.piModel)) {
      $("pi-model").value = settings.piModel;
    }
    $("pi-connection-label").textContent = `已连接 · 发现 ${piModels.length} 个模型配置`;
    $("pi-status-dot").classList.add("connected");
  } catch (error) {
    piModels = [];
    updateModelOptions();
    $("pi-connection-label").textContent = "桥接器未连接，请查看下方安装说明";
    if (!silent) $("pi-test-result").textContent = error.message;
  } finally {
    $("refresh-pi").disabled = false;
  }
}

async function testPi() {
  const model = $("pi-model").value;
  if (!model) { $("pi-test-result").textContent = "请先选择模型"; return; }
  $("test-pi").disabled = true;
  $("pi-test-result").textContent = "检查中…";
  try {
    const result = await chrome.runtime.sendMessage({ type: "pi:check", model });
    if (!result.ok) throw new Error(result.error || "凭证不可用");
    $("pi-test-result").textContent = "模型凭证可用";
    await saveSettings(false);
  } catch (error) {
    $("pi-test-result").textContent = error.message;
  } finally {
    $("test-pi").disabled = false;
  }
}

async function testCustom() {
  const custom = getCustomConfig();
  if (!custom.endpoint || !custom.model) {
    $("custom-test-result").textContent = "请填写 URL 和模型名称";
    return;
  }
  $("test-custom").disabled = true;
  $("custom-test-result").textContent = "测试中，可能产生少量模型费用…";
  try {
    const result = await chrome.runtime.sendMessage({ type: "custom:test", custom });
    if (!result.ok) throw new Error(result.error || "连接失败");
    $("custom-test-result").textContent = "调用成功";
    await saveSettings(false);
  } catch (error) {
    $("custom-test-result").textContent = error.message;
  } finally {
    $("test-custom").disabled = false;
  }
}

async function init() {
  $("extension-id").textContent = chrome.runtime.id;
  const settings = (await chrome.storage.local.get("settings")).settings || {};
  document.querySelector(`input[name="provider"][value="${settings.provider === "custom" ? "custom" : "pi"}"]`).checked = true;
  if (settings.custom) {
    $("custom-endpoint").value = settings.custom.endpoint || "";
    $("custom-model").value = settings.custom.model || "";
    $("custom-key").value = settings.custom.apiKey || "";
  }
  updateProviderCards();
  await loadPiModels(true);
  if (settings.piModel) $("pi-model").value = settings.piModel;
}

document.querySelectorAll('input[name="provider"]').forEach((input) => input.addEventListener("change", updateProviderCards));
$("save-settings").addEventListener("click", () => saveSettings().catch((error) => { $("save-status").textContent = error.message; }));
$("refresh-pi").addEventListener("click", () => loadPiModels());
$("test-pi").addEventListener("click", testPi);
$("test-custom").addEventListener("click", testCustom);
$("pi-model").addEventListener("change", () => saveSettings(false));
init();
