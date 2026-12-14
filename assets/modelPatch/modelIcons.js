"use strict";
/**
 * Provider icons for third-party models.
 *
 * Antigravity's native model selector renders `ClientModelConfig.iconDetails`
 * when it is present. The proxy adds those details to injected catalog entries;
 * desktop.js also installs a pure-CSS stylesheet so the selector keeps its icons
 * when a language-server build does not forward the field. Rows fill the 14px
 * `[data-icon]` slot, and the input trigger aligns its 12px mark inside the
 * native 16px icon box (`padding-left: 6px`) to match built-in Google models.
 *
 * The stylesheet only paints existing elements (the selector's reserved
 * `[data-icon]` slot) and a `::before` pseudo-element on the trigger. It never
 * inserts, removes or re-parents a node, so React's reconciliation of the
 * selector is untouched (mutating React-owned children can break
 * reconciliation and blank the view).
 */
const fs = require("node:fs");
const path = require("node:path");
const reasoningLevels_1 = require("./proxy/reasoningLevels");
Object.defineProperty(exports, "__esModule", { value: true });
exports.iconStylesheet = exports.iconBaseMap = exports.iconMap = exports.iconDetails = exports.iconUri = exports.iconFamily = void 0;
const ICON_DIR = path.join(__dirname, "icons");
function loadIcon(file) {
    const svg = fs.readFileSync(path.join(ICON_DIR, file), "utf8").trim();
    if (!/^<svg\b[\s\S]*<\/svg>$/.test(svg))
        throw new Error(`Invalid model icon: ${file}`);
    return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}
const ICONS = Object.freeze({
    openai: loadIcon("openai.svg"),
    anthropic: loadIcon("anthropic.svg"),
    google: loadIcon("google.svg"),
    openrouter: loadIcon("openrouter.svg"),
    cloudflare: loadIcon("cloudflare.svg"),
    together: loadIcon("together.svg"),
    huggingface: loadIcon("huggingface.svg"),
    sambanova: loadIcon("sambanova.svg"),
    siliconflow: loadIcon("siliconflow.svg"),
    novita: loadIcon("novita.svg"),
    alibabacloud: loadIcon("alibabacloud.svg"),
    deepseek: loadIcon("deepseek.svg"),
    moonshot: loadIcon("moonshot.svg"),
    fireworks: loadIcon("fireworks.svg"),
    groq: loadIcon("groq.svg"),
    mistral: loadIcon("mistral.svg"),
    cerebras: loadIcon("cerebras.svg"),
    nvidia: loadIcon("nvidia.svg"),
    minimax: loadIcon("minimax.svg"),
    opencode: loadIcon("opencode.svg"),
    zai: loadIcon("zai.svg"),
    xai: loadIcon("xai.svg"),
    ollama: loadIcon("ollama.svg"),
    lmstudio: loadIcon("lmstudio.svg"),
    vllm: loadIcon("vllm.svg"),
    stepfun: loadIcon("stepfun.svg"),
    bedrock: loadIcon("bedrock.svg"),
    azure: loadIcon("azure.svg"),
    perplexity: loadIcon("perplexity.svg"),
    cohere: loadIcon("cohere.svg"),
    generic: loadIcon("generic.svg"),
});
const PROVIDER_FAMILY = {
    openai: "openai",
    anthropic: "anthropic",
    google: "google",
    "google-cloudcode": "google",
    gemini: "google",
    openrouter: "openrouter",
    "workers-ai": "cloudflare",
    cloudflare: "cloudflare",
    together: "together",
    huggingface: "huggingface",
    sambanova: "sambanova",
    siliconflow: "siliconflow",
    siliconcloud: "siliconflow",
    novita: "novita",
    dashscope: "alibabacloud",
    aliyun: "alibabacloud",
    alibabacloud: "alibabacloud",
    bailian: "alibabacloud",
    qwen: "alibabacloud",
    deepseek: "deepseek",
    kimi: "moonshot",
    moonshot: "moonshot",
    moonshotai: "moonshot",
    fireworks: "fireworks",
    groq: "groq",
    mistral: "mistral",
    codestral: "mistral",
    cerebras: "cerebras",
    nvidia: "nvidia",
    minimax: "minimax",
    opencode: "opencode",
    zen: "opencode",
    "opencode-go": "opencode",
    zai: "zai",
    zhipu: "zai",
    glm: "zai",
    xai: "xai",
    ollama: "ollama",
    lmstudio: "lmstudio",
    vllm: "vllm",
    stepfun: "stepfun",
    step: "stepfun",
    bedrock: "bedrock",
    azure: "azure",
    perplexity: "perplexity",
    cohere: "cohere",
};
// Resolve strictly by the serving provider: API endpoint host first, then the
// configured provider field, otherwise fall back to the neutral generic mark
// (never guess from the model name).
const HOST_FAMILY = [
    [/(^|\.)openai\.com$/i, "openai"],
    [/(^|\.)anthropic\.com$/i, "anthropic"],
    [/(^|\.)googleapis\.com$/i, "google"],
    [/(^|\.)openrouter\.ai$/i, "openrouter"],
    [/(^|\.)cloudflare\.com$/i, "cloudflare"],
    [/(^|\.)together\.(?:ai|xyz)$/i, "together"],
    [/(^|\.)huggingface\.co$/i, "huggingface"],
    [/(^|\.)sambanova\.ai$/i, "sambanova"],
    [/(^|\.)siliconflow\.(?:com|cn)$/i, "siliconflow"],
    [/(^|\.)novita\.ai$/i, "novita"],
    [/(^|\.)aliyuncs\.com$/i, "alibabacloud"],
    [/(^|\.)aliyun\.com$/i, "alibabacloud"],
    [/(^|\.)qianwen(?:ai)?api\.com$/i, "alibabacloud"],
    [/(^|\.)deepseek\.com$/i, "deepseek"],
    [/(^|\.)moonshot\.(?:cn|ai)$/i, "moonshot"],
    [/(^|\.)kimi\.com$/i, "moonshot"],
    [/(^|\.)fireworks\.ai$/i, "fireworks"],
    [/(^|\.)groq\.com$/i, "groq"],
    [/(^|\.)mistral\.ai$/i, "mistral"],
    [/(^|\.)cerebras\.ai$/i, "cerebras"],
    [/(^|\.)nvidia\.com$/i, "nvidia"],
    [/(^|\.)minimax(?:i)?\.(?:com|io|chat)$/i, "minimax"],
    [/(^|\.)opencode\.ai$/i, "opencode"],
    [/(^|\.)z\.ai$/i, "zai"],
    [/(^|\.)bigmodel\.cn$/i, "zai"],
    [/(^|\.)zhipuai\.cn$/i, "zai"],
    [/(^|\.)x\.ai$/i, "xai"],
    [/(^|\.)stepfun\.com$/i, "stepfun"],
    [/^bedrock(?:-runtime)?\.[^.]+\.amazonaws\.com$/i, "bedrock"],
    [/\.openai\.azure\.com$/i, "azure"],
    [/\.services\.ai\.azure\.com$/i, "azure"],
    [/\.cognitiveservices\.azure\.com$/i, "azure"],
    [/(^|\.)perplexity\.ai$/i, "perplexity"],
    [/(^|\.)cohere\.(?:com|ai)$/i, "cohere"],
];
function hostFamily(apiUrl) {
    if (!apiUrl)
        return undefined;
    let url;
    try {
        url = new URL(String(apiUrl));
    }
    catch {
        return undefined;
    }
    const host = url.hostname;
    if ((host === "localhost" || host === "127.0.0.1" || host === "[::1]") && url.port === "11434")
        return "ollama";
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
    const provider = String(model?.provider || "").trim().toLowerCase();
    if (PROVIDER_FAMILY[provider] && ICONS[PROVIDER_FAMILY[provider]])
        return PROVIDER_FAMILY[provider];
    return "generic";
}
function iconUri(model) {
    return ICONS[iconFamily(model)];
}
function iconDetails(model) {
    return { uri: iconUri(model) };
}
const EFFORT_LABELS = {
    default: "Default",
    none: "None",
    minimal: "Minimal",
    low: "Low",
    medium: "Medium",
    high: "High",
    xhigh: "XHigh",
    max: "Max",
};
/** Exact selector labels, including duplicate names and the trigger's effort suffix. */
function iconMap(models = [], options = {}) {
    const includeEffort = options.includeEffort !== false;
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
        if (includeEffort) {
            for (const level of (0, reasoningLevels_1.levelsForModel)(model)) {
                const effort = EFFORT_LABELS[level];
                if (effort)
                    labels.push(`${base} ${effort}`);
            }
        }
        const uri = iconUri(model);
        for (const label of labels) {
            if (!map.has(label))
                map.set(label, uri);
        }
    }
    return map;
}
/** Only base labels: Antigravity 2.40 effort-group rows use data-model-base. */
function iconBaseMap(models = []) {
    return iconMap(models, { includeEffort: false });
}
function cssString(value) {
    return String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}
/**
 * Pure-CSS decoration: no DOM writes, no observers, no timers.
 *
 * The selector rows reserve an empty `[data-icon]` slot for the native icon, so
 * the stylesheet paints that slot instead of adding a child node. The trigger
 * has no slot when native `iconDetails` is omitted; it gets a `16px` `::before`
 * box (`background-size: 12px`, `padding-left: 6px`), which mirrors the built-in
 * Google trigger geometry (`w-4 h-4` + inner mark padding + `gap-1`). Rows keep
 * their native `[data-icon]` styling untouched, and triggers with a native
 * `model-selector-icon` `<img>` get matching `16px` / `2px`-inset sizing so both
 * render paths align identically without breaking React reconciliation.
 */
function iconStylesheet(iconMap, rowIconMap = iconMap) {
    const entries = [...iconMap.entries()].sort((a, b) => a[0].length - b[0].length);
    const rowEntries = rowIconMap === iconMap ? entries : [...rowIconMap.entries()].sort((a, b) => a[0].length - b[0].length);
    if (!entries.length)
        return "";
    const rules = ["/* antigravity-model-patch: model-icons-v3 */"];
    for (const [label, uri] of entries) {
        const value = cssString(label);
        rules.push(`[data-testid="model-selector-item"][data-model-label="${value}"] > [data-icon]:first-child,
[data-testid="model-selector-custom-item"][data-model-label="${value}"] > [data-icon]:first-child {
  background-image: url("${uri}");
  background-position: center;
  background-size: contain;
  background-repeat: no-repeat;
}`);
        rules.push(`[data-testid="model-selector-trigger"][data-model-label="${value}"]:not(:has(> [data-icon]:first-child)):not(:has(img[data-testid="model-selector-icon"])) {
  padding-left: 6px;
}
[data-testid="model-selector-trigger"][data-model-label="${value}"]:not(:has(> [data-icon]:first-child)):not(:has(img[data-testid="model-selector-icon"]))::before {
  content: "";
  flex: 0 0 16px;
  width: 16px;
  height: 16px;
  pointer-events: none;
  background-image: url("${uri}");
  background-position: center;
  background-size: 12px 12px;
  background-repeat: no-repeat;
}
[data-testid="model-selector-trigger"][data-model-label="${value}"]:has(img[data-testid="model-selector-icon"]) {
  padding-left: 6px;
}
[data-testid="model-selector-trigger"][data-model-label="${value}"] img[data-testid="model-selector-icon"] {
  box-sizing: border-box;
  flex-shrink: 0;
  width: 16px;
  height: 16px;
  padding: 2px;
  object-fit: contain;
}`);
    }
    // Antigravity 2.40 replaced the single-model rows with effort groups. The
    // reserved slot is now a grandchild of the row, keyed by data-model-base.
    for (const [label, uri] of rowEntries) {
        const value = cssString(label);
        rules.push(`[data-testid="model-selector-effort-group-row"][data-model-base="${value}"] > span:first-child > [data-icon]:first-child {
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
exports.iconBaseMap = iconBaseMap;
exports.iconStylesheet = iconStylesheet;