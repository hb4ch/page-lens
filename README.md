# 页览 · Page Lens

页览是一款 Chrome 网页阅读助手。你可以在侧边栏总结当前网页、提问和讨论，也可以直接在原页面翻译正文、添加配图和注释，或调整排版。

<img src="docs/sidepanel.png" alt="页览侧边栏，显示当前网页、总结与讨论入口和消息输入框" width="370">

## 功能

- **网页阅读**：一句话总结、核心要点、连续问答和反向视角讨论。
- **双模型通道**：自动发现 Pi Agent 模型并复用其凭证，或配置 OpenAI Chat Completions 兼容 Endpoint。
- **网页增强**：翻译正文、插入注释、搜索并插入 Wikimedia Commons 配图、高亮重点和调整阅读样式。
- **实时与安全**：DOM 操作分批生效；仅允许结构化操作白名单，不执行模型返回的 JavaScript。
- **可撤销**：每批修改保存逆操作，支持撤销最近一批或恢复整个原始页面。
- **流式输出**：Pi 和自定义 Endpoint 均支持流式对话响应。

## 环境要求

- Google Chrome，支持 Manifest V3 与 Side Panel API。
- 使用 Pi 通道时需要本机安装 Node.js 和 [Pi Agent](https://github.com/earendil-works/pi)。
- 自定义 Endpoint 通道不需要 Node.js、Pi 或本机桥接器。

## 安装扩展

1. 克隆仓库：

   ```bash
   git clone git@github.com:hb4ch/page-lens.git
   cd page-lens
   ```

2. 打开 `chrome://extensions`，开启 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择仓库中的 `page-lens/` 目录。
4. 复制扩展的 32 位 ID。

## 连接 Pi Agent

在仓库根目录执行：

```bash
./native-host/install.sh 你的32位扩展ID
```

安装器会：

- 将桥接运行文件安装到 `~/Library/Application Support/PageLens`（Linux 为 `~/.local/share/page-lens`）。
- 注册 Chrome Native Messaging 主机 `com.yelan.pi.bridge`。
- 显式配置 Node.js 和 Pi 的 `PATH`，避免 Chrome 图形界面环境出现 `env: node: No such file or directory`。
- 仅允许当前扩展 ID 连接桥接器。

完全退出并重新打开 Chrome，点击侧边栏右上角的设置图标或输入框下方的模型名称，在 **Pi 模型** 中点击 **刷新**，选择模型并保存。API Key 继续留在 Pi 原配置中，不会复制到扩展。

卸载桥接器：

```bash
./native-host/uninstall.sh
```

## 自定义 Endpoint

在设置页选择 **自定义接口**，填写：

- 完整的 Chat Completions URL，例如 `https://api.openai.com/v1/chat/completions`
- 模型名称
- API Key（可选，仅保存到 `chrome.storage.local`，不同步）

## 使用

点击 Chrome 工具栏中的页览图标打开侧边栏。

- **对话**：点击“总结本页”或“开始讨论”，也可以直接输入问题。上下文可切换为当前页正文、选中文字或不使用网页内容。
- **网页增强**：输入例如“把正文翻译成中文”“给关键章节补充配图”“标出核心论点并添加注释”。修改会实时显示在原网页上。
- **撤销 / 复原**：网页增强模式下，撤销最近一批操作或恢复本页全部修改。刷新网页也会恢复原始页面。

## 隐私与安全边界

- 只有主动总结或发送消息时，网页内容才会发送给所选模型。
- Pi 模型请求通过本机 Native Messaging 桥接器执行；扩展不读取或展示 Pi API Key。
- DOM 工具仅允许文本替换、注释、图片、有限样式、高亮和删除正文节点。
- 禁止任意脚本、事件处理器、表单提交、支付按钮操作及密码字段读取。
- 配图默认通过 Wikimedia Commons 搜索，并在页面中保留来源链接。
- 每次网页增强固定作用于发起请求的标签页，避免切换页面后误改。

## 开发与验证

无需安装 npm 依赖：

```bash
npm run check
npm test
```

测试覆盖 OpenAI 兼容流式响应、Pi Native Messaging 协议、模型列表解析、DOM 操作白名单及扩展清单完整性。

重新生成图标和安装包：

```bash
python scripts/generate_icons.py
python scripts/package.py
```

## 目录结构

```text
page-lens/              Chrome 扩展
  background.js        模型请求、Native Messaging、图片搜索
  content.js           正文与 DOM 节点提取
  sidepanel.*          对话与网页增强界面
  options.*            Pi 与自定义 Endpoint 设置
  lib/dom-ops.js       DOM 操作校验、执行和撤销
native-host/           Pi 本机桥接器及安装脚本
tests/                 Node.js 自动测试
scripts/               图标、诊断与打包工具
```

## 当前边界

- 网页增强目前采用单轮操作计划，不是持续自主浏览的多步 Agent。
- 动态加载内容不会自动重新应用修改。
- 本机桥接安装器目前支持 macOS 和 Linux，尚未提供 Windows 安装脚本。
