# 第三方模型补丁 (Third-Party Model Patch)

把本机 Antigravity 的「第三方模型接入补丁」打包成了一个 Antigravity 插件：
补丁的全部资产（`dist/modelPatch/**` 运行时、锚点编辑定义、preload UI 注入）
都随插件走，Antigravity 每次更新替换 `app.asar` 后，都可以用插件内的工具
**重新应用**，并在 Customizations 页面里看到这个插件。

## 补丁是什么

Antigravity 的模型请求由 `resources/bin/language_server.exe` 发往 Google
Cloud Code 私有 API。本补丁在 Electron 主进程 (`app.asar`) 内插入一层本地代理：

```
language_server.exe
   ──(HTTP, baseURL 被改写)──> 127.0.0.1:50999 (modelPatch 代理)
                                  └─(HTTPS, Bearer)─> 真正的上游
                                        · Google Cloud Code（官方模型）
                                        · DeepSeek / StepFun 等 OpenAI 兼容 API（自定义模型）
```

**补丁的代码全部来自本插件目录，`app.asar` 里只留锚点编辑和两个转发入口。**

| 部分 | 位置 | 说明 |
| --- | --- | --- |
| 运行时 | 本插件 `assets/modelPatch/**`（78 个文件） | 本地代理、OpenAI/Anthropic/Google/Ollama 翻译器、`thoughtSignature` 回放、多账号故障转移、自定义模型管理与加密存储、模型选择器提供商品牌图标、回复模型归属 |
| 依赖 | 宿主 `app.asar/node_modules/electron-log` | 由 asar 内转发入口把 `require("electron-log")` 指回宿主已加载的那一份；插件不再自带副本（第二份会抢 `_ELECTRON_LOG_` IPC 并让主进程崩溃） |
| 转发入口 | `dist/modelPatch/desktop.js`、`dist/modelPatch/proxy.js` | asar 内只有几十行的 generated forwarder，运行时从本插件目录 `require` 真实实现 |
| 主进程编辑 | `dist/main.js` | 安装 desktop 运行时（拦截 `GetAvailableModels` / `SetCloudCodeURL`） |
| 语言服务器编辑 | `dist/languageServer.js` | 启动本地代理，把 `--api_server_url` / `--cloud_code_endpoint` / `--inference_api_server_url` 指向代理 |
| preload 追加 | `dist/preload.js` | 追加自定义模型管理 UI（设置页里的「自定义模型」区） |

转发入口按以下顺序解析真实运行时，找不到会给出明确报错：

1. 环境变量 `ANTIGRAVITY_MODEL_PATCH_DIR`
2. `~/.gemini/config/plugins/third-party-model-patch/assets/modelPatch`

因此 `resources/` 下的 `.antigravity-model-patch`、`app.asar.patched` 之类的
文件与运行时无关，删掉不影响第三方模型接入；本插件也**不往
`resources/` 写任何东西**，唯一的写入是重建 `app.asar` 本身。

自定义模型配置在 `~/.gemini/antigravity/custom_models.json`（API key 以
`enc:` 机器绑定加密存储，建议通过设置界面的 UI 增删，不要手写 key）。

## CLI

`agy` 不走 Electron 补丁，但会读取 `CLOUD_CODE_URL`，并把模型目录和生成请求发到同一个 Cloud Code 代理。本插件用独立端口 `51099` 起一份不依赖桌面进程的代理（不占用桌面的 `50999`），再把 `agy` 指过去。原生 Gemini / Claude 仍走 Google 登录，已启用的自定义模型出现在同一份列表里。

```bat
bin\agy.cmd models
bin\agy.cmd -p "Reply with ok" --model custom-deepseek-flash
```

`bin` 放在用户 PATH 的 `agy\bin` 之前后，直接输入 `agy` 就会走这份代理。OpenCode 的 antigravity-bridge 按绝对路径启动 `agy.exe`，需要在拉起子进程时自行设置 `CLOUD_CODE_URL=http://127.0.0.1:51099`，并先运行 `node scripts/ensure-cli-proxy.cjs --ensure`。

## 使用

```bat
scripts\activate-patch.bat          :: 菜单：应用 / 等待后应用 / 状态 / 校验
```

或直接用 Node（任意 Node 18+）：

```bash
node scripts/apply-model-patch.mjs --status     # 只读状态报告
node scripts/apply-model-patch.mjs --verify     # 校验完整性 + 补丁标记
node scripts/apply-model-patch.mjs --dry-run    # 预演
node scripts/apply-model-patch.mjs --apply      # 应用（需先关闭 Antigravity）
node scripts/apply-model-patch.mjs --apply --force   # 运行中也强制（不推荐）
node scripts/apply-model-patch.mjs --asar <path>      # 指定其它 app.asar
```

退出码：`0` 成功/已应用，`1` 错误，`2` Antigravity 正在运行，`3` 锚点或目标
文件找不到（版本漂移，需人工适配），`4` 校验失败。

## Antigravity 更新后怎么办

更新会整体替换 `app.asar`，补丁随之丢失（自定义模型从设置里消失）。
更新完成后：

1. 运行 `scripts\activate-patch.bat` 选 `1`（自动关闭 → 应用 → 重启）；或
2. 让 agent 调用 `model-patch-manager` 技能重新应用。

补丁应用是幂等的：已应用时再跑一次只会提示 `already applied`。即使标记已存在，
apply 也会刷新 preload 的 `appendFile` 内容，避免插件运行时资产更新后仍加载旧 blob。
每次应用前会自动备份 `app.asar.model-patch-<version>.bak`（每个版本一份），
回退就是用备份覆盖 `app.asar`。

## 与「更新修复」守护的关系

本机另有一个常驻守护（`Antigravity Update Fix` 计划任务）修复更新器的
「无法关闭」竞态，它就地改写 `dist/ipcHandlers.js` / `dist/updater.js`
（字节数不变，不改头部哈希）。两者文件不重叠，顺序无关；本插件的 apply
会重建整个 asar 并刷新所有 integrity 哈希，恰好会把守护留下的过期哈希
一并修正。

## 资产

```
third-party-model-patch/
├── plugin.json                  # 插件清单（Customizations 页面可见）
├── README.md
├── bin/
│   └── agy.cmd                   # CLI 包装器：确保 51099 代理后启动官方 agy.exe
├── assets/
│   ├── logo.svg
│   ├── patches.json             # 锚点编辑定义（main.js / languageServer.js / preload.js）
│   ├── preload-inject.js        # 追加到 preload.js 的 UI 注入 blob
│   └── modelPatch/**            # 78 个补丁运行时文件（真实实现，随插件走）
├── scripts/
│   ├── apply-model-patch.mjs    # 纯 Node 重打补丁器（无第三方依赖）
│   ├── rebuild-assets.mjs       # 维护：从 clean/patched asar 重新生成 assets
│   ├── test-forwarder.mjs       # 自检：forwarder 语法 + 真实 require 链路
│   ├── test-thinking.mjs        # 自检：思考能力识别 + 档位映射 + reasoning_effort
│   ├── test-model-icons.mjs     # 自检：品牌图标识别 + 目录元数据/CSS 装饰
│   ├── test-response-attribution.mjs # 自检：每次回复/fallback 的实际模型归属
│   ├── test-proxy-performance.mjs # 自检：回放、预算与真实 loopback SSE 传输
│   ├── cleanup-effort-variants.mjs # 清理旧版按档位复制的重复模型条目
│   ├── ensure-cli-proxy.cjs     # CLI：确保独立代理在 51099 监听
│   ├── stubs/                  # CLI 代理所需的 electron / electron-log 桩
│   ├── patch-guardian.cjs       # 常驻守护：更新后自动重打两个补丁（开机自启）
│   ├── activate-patch.ps1
│   └── activate-patch.bat
├── skills/model-patch-manager/SKILL.md
└── rules/AGENTS.md
```

自检（不启动 Antigravity，用桩 `electron` 走通 require 链）：

```bat
node scripts\test-forwarder.mjs
node scripts\test-thinking.mjs
node scripts\test-model-icons.mjs
node scripts\test-response-attribution.mjs
node scripts\test-proxy-performance.mjs
```

## 模型图标

第三方模型在原生模型选择器里会自动显示提供商品牌图标，尺寸、缩进与间距对齐内置模型
（列表行填充原生 `[data-icon]` 槽位；输入框触发器使用 `padding-left: 6px` + `16px` 图标盒内嵌 `12px` 图标，匹配内置 Google 图标的左缩进与文字间距，左右主题通用）。图标**严格跟随实际提供商**（不再按模型名猜测）：
先按 `apiUrl` 的 API 主机识别（如 `api.deepseek.com`、`api.kimi.com` / `api.moonshot.ai`、
`token-plan.maas.qianwenaiapi.com`、`api.stepfun.com`、`openrouter.ai`、`api.siliconflow.cn`），
再按 `provider` 字段识别；因此来自 Moonshot 的 `Kimi K3.1 Pro` 显示 Moonshot 图标，
阿里云百炼/千问平台托管的 `deepseek-*` 显示阿里云图标，Anthropic / Google / Z.AI 等均使用各自提供商图标，
未知中转站或 `custom` 未识别到提供商时回退为中性默认图标（`generic.svg`）。

代理把 `iconDetails` 写入注入的模型目录，优先走原生渲染。由于模型选择器实际渲染在
Hub 的 `WebContentsView`（而非顶层窗口），桌面运行时通过 `web-contents-created`
定位真实 Hub 文档并用 `insertCSS` 注入一张纯样式表：行内预留的图标位直接着色，
触发器无原生槽位时用 `::before` 伪元素补一个 `16px` 图标盒（内嵌 `12px` 居中图标，有原生 `<img>` 时同步设置 `16px` + `2px` 内边距以保持对齐）。样式表不新增、删除
或移动任何 DOM 节点，也不注册 `MutationObserver` / 定时器，因此不会干扰 React 对
选择器的协调，更不会影响思考强度滑条——早期版本往 React 管理的节点里插入 `<img>`
并定期重扫，切换模型或菜单重渲染时会破坏 React 协调，可能表现为模型选择器黑屏/卡死。
图标素材位于 `assets/modelPatch/icons/`，自检：`node scripts/test-model-icons.mjs`。

## 思考强度（thinking level）

DeepSeek V4/Flash 与 StepFun Step 5 / 3.7 / 3.5 / router 都是推理模型，但它们的
模型 id 不含 `thinking`/`reasoning` 字样，早期版本的能力探测把它们判成
「不支持思考」，于是原生界面不显示思考档位选择器。现在：

- `proxy/modelUtils.js` 把这些家族识别为思考模型，目录向原生 IDE 声明
  `supportsThinking: true`（也可用模型配置里的 `supportsThinking` 显式覆盖）。
- **档位按模型原生划分**：DeepSeek 用 `default / none / low / high / max`；
  Step 5 正式版用 `default / low / medium / high / xhigh / max`，Step 5 Preview
  和 Step 3.7 Flash 用 `default / low / medium / high`，Step 3.5 Flash 用
  `default / low / high`；Qwen4-Max 用 `default / none / low / high / xhigh`，
  Qwen3.8 Max/Flash 用 `default / none / low / medium / xhigh`；其他 OpenAI
  兼容推理模型默认 `default / low / medium / high`。其中 `default` 表示
  「不发送任何思考参数」，`none` 表示关闭思考。具体集合可用模型配置的
  `reasoningLevels` 数组覆盖。
- `proxy/requestOptions.js` 把档位翻译成请求参数：DeepSeek 额外发送
  `thinking: {type: enabled}` 并在思考模式下移除 `temperature` /
  `presence_penalty` / `frequency_penalty`；`none` 翻译为
  `thinking: {type: disabled}` 而不是非法的 `reasoning_effort`；`default`
  则不发送任何思考参数。
- 覆盖优先级：**滑条按会话写入的档位 > 本回合原生 `thinkingConfig` >
  模型保存的 `reasoningEffort`**。没有滑条覆盖时才读取
  `generationConfig.thinkingConfig`（`readNativeRequestEffort`）。
- 目录对每个模型**只广告一行**（`proxy.js` 过滤掉所有带 `copyFrom` 的条目）。
  原生选择器只认 `low/medium/high/xhigh/max` 五种标签，`none`/`minimal`/
  `default` 无法做成档位子菜单，做成副本只会变成重复的独立行，因此档位完全
  交给滑条。

### 档位接口与 Codex 滑条

调度器（滑条）通过两个 loopback 接口读取/写入档位，代理按会话把档位合并进
发往上游的请求：

| 方法与路径 | 作用 |
| --- | --- |
| `GET /plugin/effort/levels?conversationId=…` | 返回每个模型的 `levels`、`current` |
| `POST /plugin/effort` | `{"model","level","conversationId"}`，校验档位属于该模型后落盘 |

- 档位按会话保存在 `~/.gemini/antigravity/effort_overrides.json`（只含模型名与
  档位 token，无密钥），同时记录「该模型最后一次选择」作为会话 id 对不上时的
  兜底。
- 接口只接受 loopback 调用方；来源页（`https://127.0.0.1:<LS 端口>`）由
  `loopbackSecurity.js` 的白名单放行，并回显 CORS 头供滑条页面使用。
- 滑条插件读取 `/plugin/effort/levels` 后按模型渲染分档点，拖动/按键时 POST
  新档位；不再切换模型，也不再需要档位副本。
- Claude、Gemini 与第三方模型统一使用同一套 Codex 滑动条主题：轨道、圆钮、
  颜色、星尘/能量动效和交互状态保持一致，不再为 Claude 切换独立配色。
- 旧版本生成过 `Name (low)` 之类的副本，升级后运行一次
  `node scripts\cleanup-effort-variants.mjs`（关闭 Antigravity）即可清掉；
  残留副本虽不会出现在列表中，但保留在配置里没有意义。

调试：设 `AG_PATCH_TRACE=1` 启动 Antigravity，会在插件目录 `.trace.log` 记录
每回合命中的滑条覆盖值，以及最终发给上游的 `reasoning_effort` / `thinking`。

## 回复模型归属与模型选择器

- Antigravity 每次回复下方都会在原生 Copy / Fork Conversation 操作栏旁显示**本次实际生效的模型名**
  （覆盖内置 Google / Claude 模型、当前自定义模型及历史已删除自定义模型）。
  第三方模型请求由代理在非流式响应和每个流式响应块中写入标准 `modelVersion` 字段，取值来自实际生效模型的
  `displayName`（回退 `externalModelName` / `name`）；重试或 fallback 后显示 fallback 模型，而不是当前选择。
  对思考模型，标签还会显示本次请求实际采用的档位，如 `Kimi K3.1 Pro (High)`、`Step-5 (XHigh)`；
  `None` 表示关闭思考，`Default` 表示未向上游指定具体档位。档位取自最终翻译后的请求，支持会话滑条覆盖、
  原生档位和 fallback 各自配置；旧记录不回填当前档位，切换滑条也不会改写已有回复。
- 为让历史与内置回复也能正确归属，`responseAttribution.js` 合并四路映射：`response_attributions.json`
  中的 SHA-256 指纹记录（最多 500 条）与代理缓存的原生目录（`nativeModels`）、已删除自定义模型历史（`customHistory`
  及 `custom_model_identities.json`）、渲染进程 Redux/Fiber 实时模型表，以及内置枚举兜底表。**不保存提示词、
  回复正文、思考正文、工具调用内容、密钥或 URL**；且会在 Redux 模型目录异步加载完成后自动刷新所有已渲染页脚。
- 页脚标签通过现有操作行的属性与 CSS 渲染，不增删 React 子节点；同时写入 `role="group"` 与
  `aria-label`，让屏幕阅读器也能读到模型名。CSS 伪元素文本对辅助技术隐藏，避免重复朗读。
  Copy、Fork、反馈按钮和时间戳保持原生行为。
- 模型选择器容器一出现就由微任务创建搜索框，不等模型列表文字异步加载；下一帧用
  `requestAnimationFrame` 聚焦，避免原生菜单首项抢焦点。不再等待设置区注入的 150ms 防抖。
  过滤、Escape、Enter 和 ArrowDown 行为保持不变。
- 相关回归自检：`node scripts\test-response-attribution.mjs`。

## 验证记录（2026-12-13，2.40.0）

- 运行时 payload 78 文件；`app.asar` 7,984,915 字节，asar integrity 821 文件 0 bad，
  两个 forwarder 与全部补丁标记齐全。
- `test-model-icons.mjs`、`test-forwarder.mjs`、`test-thinking.mjs`、
  `test-response-attribution.mjs`（18 项）与滑条 `test-shared-theme.cjs` 全部通过。
- 实时加载当前会话全部已渲染回复后，UIA 检查到 6 个原生操作行，全部带模型名，
  无裸 `Response actions`：4 个 `Gemini 4 Hydrogen (XHigh)`、2 个 `Step-5`；
  Copy、反馈按钮和时间戳均保持原生行为。
- 归属文件包含 28 个原生模型映射与 1 条已删除自定义模型历史；记录字段校验为
  纯哈希/标签/时间戳元数据，不含提示词或回复正文。
- 重启后实时归属记录已出现 41 条带思考档位的标签，最新为 `Step-5 (Max)`；同时
  `customHistory` 保留不含档位的 `Step-5` / `Kimi K3.1 Pro` 基础名，说明档位来自本次
  实际请求且不会污染历史模型名。
- 本轮回复完成后，UIA 文本树在最新回复底部检测到可见 `Step-5 (Max)`；旧回复仍显示
  `Step-5`，未随当前档位改写。
- 真实菜单切换 Claude → Gemini → Step-5，滑条档位上限分别为 2 / 3 / 5（3 / 4 / 6 档），
  几何尺寸一致，旧 Step-5 回复标签保持不变。

## 版本更新与自动修复（patch-guardian）

**为什么更新后功能会消失？** 两个插件都是通过改写 `resources/app.asar` 安装的
（模型补丁写入 forwarder + 锚点编辑，滑条内联 preload payload）。Antigravity 官方
更新会**整体替换 app.asar**，于是-archive 内的钩子被清掉；而真正的运行时在插件目录
里，不受影响。所以更新后只需把钩子重新写回，无需改任何插件代码。

**滑条内联副本必须同步：** `assets/preload-inject.js` 内联了一份
`antigravity-codex-effort-slider` 的 `lib/client.js`。2026-12-04 的「切换模型后整个
Hub 黑屏卡死」修复（滑条不再 `removeChild` / 改写 React 渲染的档位 span，改为隐藏原生
span + 自有 span 承载文字）就在那份代码里。改完滑条后先跑
`node ..\antigravity-codex-effort-slider\assets\sliderPatch\tools\sync-model-patch-embed.cjs`
再重打两个补丁，否则模型补丁会把旧滑条代码覆盖回来、黑屏复发。

**自动修复：** `scripts/patch-guardian.cjs` 是一个常驻守护进程（开机经 HKCU Run
自启，无需管理员），监视 `app.asar` 的修改时间。一旦发现它被替换且补丁标记缺失：

- 若 Antigravity **关闭**（官方更新安装时会先退出应用），立即重跑
  `apply-model-patch.mjs --apply` 与滑条 `patch-asar.cjs`，下一次启动即带补丁。
- 若 Antigravity **正在运行**且是更新后的新鲜启动（进程启动 < 3 分钟），守护进程会
  **自动重启一次**应用进入已补丁状态——更新后无需手动退出/重开。
- 若是已运行较久的会话，则等待其自然退出后再补补丁并重新拉起，不打断当前工作。

它只在应用关闭时写盘，且做防抖与异常隔离（单轮出错不会导致守护进程退出），不会与
运行中的实例或更新器抢文件。

```bat
node scripts\patch-guardian.cjs --install-task   :: 注册开机自启（HKCU Run，无需管理员）
node scripts\patch-guardian.cjs --remove-task    :: 移除自启
node scripts\patch-guardian.cjs --once           :: 手动单次检查/修复
node scripts\patch-guardian.cjs                  :: 前台常驻（调试）
```

日志在 `scripts/patch-guardian.log`。滑条另有 `tools/auto-heal.cjs` 可在运行中生成
待替换包、退出时自动覆盖，二者互补。

> 若某次大版本更新改动了锚点代码（`assets/patches.json` 的 anchor 失配），
> `--apply` 会报错提示；届时才需要人工更新锚点。2.32.2 → 2.33.0 → 2.34.0 锚点均未变，
> 守护进程已验证可全自动修复（含更新后自动重启）。

## 验证记录（2026-11-18，2.32.2）

- `test-forwarder.mjs`：两个 forwarder 均解析到插件内真实实现，
  `desktop.js → install`，`proxy.js → setLanguageServerPortResolver,
  loadCustomModels, startProxy, stopProxy, getProxyPort`；
- 从干净备份重建的 asar 与厂商补丁版 **1111/1111 个文件逐字节一致**；
- 重建后 764 个打包条目 integrity 全部通过；3 个编辑文件 `node --check` 通过；
- 应用后代理在 `127.0.0.1:50999` 监听，3 个自定义模型（DeepSeek-V4.1-Flash /
  DeepSeek-V4-Pro / Step 5 Preview）在设置中可见。
- `test-thinking.mjs`：DeepSeek/StepFun 推理模型被识别为思考模型；原生档位
  映射正确；OpenAI 格式按模型下发 `reasoning_effort`（DeepSeek 额外处理
  `thinking` 开关与采样参数）；每个模型的档位集合、`default/none` 语义、
  `reasoningLevels` 校验、会话级覆盖持久化均通过。

## 验证记录（2026-11-19，2.33.0 更新后）

- 官方更新整体替换 app.asar 后两插件钩子丢失（`--verify` 报 markers missing）；
  锚点（main/languageServer/preload）在 2.33.0 仍匹配，无需改插件代码。
- 手动 `--apply` + 滑条 `patch-asar` 恢复，`--verify` 781 文件 integrity 0 bad。
- `patch-guardian.cjs` 模拟更新（换入干净 2.33.0 asar、应用关闭）后**自动**重打两个
  补丁并回到 healthy，全程无手动干预；开机自启已注册（HKCU Run）。

## 许可与署名

Apache License 2.0（见 `LICENSE`）。`assets/modelPatch/` 运行时改编自
[vahapogut/antigravity-add-model](https://github.com/vahapogut/antigravity-add-model)
（Apache-2.0），详见 `NOTICE`。forwarder 打包、重打补丁工具与思考强度支持为
本项目的修改/新增。

> 免责声明：这是社区维护的非官方集成，与 Google 无关联、未获其背书。
> 补丁通过改写本机 `app.asar` 实现，Antigravity 官方更新可能使其失效，
> 用后请自行验证；请遵守所接入模型服务商的使用条款。
