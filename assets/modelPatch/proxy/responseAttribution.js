"use strict";
/**
 * Per-response model attribution storage and lookup for custom models.
 *
 * Stores only cryptographic fingerprints (SHA-256 of normalized response text,
 * thought text, or tool call IDs) alongside the primary model name and effective
 * model label (including fallbacks). Raw prompts and responses are never stored.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.responseModelVersion = responseModelVersion;
exports.normalizeAttributionText = normalizeAttributionText;
exports.hashAttributionSignal = hashAttributionSignal;
exports.collectPartSignals = collectPartSignals;
exports.fingerprintsFromSignals = fingerprintsFromSignals;
exports.configure = configure;
exports.reset = reset;
exports.dataFilePath = dataFilePath;
exports.recordAttribution = recordAttribution;
exports.recordNativeCatalog = recordNativeCatalog;
exports.getResponseAttributionsSnapshot = getResponseAttributionsSnapshot;
exports.findAttributionMatch = findAttributionMatch;

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const node_crypto_1 = require("node:crypto");
const modelStore = require("../modelStore");
const modelIdentity_1 = require("../modelIdentity");

const VERSION = 1;
const MAX_RECORDS = 500;
const HASH_HEX_LENGTH = 32;
const NATIVE_MODEL_ENUM_BY_KEY = {
    CHAT_20706: 235,
    GOOGLE_GEMINI_2_5_PRO: 246,
    CHAT_23310: 269,
    CLAUDE_4_SONNET: 281,
    CLAUDE_4_SONNET_THINKING: 282,
    CLAUDE_4_OPUS: 290,
    CLAUDE_4_OPUS_THINKING: 291,
    GOOGLE_GEMINI_2_5_FLASH: 312,
    GOOGLE_GEMINI_2_5_FLASH_THINKING: 313,
    GOOGLE_GEMINI_TRAINING_POLICY: 323,
    GOOGLE_GEMINI_INTERNAL_BYOM: 326,
    GOOGLE_GEMINI_FOR_GOOGLE_2_5_PRO: 327,
    GOOGLE_GEMINI_NEMOSREEF: 328,
    GOOGLE_GEMINI_2_5_FLASH_THINKING_TOOLS: 329,
    GOOGLE_GEMINI_2_5_FLASH_LITE: 330,
    GOOGLE_GEMINI_2_5_PRO_EVAL: 331,
    GOOGLE_GEMINI_2_5_FLASH_IMAGE_PREVIEW: 332,
    CLAUDE_4_5_SONNET: 333,
    CLAUDE_4_5_SONNET_THINKING: 334,
    GOOGLE_GEMINI_COMPUTER_USE_EXPERIMENTAL: 335,
    GOOGLE_GEMINI_HORIZONDAWN: 336,
    GOOGLE_GEMINI_PUREPRISM: 337,
    GOOGLE_GEMINI_GENTLEISLAND: 338,
    GOOGLE_GEMINI_RAINSONG: 339,
    CLAUDE_4_5_HAIKU: 340,
    CLAUDE_4_5_HAIKU_THINKING: 341,
    OPENAI_GPT_OSS_120B_MEDIUM: 342,
    GOOGLE_GEMINI_ORIONFIRE: 343,
    GOOGLE_GEMINI_INTERNAL_TAB_FLASH_LITE: 344,
    GOOGLE_GEMINI_INTERNAL_TAB_JUMP_FLASH_LITE: 345,
    GOOGLE_JARVIS_PROXY: 346,
    GOOGLE_GEMINI_COSMICFORGE: 347,
    GOOGLE_GEMINI_RIFTRUNNER: 348,
    GOOGLE_JARVIS_V4S: 349,
    GOOGLE_GEMINI_INFINITYJET: 350,
    GOOGLE_GEMINI_INFINITYBLOOM: 351,
    GOOGLE_GEMINI_RIFTRUNNER_THINKING_LOW: 352,
    GOOGLE_GEMINI_RIFTRUNNER_THINKING_HIGH: 353,
    GOOGLE_GEMINI_EXAMPLE_GEMAX_SAMPLER: 354,
};

let configuredDirectory = null;
let cachedState = null;
let loadedStamp = "";

const RESPONSE_EFFORT_LABELS = {
    auto: "Default",
    default: "Default",
    none: "None",
    off: "None",
    minimal: "Minimal",
    low: "Low",
    medium: "Medium",
    high: "High",
    xhigh: "XHigh",
    max: "Max",
};
const TRAILING_EFFORT_PATTERN = /\s*\((?:auto|default|none|off|minimal|low|medium|high|xhigh|max)\)\s*$/i;

/** Canonical human-readable label for a custom model response. */
function responseModelVersion(model) {
    const candidates = [model?.displayName, model?.externalModelName, model?.name];
    for (const candidate of candidates) {
        if (typeof candidate !== "string" || !candidate.trim())
            continue;
        const base = candidate.trim().replace(/^models\//, "");
        const effort = typeof model?.responseReasoningEffort === "string"
            ? RESPONSE_EFFORT_LABELS[model.responseReasoningEffort.trim().toLowerCase()]
            : undefined;
        // Effort-copy display names may already contain a stale level. Replace it
        // with the level that was actually sent for this response.
        return effort ? `${base.replace(TRAILING_EFFORT_PATTERN, "")} (${effort})` : base;
    }
    return "";
}

function normalizeAttributionText(value) {
    return typeof value === "string" ? value.replace(/\r\n/g, "\n").trim() : "";
}

function hashAttributionSignal(kind, value) {
    const normalized = normalizeAttributionText(value);
    if (!normalized)
        return "";
    const digest = (0, node_crypto_1.createHash)("sha256")
        .update(`${kind}:${normalized}`, "utf8")
        .digest("hex")
        .slice(0, HASH_HEX_LENGTH);
    return `${kind}:${digest}`;
}

function collectPartSignals(parts, target = { responseText: "", thinkingText: "", toolCallIds: [] }) {
    if (!Array.isArray(parts))
        return target;
    for (const part of parts) {
        if (!part || typeof part !== "object")
            continue;
        if (typeof part.text === "string" && part.text) {
            if (part.thought === true)
                target.thinkingText += part.text;
            else
                target.responseText += part.text;
        }
        if (part.functionCall && typeof part.functionCall === "object") {
            const callId = part.functionCall.id || part.functionCall.name;
            if (typeof callId === "string" && callId.trim())
                target.toolCallIds.push(callId.trim());
        }
    }
    return target;
}

function fingerprintsFromSignals(signals) {
    const fingerprints = [];
    const seen = new Set();
    const push = (value) => {
        if (value && !seen.has(value)) {
            seen.add(value);
            fingerprints.push(value);
        }
    };
    push(hashAttributionSignal("text", signals?.responseText));
    push(hashAttributionSignal("thought", signals?.thinkingText));
    if (Array.isArray(signals?.toolCallIds)) {
        for (const callId of signals.toolCallIds.slice(0, 16))
            push(hashAttributionSignal("tool", callId));
    }
    return fingerprints;
}

function defaultDirectory() {
    return (configuredDirectory ||
        process.env.ANTIGRAVITY_DATA_DIR ||
        path.join(os.homedir(), ".gemini", "antigravity"));
}

function dataFilePath(directory) {
    return path.join(directory || defaultDirectory(), "response_attributions.json");
}

function configure(directory) {
    configuredDirectory = directory ? path.resolve(directory) : null;
    cachedState = null;
    loadedStamp = "";
}

function reset() {
    cachedState = null;
    loadedStamp = "";
}

function sanitizeRecord(entry) {
    if (!entry || typeof entry !== "object")
        return null;
    const displayLabel = typeof entry.displayLabel === "string" ? entry.displayLabel.trim().slice(0, 240) : "";
    const fingerprints = Array.isArray(entry.fingerprints)
        ? entry.fingerprints.filter((v) => typeof v === "string" && /^[a-z]+:[a-f0-9]{16,64}$/.test(v)).slice(0, 18)
        : [];
    if (!displayLabel || !fingerprints.length)
        return null;
    return {
        primaryName: typeof entry.primaryName === "string" ? entry.primaryName.slice(0, 240) : "",
        effectiveName: typeof entry.effectiveName === "string" ? entry.effectiveName.slice(0, 240) : "",
        displayLabel,
        fallback: Boolean(entry.fallback),
        primaryKey: fingerprints[0],
        fingerprints,
        ts: typeof entry.ts === "number" && Number.isFinite(entry.ts) ? entry.ts : 0,
    };
}

function sanitizeLabelMap(rawMap, keyFilter = (key) => Boolean(key)) {
    if (!rawMap || typeof rawMap !== "object" || Array.isArray(rawMap))
        return {};
    const out = {};
    for (const [key, value] of Object.entries(rawMap)) {
        const cleanKey = typeof key === "string" ? key.trim().slice(0, 240) : "";
        const cleanVal = typeof value === "string" ? value.trim().slice(0, 240) : "";
        if (cleanKey && cleanVal && keyFilter(cleanKey))
            out[cleanKey] = cleanVal;
    }
    return out;
}

function emptyState() {
    return {
        version: VERSION,
        records: [],
        nativeModels: {},
        customHistory: {},
    };
}

function ensureState(directory) {
    const file = dataFilePath(directory);
    if (!directory && cachedState) {
        try {
            const stat = fs.statSync(file);
            if (`${stat.mtimeMs}:${stat.size}` === loadedStamp)
                return cachedState;
        }
        catch {
            return cachedState;
        }
    }
    try {
        const stat = fs.statSync(file);
        const stamp = `${stat.mtimeMs}:${stat.size}`;
        if (stamp === loadedStamp && cachedState && !directory)
            return cachedState;
        const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
        const rawRecords = Array.isArray(parsed?.records) ? parsed.records : [];
        const loaded = {
            version: VERSION,
            records: rawRecords.map(sanitizeRecord).filter(Boolean).slice(0, MAX_RECORDS),
            nativeModels: sanitizeLabelMap(parsed?.nativeModels, (key) => /^\d+$/.test(key)),
            customHistory: sanitizeLabelMap(parsed?.customHistory),
        };
        if (!directory) {
            cachedState = loaded;
            loadedStamp = stamp;
        }
        return loaded;
    }
    catch {
        const empty = emptyState();
        if (!directory) {
            cachedState = empty;
            loadedStamp = "";
        }
        return empty;
    }
}

function persistState(state, directory) {
    const file = dataFilePath(directory);
    try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        modelStore.writeJsonAtomic(file, state);
        if (!directory) {
            const stat = fs.statSync(file);
            cachedState = state;
            loadedStamp = `${stat.mtimeMs}:${stat.size}`;
        }
    }
    catch {
        // Best-effort persistence: in-memory state still serves the active session.
    }
}

function recordAttribution(input) {
    const displayLabel = responseModelVersion(input?.effectiveModel) ||
        (typeof input?.displayLabel === "string" ? input.displayLabel.trim().slice(0, 240) : "");
    if (!displayLabel)
        return null;
    const fingerprints = fingerprintsFromSignals({
        responseText: input?.responseText,
        thinkingText: input?.thinkingText,
        toolCallIds: input?.toolCallIds,
    });
    if (!fingerprints.length)
        return null;
    const primaryName = typeof input?.primaryName === "string" ? input.primaryName.trim() : "";
    const effectiveName = typeof input?.effectiveModel?.name === "string"
        ? input.effectiveModel.name.trim()
        : typeof input?.effectiveName === "string"
            ? input.effectiveName.trim()
            : "";
    const entry = sanitizeRecord({
        primaryName,
        effectiveName,
        displayLabel,
        fallback: Boolean(primaryName && effectiveName && primaryName !== effectiveName),
        fingerprints,
        ts: typeof input?.timestamp === "number" && Number.isFinite(input.timestamp) ? input.timestamp : Date.now(),
    });
    if (!entry)
        return null;
    const state = ensureState();
    state.records.unshift(entry);
    if (state.records.length > MAX_RECORDS)
        state.records.length = MAX_RECORDS;
    if (effectiveName && displayLabel) {
        const historyModel = input?.effectiveModel && typeof input.effectiveModel === "object"
            ? { ...input.effectiveModel, responseReasoningEffort: undefined }
            : undefined;
        state.customHistory[effectiveName] = responseModelVersion(historyModel) || displayLabel.replace(TRAILING_EFFORT_PATTERN, "");
    }
    persistState(state);
    return entry;
}

function resolveNativeEnumValue(modelToken) {
    if (typeof modelToken === "number" && Number.isInteger(modelToken) && modelToken > 0)
        return modelToken;
    if (typeof modelToken !== "string")
        return undefined;
    const raw = modelToken.trim().replace(/^models\//, "");
    const idx = (0, modelIdentity_1.placeholderIndex)(raw);
    if (idx !== undefined)
        return idx + 1000;
    const key = raw.replace(/^MODEL_/, "");
    return NATIVE_MODEL_ENUM_BY_KEY[key];
}

function recordNativeCatalog(catalog) {
    if (!catalog || typeof catalog !== "object")
        return false;
    const discovered = {};
    for (const key of ["models", "availableModels", "available_models"]) {
        const collection = catalog[key];
        if (!collection || typeof collection !== "object")
            continue;
        const entries = Array.isArray(collection) ? collection.map((item) => [item?.name || "", item]) : Object.entries(collection);
        for (const [slug, entry] of entries) {
            if (!entry || typeof entry !== "object")
                continue;
            if (typeof slug === "string" && slug.replace(/^models\//, "").startsWith("custom-"))
                continue;
            const enumVal = resolveNativeEnumValue(entry.model ?? entry.value ?? slug);
            const label = typeof entry.displayName === "string"
                ? entry.displayName.trim()
                : typeof entry.label === "string"
                    ? entry.label.trim()
                    : "";
            if (enumVal && label)
                discovered[String(enumVal)] = label.slice(0, 240);
        }
    }
    const clientConfigs = [
        ...(Array.isArray(catalog.clientModelConfigs) ? catalog.clientModelConfigs : []),
        ...(Array.isArray(catalog.cascadeModelConfigData?.clientModelConfigs) ? catalog.cascadeModelConfigData.clientModelConfigs : []),
    ];
    for (const cfg of clientConfigs) {
        if (!cfg || typeof cfg !== "object" || cfg.isCustom)
            continue;
        const enumVal = resolveNativeEnumValue(cfg.modelOrAlias?.choice?.case === "model" ? cfg.modelOrAlias.choice.value : cfg.value);
        const label = typeof cfg.label === "string" ? cfg.label.trim() : "";
        if (enumVal && label)
            discovered[String(enumVal)] = label.slice(0, 240);
    }
    if (!Object.keys(discovered).length)
        return false;
    const state = ensureState();
    let changed = false;
    for (const [enumKey, label] of Object.entries(discovered)) {
        if (state.nativeModels[enumKey] !== label) {
            state.nativeModels[enumKey] = label;
            changed = true;
        }
    }
    if (changed)
        persistState(state);
    return changed;
}

function historicalLabelForCustomName(name, state) {
    const saved = state?.customHistory?.[name];
    if (saved)
        return saved;
    return typeof name === "string" ? name.trim().replace(/^models\/(?:custom\/)?/, "") : "";
}

function buildModelsByEnum(models = [], identities = [], state = emptyState(), historicalAssignments = {}) {
    const modelsByEnum = {};
    for (const [enumKey, displayLabel] of Object.entries(state?.nativeModels || {})) {
        if (displayLabel) {
            modelsByEnum[enumKey] = {
                name: "",
                displayLabel,
                kind: "native",
            };
        }
    }
    for (const [name, rawIndex] of Object.entries(historicalAssignments || {})) {
        const index = typeof rawIndex === "number" && Number.isInteger(rawIndex) ? rawIndex + 1000 : undefined;
        if (index === undefined)
            continue;
        const displayLabel = historicalLabelForCustomName(name, state);
        if (!displayLabel)
            continue;
        modelsByEnum[String(index)] = {
            name,
            displayLabel,
            kind: "custom",
        };
    }
    const byName = new Map((Array.isArray(models) ? models : [])
        .filter((model) => model && typeof model.name === "string" && model.name)
        .map((model) => [model.name, model]));
    for (const identity of Array.isArray(identities) ? identities : []) {
        if (!identity?.name)
            continue;
        const model = byName.get(identity.name);
        if (!model)
            continue;
        const index = typeof identity.placeholderValue === "number"
            ? identity.placeholderValue
            : (() => {
                const idx = (0, modelIdentity_1.placeholderIndex)(identity.placeholderId);
                return idx === undefined ? undefined : idx + 1000;
            })();
        if (index === undefined)
            continue;
        const displayLabel = responseModelVersion(model);
        if (!displayLabel)
            continue;
        modelsByEnum[String(index)] = {
            name: model.name,
            displayLabel,
            kind: "custom",
        };
    }
    return modelsByEnum;
}

function getResponseAttributionsSnapshot(models = [], identities = [], directory, historicalAssignments = {}) {
    const state = ensureState(directory);
    return {
        success: true,
        modelsByEnum: buildModelsByEnum(models, identities, state, historicalAssignments),
        records: state.records.map((entry) => ({ ...entry })),
    };
}

function findAttributionMatch(snapshot, { generatorModels = [], fingerprints = [], createdAtMs = 0 } = {}) {
    if (!snapshot || typeof snapshot !== "object")
        return "";
    const modelsByEnum = snapshot.modelsByEnum || {};
    let matchedPrimary;
    for (const value of generatorModels) {
        if (value === undefined || value === null)
            continue;
        const entry = modelsByEnum[String(value)];
        if (entry) {
            matchedPrimary = entry;
            break;
        }
    }
    if (!matchedPrimary)
        return "";
    if (matchedPrimary.kind === "native")
        return matchedPrimary.displayLabel || "";
    const records = Array.isArray(snapshot.records) ? snapshot.records : [];
    const fpSet = new Set(Array.isArray(fingerprints) ? fingerprints.filter(Boolean) : []);
    if (fpSet.size) {
        const candidates = records.filter((record) => {
            if (!record || !Array.isArray(record.fingerprints))
                return false;
            if (record.primaryName && matchedPrimary.name && record.primaryName !== matchedPrimary.name)
                return false;
            return record.fingerprints.some((fp) => fpSet.has(fp));
        });
        if (candidates.length === 1)
            return candidates[0].displayLabel;
        if (candidates.length > 1) {
            if (createdAtMs > 0) {
                let best = candidates[0];
                let bestDelta = Math.abs((best.ts || 0) - createdAtMs);
                for (let i = 1; i < candidates.length; i++) {
                    const delta = Math.abs((candidates[i].ts || 0) - createdAtMs);
                    if (delta < bestDelta) {
                        best = candidates[i];
                        bestDelta = delta;
                    }
                }
                return best.displayLabel;
            }
            return candidates[0].displayLabel;
        }
    }
    return matchedPrimary.displayLabel;
}
