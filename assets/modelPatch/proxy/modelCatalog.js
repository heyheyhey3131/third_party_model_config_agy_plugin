"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.legacyModelSlug = legacyModelSlug;
exports.localModelSlug = localModelSlug;
exports.catalogModelSlug = catalogModelSlug;
exports.matchesModelSlug = matchesModelSlug;
exports.catalogDisplayNames = catalogDisplayNames;
exports.mergeCloudCodeCatalog = mergeCloudCodeCatalog;
exports.resolveVariantSelection = resolveVariantSelection;
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const node_crypto_1 = require("node:crypto");
const slugPart = (value) => value
    .replace(/^models\//, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
function legacyModelSlug(model) {
    return 'custom-' + slugPart(model.externalModelName || model.name);
}
/** An always-available routing alias tied to the saved model, including its effort settings. */
function localModelSlug(model) {
    return `custom-${slugPart(model.name)}-${(0, node_crypto_1.createHash)('sha256').update(model.name).digest('hex').slice(0, 12)}`;
}
function catalogModelSlug(model, models) {
    const legacy = legacyModelSlug(model);
    return models.filter((item) => legacyModelSlug(item) === legacy).length === 1 &&
        !models.some((item) => item.name !== model.name && localModelSlug(item) === legacy)
        ? legacy
        : localModelSlug(model);
}
function matchesModelSlug(model, value, models) {
    const id = value.replace(/^models\//, '');
    return id === localModelSlug(model) || id === catalogModelSlug(model, models);
}
/** The native IDE resolves sorted options by label, so display labels must also be unique. */
function catalogDisplayNames(models, upstream = {}) {
    const used = new Set();
    if (upstream && typeof upstream === 'object') {
        for (const key of ['models', 'availableModels', 'available_models']) {
            const collection = upstream[key];
            if (!collection || typeof collection !== 'object')
                continue;
            for (const entry of Object.values(collection)) {
                if (typeof entry?.displayName === 'string')
                    used.add(entry.displayName);
            }
        }
    }
    const counts = new Map();
    for (const model of models) {
        const label = model.displayName || model.name;
        counts.set(label, (counts.get(label) || 0) + 1);
    }
    const labels = new Map();
    for (const model of [...models].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
        const base = model.displayName || model.name;
        let label = base;
        if (counts.get(base) > 1 || used.has(label))
            label = `${base} (${model.name.replace(/^models\//, '')})`;
        let suffix = 2;
        while (used.has(label))
            label = `${base} (${model.name.replace(/^models\//, '')} #${suffix++})`;
        used.add(label);
        labels.set(model.name, label);
    }
    return labels;
}
/** Preserve native metadata while advertising only configured custom models in every response shape. */
function mergeCloudCodeCatalog(upstream, entries) {
    const result = upstream && typeof upstream === 'object' && !Array.isArray(upstream)
        ? { ...upstream }
        : {};
    let merged = false;
    for (const key of ['models', 'availableModels', 'available_models']) {
        const value = result[key];
        if (Array.isArray(value)) {
            const customNames = new Set(entries.map((entry) => entry.listEntry.name));
            result[key] = [
                ...entries.map((entry) => ({ ...entry.listEntry })),
                ...value.filter((item) => !customNames.has(item?.name)),
            ];
            merged = true;
        }
        else if (value && typeof value === 'object') {
            result[key] = {
                ...value,
                ...Object.fromEntries(entries.map((entry) => [entry.slug, { ...entry.mapEntry }])),
            };
            merged = true;
        }
    }
    if (!merged)
        result.models = Object.fromEntries(entries.map((entry) => [entry.slug, { ...entry.mapEntry }]));
    if (!entries.length)
        return result;
    // The CLI picker shows a groupedModels row and also any bare models-map id.
    // A bare slug has no thinking suffix, so it appears again as an effort-less
    // twin of the group. Advertise only groupKey-suffix variants.
    const grouped = result.groupedModels && typeof result.groupedModels === 'object' && !Array.isArray(result.groupedModels)
        ? { ...result.groupedModels }
        : {};
    const variantIds = [];
    if (!result.models || typeof result.models !== 'object' || Array.isArray(result.models))
        result.models = {};
    const thinkingValues = learnThinkingLevels(result.models);
    const usedPlaceholders = collectPlaceholderIndexes(result.models);
    const nextPlaceholder = placeholderAllocator(usedPlaceholders);
    variantEnums.clear();
    for (const entry of entries) {
        const levels = cliThinkingLevels(entry);
        grouped[entry.slug] = {
            displayName: entry.mapEntry.displayName,
            ...(entry.mapEntry.iconDetails ? { iconDetails: entry.mapEntry.iconDetails } : {}),
            supportedThinkingLevels: levels.map(([suffix, label]) => ({
                thinkingSuffix: suffix,
                thinkingDisplayName: label,
            })),
            defaultThinkingSuffix: levels.find(([suffix]) => suffix === 'high')?.[0] || levels[0][0],
        };
        for (const key of ['models', 'availableModels', 'available_models']) {
            const collection = result[key];
            if (!collection || typeof collection !== 'object')
                continue;
            if (Array.isArray(collection))
                result[key] = collection.filter((item) => item?.name !== entry.listEntry.name && item?.name !== `models/${entry.slug}`);
            else
                delete collection[entry.slug];
        }
        for (const [suffix, label] of levels) {
            const variantId = `${entry.slug}-${suffix}`;
            const placeholder = nextPlaceholder();
            const thinkingLevel = thinkingValues[suffix];
            result.models[variantId] = {
                ...entry.mapEntry,
                displayName: `${entry.mapEntry.displayName} (${label})`,
                supportsThinking: true,
                model: `MODEL_PLACEHOLDER_M${placeholder}`,
                ...(thinkingLevel === undefined ? {} : { thinkingLevel }),
            };
            variantEnums.set(`MODEL_PLACEHOLDER_M${placeholder}`, { name: entry.modelName, level: suffix });
            variantIds.push(variantId);
        }
    }
    result.groupedModels = grouped;
    const sorts = Array.isArray(result.agentModelSorts) ? result.agentModelSorts : [];
    let attached = false;
    result.agentModelSorts = sorts.map((sort) => {
        if (!sort || typeof sort !== 'object' || !Array.isArray(sort.groups))
            return sort;
        return {
            ...sort,
            groups: sort.groups.map((group) => {
                if (!group || typeof group !== 'object' || !Array.isArray(group.modelIds))
                    return group;
                attached = true;
                const bare = new Set(entries.map((entry) => entry.slug));
                return {
                    ...group,
                    modelIds: [...new Set([
                        ...group.modelIds.filter((id) => !bare.has(id)),
                        ...variantIds,
                    ])],
                };
            }),
        };
    });
    if (!attached)
        result.agentModelSorts.push({ displayName: 'Custom models', groups: [{ modelIds: variantIds }] });
    return result;
}
const variantEnums = new Map();
function resolveVariantSelection(selector) {
    if (typeof selector !== 'string')
        return undefined;
    return variantEnums.get(selector) || variantEnums.get(selector.replace(/^models\//, ''));
}
const FALLBACK_THINKING_LEVEL = { low: 1, medium: 2, high: 3, xhigh: 100, max: 101 };
function learnThinkingLevels(models) {
    const levels = { ...FALLBACK_THINKING_LEVEL };
    if (!models || typeof models !== 'object')
        return levels;
    for (const [id, entry] of Object.entries(models)) {
        const suffix = id.match(/-(low|medium|high|xhigh|max)$/)?.[1];
        if (suffix && Number.isInteger(entry?.thinkingLevel))
            levels[suffix] = entry.thinkingLevel;
    }
    return levels;
}
function collectPlaceholderIndexes(models) {
    const used = new Set();
    if (models && typeof models === 'object') {
        for (const entry of Object.values(models)) {
            const match = /^MODEL_PLACEHOLDER_M(\d+)$/.exec(String(entry?.model || ''));
            if (match)
                used.add(Number(match[1]));
        }
    }
    try {
        const saved = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.gemini', 'antigravity', 'custom_model_identities.json'), 'utf8'));
        for (const index of Object.values(saved.assignments || {})) {
            if (Number.isInteger(index))
                used.add(index);
        }
        for (const index of saved.reserved || []) {
            if (Number.isInteger(index))
                used.add(index);
        }
    }
    catch {
        /* A missing identity file only means there is nothing extra to reserve. */
    }
    return used;
}
function placeholderAllocator(used) {
    let cursor = 0;
    return () => {
        while (cursor < 651 && used.has(cursor))
            cursor++;
        const index = cursor < 651 ? cursor : 650;
        used.add(index);
        cursor++;
        return index;
    };
}
const CLI_THINKING_LEVELS = [
    ['low', 'Low'],
    ['medium', 'Medium'],
    ['high', 'High'],
    ['xhigh', 'XHigh'],
    ['max', 'Max'],
];
function cliThinkingLevels(entry) {
    const allowed = new Set(Array.isArray(entry.thinkingLevels) ? entry.thinkingLevels : []);
    const levels = CLI_THINKING_LEVELS.filter(([suffix]) => allowed.has(suffix));
    return levels.length ? levels : [['high', 'High']];
}
//# sourceMappingURL=modelCatalog.js.map