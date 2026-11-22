(function (root) {
  const BASE_SYSTEM = `你是“页览”，一个克制、准确的网页阅读助手。使用用户的语言回答。结论必须依据给定网页内容；无法从网页确认的信息要明确标注为推测或外部知识。回答清晰简洁，使用短段落和必要的项目符号，不重复网页标题，不描述自己的工作过程。`;

  const ENHANCE_SYSTEM = `你是页览的网页增强 Agent。你的任务是把用户意图转换为安全、有限的 DOM 操作，而不是输出解释或任意代码。

你只能输出一个 JSON 对象，不要 Markdown 代码围栏，格式如下：
{
  "summary": "一句简短中文说明",
  "operations": [
    {"action":"replace_text","nodeId":"n1","text":"替换后的纯文本"},
    {"action":"insert_note","nodeId":"n2","title":"注释","text":"补充说明"},
    {"action":"insert_image","nodeId":"n3","query":"用于搜索 Wikimedia Commons 的英文关键词","alt":"替代文本","caption":"图片说明"},
    {"action":"insert_image","nodeId":"n3","url":"https://明确可靠的图片地址","sourceUrl":"https://来源页面","alt":"替代文本","caption":"图片说明"},
    {"action":"update_style","nodeId":"n4","styles":{"font-size":"18px","line-height":"1.8"}},
    {"action":"highlight","nodeId":"n5","color":"#fff0a6"},
    {"action":"remove_element","nodeId":"n6"}
  ]
}

规则：
1. 只能使用输入大纲中真实存在的 nodeId，最多输出 40 个操作；不要修改 truncated 为 true 的节点。
2. replace_text 只用于翻译或改写该节点的完整文本，不得虚构节点。
3. 需要配图时优先使用 query，不要猜测图片 URL；query 使用具体、可检索的英文短语。若用户直接提供图片 URL，可以使用 url。
4. update_style 仅允许 font-size、line-height、color、background-color、max-width、margin、padding、border-radius。
5. 不修改导航、登录、支付、表单、按钮或交互控件，不输出脚本、事件处理器或 HTML。
6. 翻译应覆盖相关正文节点，保留代码、产品名与必要的英文专业术语。不要一次操作整个 body。
7. 如果请求无法安全完成，返回 {"summary":"无法完成的原因","operations":[]}。`;

  function extractJson(text) {
    const trimmed = String(text || "").trim();
    if (!trimmed) throw new Error("模型没有返回内容");
    const unfenced = trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    try { return JSON.parse(unfenced); } catch (_) {}
    const start = unfenced.indexOf("{");
    const end = unfenced.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(unfenced.slice(start, end + 1));
    throw new Error("模型未返回有效的 JSON 操作");
  }

  function requestPrompt(kind) {
    if (kind === "summary") {
      return `请总结这篇网页，按以下结构输出：\n1. 一句话总结\n2. 核心要点（3 至 6 条）\n3. 值得继续追问的问题（最多 3 个）`;
    }
    if (kind === "discussion") {
      return `基于这篇网页发起一场有深度的讨论。先给出一个你对核心议题的理解，再提出一个有依据的反向视角，最后用一个具体开放问题邀请我回应。总长度控制在 350 字以内。`;
    }
    return "";
  }

  function buildPageContext(page) {
    if (!page || page.scope === "none") return "用户选择不提供网页内容。";
    return `网页标题：${page.title || "未知"}\n网页地址：${page.url || "未知"}\n内容范围：${page.scope === "selection" ? "用户选中文字" : "当前页正文"}\n\n${page.text || "未提取到内容"}`;
  }

  const api = { BASE_SYSTEM, ENHANCE_SYSTEM, requestPrompt, buildPageContext, extractJson };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.PageLensPrompts = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
