"use strict";
/**
 * Provider icons for third-party models.
 *
 * Antigravity's native model selector renders `ClientModelConfig.iconDetails`
 * when it is present. The proxy adds those details to injected catalog entries;
 * desktop.js also installs a pure-CSS stylesheet so the selector keeps its icons
 * when a language-server build does not forward the field. Both paths use the
 * same 14px, full-bleed SVG marks as the native picker.
 *
 * The stylesheet only paints existing elements (the selector's reserved
 * `[data-icon]` slot) and a `::before` pseudo-element on the trigger. It never
 * inserts, removes or re-parents a node, so React's reconciliation of the
 * selector is untouched (mutating React-owned children can break
 * reconciliation and blank the view).
 */
const fs = require("node:fs");
const path = require("node:path");
Object.defineProperty(exports, "__esModule", { value: true });
exports.iconStylesheet = exports.iconMap = exports.iconDetails = exports.iconUri = exports.iconFamily = void 0;
const ICON_DIR = path.join(__dirname, "icons");
function loadIcon(file) {
    const svg = fs.readFileSync(path.join(ICON_DIR, file), "utf8").trim();
    if (!/^<svg\b[\s\S]*<\/svg>$/.test(svg))
        throw new Error(`Invalid model icon: ${file}`);
    return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}
const ICONS = Object.freeze({
    claude: loadIcon("claude.svg"),
    openai: loadIcon("openai.svg"),
    gemini: loadIcon("gemini.svg"),
    deepseek: loadIcon("deepseek.svg"),
    qwen: loadIcon("qwen.svg"),
    stepfun: loadIcon("stepfun.svg"),
    kimi: loadIcon("kimi.svg"),
    glm: loadIcon("glm.svg"),
    minimax: loadIcon("minimax.svg"),
    llama: loadIcon("llama.svg"),
    mistral: loadIcon("mistral.svg"),
    ollama: loadIcon("ollama.svg"),
    generic: loadIcon("generic.svg"),
});
const PROVIDER_FAMILY = {
    anthropic: "claude",
    openai: "openai",
    google: "gemini",
    "google-cloudcode": "gemini",
    gemini: "gemini",
    deepseek: "deepseek",
    qwen: "qwen",
    dashscope: "qwen",
    aliyun: "qwen",
    stepfun: "stepfun",
    step: "stepfun",
    kimi: "kimi",
    moonshot: "kimi",
    glm: "glm",
    zhipu: "glm",
    zai: "glm",
    minimax: "minimax",
    meta: "llama",
    llama: "llama",
    mistral: "mistral",
    ollama: "ollama",
};
const FAMILY_PATTERNS = [
    ["claude", /claude|anthropic/i],
    ["openai", /openai|chatgpt|gpt(?:[-_. ]?\d|\b)|codex|\bo[134](?:[-_. ]|$)/i],
    ["deepseek", /deepseek/i],
    ["qwen", /qwen|qianwen|tongyi/i],
    ["stepfun", /stepfun|阶跃|(?:^|[/_. -])step[-_ ]?(?:\d|router)/i],
    ["kimi", /kimi|moonshot/i],
    ["glm", /\bglm[-_ ]?\d|chatglm|zhipu|z[-_. ]?ai\b/i],
    ["minimax", /minimax|abab/i],
    ["llama", /llama|meta[-_ ]?llama/i],
    ["mistral", /mistral|mixtral|codestral|pixtral/i],
    ["ollama", /ollama/i],
    ["gemini", /gemini|gemma|google|palm/i],
];
// The serving provider wins over the model name: a DeepSeek-named model hosted on
// Qwen's endpoint must show the Qwen mark. Resolve the API host first, then the
// provider field, and only fall back to the model name when neither is known.
const HOST_FAMILY = [
    [/(^|\.)deepseek\.com$/i, "deepseek"],
    [/(^|\.)stepfun\.com$/i, "stepfun"],
    [/(^|\.)qianwen(?:ai)?api\.com$/i, "qwen"],
    [/(^|\.)dashscope(?:-intl)?\.aliyuncs\.com$/i, "qwen"],
    [/(^|\.)aliyuncs\.com$/i, "qwen"],
    [/(^|\.)openai\.com$/i, "openai"],
    [/(^|\.)anthropic\.com$/i, "claude"],
    [/generativelanguage\.googleapis\.com$/i, "gemini"],
    [/aiplatform\.googleapis\.com$/i, "gemini"],
    [/(^|\.)moonshot\.(?:cn|ai)$/i, "kimi"],
    [/(^|\.)bigmodel\.cn$/i, "glm"],
    [/(^|\.)zhipuai\.cn$/i, "glm"],
    [/(^|\.)minimax(?:i)?\.(?:com|io)$/i, "minimax"],
    [/(^|\.)mistral\.ai$/i, "mistral"],
];
function hostFamily(apiUrl) {
    if (!apiUrl)
        return undefined;
    let host;
    try {
        host = new URL(String(apiUrl)).hostname;
    }
    catch {
        return undefined;
    }
    for (const [pattern, family] of HOST_FAMILY) {
        if (pattern.test(host))
            return family;
    }
    return undefined;
}
function iconFamily(model) {
    const byHost = hostFamily(model?.apiUrl);
    if (byHost && ICONS[byHost])
        return byHost;
    const provider = String(model?.provider || "").toLowerCase();
    if (PROVIDER_FAMILY[provider])
        return PROVIDER_FAMILY[provider];
    const text = [model?.name, model?.displayName, model?.externalModelName, model?.description]
        .filter(Boolean)
        .join(" ");
    for (const [family, pattern] of FAMILY_PATTERNS) {
        if (pattern.test(text))
            return family;
    }
    return "generic";
}
function iconUri(model) {
    return ICONS[iconFamily(model)];
}
function iconDetails(model) {
    return { uri: iconUri(model) };
}
/** Exact selector labels, including the duplicate-name forms used by the catalog. */
function iconMap(models = []) {
    const map = new Map();
    for (const model of Array.isArray(models) ? models : []) {
        if (!model || model.copyFrom || model.enabled === false)
            continue;
        const base = String(model.displayName || model.name || "").trim();
        if (!base)
            continue;
        const shortName = String(model.name || "").replace(/^models\//, "");
        const labels = [base];
        if (shortName) {
            labels.push(`${base} (${shortName})`, `${base} (${shortName} #2)`, `${base} (${shortName} #3)`);
        }
        const uri = iconUri(model);
        for (const label of labels) {
            if (!map.has(label))
                map.set(label, uri);
        }
    }
    return map;
}
function cssString(value) {
    return String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}
/**
 * Pure-CSS decoration: no DOM writes, no observers, no timers.
 *
 * The selector rows reserve an empty `[data-icon]` slot for the native icon, so
 * the stylesheet paints that slot instead of adding a child node. The trigger
 * has no slot; it gets a `::before` box, which is a pseudo-element and can
 * never appear in the child list React reconciles. Rows and triggers that
 * already show a native `model-selector-icon` are left alone.
 */
function iconStylesheet(iconMap) {
    const entries = [...iconMap.entries()].sort((a, b) => a[0].length - b[0].length);
    if (!entries.length)
        return "";
    const rules = ["/* antigravity-model-patch: model-icons-v2 */"];
    for (const [label, uri] of entries) {
        const value = cssString(label);
        rules.push(`[data-testid="model-selector-item"][data-model-label="${value}"] > [data-icon]:first-child,
[data-testid="model-selector-custom-item"][data-model-label="${value}"] > [data-icon]:first-child {
  background-image: url("${uri}");
  background-position: center;
  background-size: contain;
  background-repeat: no-repeat;
}`);
        rules.push(`[data-testid="model-selector-trigger"][data-model-label="${value}"]:not(:has(> [data-icon]:first-child)):not(:has(> img[data-testid="model-selector-icon"])) {
  padding-left: 6px;
}
[data-testid="model-selector-trigger"][data-model-label="${value}"]:not(:has(> [data-icon]:first-child)):not(:has(> img[data-testid="model-selector-icon"]))::before {
  content: "";
  flex: 0 0 14px;
  width: 14px;
  height: 14px;
  background-image: url("${uri}");
  background-position: center;
  background-size: contain;
  background-repeat: no-repeat;
}`);
    }
    return rules.join("\n");
}
exports.iconFamily = iconFamily;
exports.iconUri = iconUri;
exports.iconDetails = iconDetails;
exports.iconMap = iconMap;
exports.iconStylesheet = iconStylesheet;