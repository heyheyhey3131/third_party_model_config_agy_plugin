// Sanity test for third-party model selector icons.
//   node scripts/test-model-icons.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const icons = require(path.join(PLUGIN, 'assets', 'modelPatch', 'modelIcons.js'));
const { mergeCloudCodeCatalog } = require(path.join(PLUGIN, 'assets', 'modelPatch', 'proxy', 'modelCatalog.js'));

let failed = 0;
const check = (label, fn) => {
  try {
    fn();
    console.log(`ok   ${label}`);
  } catch (error) {
    failed++;
    console.log(`FAIL ${label} — ${error.message}`);
  }
};
const svgOf = (uri) => {
  assert.match(uri, /^data:image\/svg\+xml;base64,/);
  const svg = Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64').toString('utf8');
  assert.match(svg, /^<svg\b[\s\S]*<\/svg>$/);
  return svg;
};

check('Qwen/DashScope-hosted DeepSeek model shows Alibaba Cloud (provider wins)', () => {
  const m = {
    name: 'models/custom/deepseek-v4.1-flash-1017',
    provider: 'custom',
    apiUrl: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1',
  };
  assert.equal(icons.iconFamily(m), 'alibabacloud');
  assert.match(svgOf(icons.iconUri(m)), /#FF6A00/);
});
check('official DeepSeek endpoint shows DeepSeek', () => {
  assert.equal(icons.iconFamily({
    name: 'models/deepseek/deepseek-flash',
    provider: 'deepseek',
    apiUrl: 'https://api.deepseek.com/',
  }), 'deepseek');
});
check('host wins over the provider field', () => {
  assert.equal(icons.iconFamily({
    name: 'x',
    provider: 'deepseek',
    apiUrl: 'https://token-plan.maas.qianwenaiapi.com/',
  }), 'alibabacloud');
});
check('StepFun endpoint shows StepFun', () => {
  assert.match(svgOf(icons.iconUri({ name: 'models/custom/step-5', apiUrl: 'https://api.stepfun.com/step_plan/v1' })), /#00B96B/);
});
check('Kimi from Moonshot (api.kimi.com / moonshot.ai / provider kimi) shows Moonshot', () => {
  assert.equal(icons.iconFamily({
    name: 'models/kimi/k3.1-pro',
    displayName: 'Kimi K3.1 Pro',
    provider: 'kimi',
    apiUrl: 'https://api.kimi.com/coding/v1/messages',
  }), 'moonshot');
  assert.equal(icons.iconFamily({
    name: 'models/custom/kimi-k2',
    provider: 'custom',
    apiUrl: 'https://api.moonshot.ai/v1/chat/completions',
  }), 'moonshot');
  assert.equal(icons.iconFamily({
    name: 'models/custom/k3.1-pro',
    provider: 'kimi',
    apiUrl: 'https://relay.example.com/v1',
  }), 'moonshot');
  assert.match(svgOf(icons.iconUri({ provider: 'moonshot' })), /#8E918F/);
});
check('Anthropic, Google, Z.AI use provider logos rather than model logos', () => {
  assert.equal(icons.iconFamily({ name: 'models/custom/claude-sonnet', provider: 'anthropic', apiUrl: 'https://api.anthropic.com/v1/messages' }), 'anthropic');
  assert.equal(icons.iconFamily({ name: 'models/custom/gemini-pro', provider: 'google', apiUrl: 'https://generativelanguage.googleapis.com/v1beta' }), 'google');
  assert.equal(icons.iconFamily({ name: 'models/custom/glm-4.5', provider: 'zai', apiUrl: 'https://api.z.ai/api/anthropic/v1/messages' }), 'zai');
  assert.equal(icons.iconFamily({ name: 'models/custom/glm-4.5', provider: 'custom', apiUrl: 'https://open.bigmodel.cn/api/paas/v4/chat/completions' }), 'zai');
});
check('aggregator and inference providers resolve to their provider icons', () => {
  const cases = [
    [{ provider: 'openrouter', apiUrl: 'https://openrouter.ai/api/v1/chat/completions', externalModelName: 'anthropic/claude-sonnet-4' }, 'openrouter'],
    [{ provider: 'siliconflow', apiUrl: 'https://api.siliconflow.cn/v1/chat/completions', externalModelName: 'deepseek-ai/DeepSeek-V3' }, 'siliconflow'],
    [{ provider: 'groq', apiUrl: 'https://api.groq.com/openai/v1/chat/completions', externalModelName: 'llama-3.3-70b-versatile' }, 'groq'],
    [{ provider: 'together', apiUrl: 'https://api.together.xyz/v1/chat/completions' }, 'together'],
    [{ provider: 'fireworks', apiUrl: 'https://api.fireworks.ai/inference/v1/chat/completions' }, 'fireworks'],
    [{ provider: 'novita', apiUrl: 'https://api.novita.ai/openai/v1/chat/completions' }, 'novita'],
    [{ provider: 'huggingface', apiUrl: 'https://router.huggingface.co/v1/chat/completions' }, 'huggingface'],
    [{ provider: 'sambanova', apiUrl: 'https://api.sambanova.ai/v1/chat/completions' }, 'sambanova'],
    [{ provider: 'cerebras', apiUrl: 'https://api.cerebras.ai/v1/chat/completions' }, 'cerebras'],
    [{ provider: 'nvidia', apiUrl: 'https://integrate.api.nvidia.com/v1/chat/completions' }, 'nvidia'],
    [{ provider: 'workers-ai', apiUrl: 'https://api.cloudflare.com/client/v4/accounts/abc/ai/v1/chat/completions' }, 'cloudflare'],
    [{ provider: 'xai', apiUrl: 'https://api.x.ai/v1/chat/completions' }, 'xai'],
    [{ provider: 'opencode', apiUrl: 'https://opencode.ai/inference/openai/v1/chat/completions' }, 'opencode'],
    [{ provider: 'lmstudio', apiUrl: 'http://localhost:1234/v1/chat/completions' }, 'lmstudio'],
    [{ provider: 'vllm', apiUrl: 'http://localhost:8000/v1/chat/completions' }, 'vllm'],
    [{ provider: 'custom', apiUrl: 'http://127.0.0.1:11434/v1/chat/completions' }, 'ollama'],
  ];
  for (const [model, expected] of cases) {
    assert.equal(icons.iconFamily(model), expected, `${model.provider}@${model.apiUrl}`);
    svgOf(icons.iconUri(model));
  }
});
check('unknown/custom relay does NOT guess from model name and falls back to generic', () => {
  assert.equal(icons.iconFamily({ name: 'models/custom/kimi-k3.1-pro', displayName: 'Kimi K3.1 Pro', provider: 'custom', apiUrl: 'https://my-relay.example.com/v1' }), 'generic');
  assert.equal(icons.iconFamily({ name: 'models/custom/deepseek-v4-pro', provider: 'custom' }), 'generic');
  assert.equal(icons.iconFamily({ name: 'models/custom/gpt-5.1' }), 'generic');
  assert.match(svgOf(icons.iconUri({ name: 'models/custom/auto' })), /#8E918F/);
});
check('iconDetails is provider-aware', () => {
  const details = icons.iconDetails({
    name: 'models/custom/deepseek-v4.1-flash-1017',
    apiUrl: 'https://token-plan.maas.qianwenaiapi.com/',
  });
  assert.match(svgOf(details.uri), /#FF6A00/);
});
check('grouped catalog entries keep provider icon details', () => {
  const uri = icons.iconUri({ provider: 'deepseek' });
  const merged = mergeCloudCodeCatalog(
    { models: { native: { displayName: 'Native', model: 'NATIVE' } } },
    [{
      slug: 'custom-test',
      modelName: 'models/custom/test',
      thinkingLevels: ['low', 'high'],
      mapEntry: { displayName: 'Test model', iconDetails: { uri } },
      listEntry: { name: 'models/custom-test', displayName: 'Test model' },
    }],
  );
  assert.deepEqual(merged.groupedModels['custom-test'].iconDetails, { uri });
});
check('provider overrides model name', () => {
  assert.equal(icons.iconFamily({ name: 'models/custom/auto', provider: 'anthropic' }), 'anthropic');
  assert.match(svgOf(icons.iconUri({ name: 'models/custom/auto', provider: 'anthropic' })), /#8E918F/);
});

const models = [
  { name: 'models/custom/deepseek-v4-pro', displayName: 'DeepSeek-V4-Pro', enabled: true },
  { name: 'models/custom/qwen4-max', displayName: 'qwen4-max', enabled: true },
  { name: 'models/custom/step-5', displayName: 'step-5', enabled: true },
  { name: 'models/custom/disabled', displayName: 'disabled', enabled: false },
  { name: 'models/custom/copy', displayName: 'copy', copyFrom: 'models/custom/step-5' },
];
const map = icons.iconMap(models);
const baseMap = icons.iconBaseMap(models);
check('icon map includes visible display names', () => {
  assert.equal(baseMap.size, 12);
  assert.ok(baseMap.has('DeepSeek-V4-Pro'));
  assert.ok(baseMap.has('qwen4-max'));
  assert.ok(baseMap.has('step-5'));
});
check('icon map includes duplicate-label forms', () => {
  assert.ok(baseMap.has('DeepSeek-V4-Pro (custom/deepseek-v4-pro)'));
  assert.ok(baseMap.has('DeepSeek-V4-Pro (custom/deepseek-v4-pro #2)'));
});
check('icon map skips disabled and effort copies', () => {
  assert.equal(map.has('disabled'), false);
  assert.equal(map.has('copy'), false);
});
check('icon map includes effort-suffixed trigger labels', () => {
  assert.ok(map.has('DeepSeek-V4-Pro Max'));
  assert.ok(map.has('step-5 XHigh'));
  assert.ok(map.has('qwen4-max Default'));
  assert.equal(baseMap.has('step-5 Max'), false);
});

const css = icons.iconStylesheet(map, baseMap);
check('stylesheet targets rows, custom rows and the trigger', () => {
  assert.match(css, /model-selector-item/);
  assert.match(css, /model-selector-custom-item/);
  assert.match(css, /model-selector-trigger/);
});
check('stylesheet supports Antigravity 2.40 effort-group rows', () => {
  assert.match(css, /\[data-testid="model-selector-effort-group-row"\]\[data-model-base="DeepSeek-V4-Pro"\] > span:first-child > \[data-icon\]:first-child/);
  assert.equal(css.includes('[data-testid="model-selector-effort-group-row"][data-model-base="DeepSeek-V4-Pro Max"]'), false);
});
check('stylesheet fills the reserved row slot instead of adding a child', () => {
  assert.match(css, /\[data-testid="model-selector-item"\]\[data-model-label="DeepSeek-V4-Pro"\] > \[data-icon\]:first-child/);
  assert.match(css, /background-image: url\("data:image\/svg\+xml;base64,/);
});
check('stylesheet decorates the trigger with a pseudo-element only', () => {
  assert.match(css, /:not\(:has\(img\[data-testid="model-selector-icon"\]\)\)::before/);
  assert.match(css, /:not\(:has\(> \[data-icon\]:first-child\)\)/);
  assert.match(css, /content: ""/);
  assert.match(css, /pointer-events: none/);
});
check('stylesheet aligns trigger icon box and spacing with built-in Google models', () => {
  assert.match(css, /flex: 0 0 16px/);
  assert.match(css, /width: 16px/);
  assert.match(css, /height: 16px/);
  assert.match(css, /background-size: 12px 12px/);
  assert.match(css, /padding-left: 6px/);
  assert.match(css, /padding: 2px/);
});
check('stylesheet escapes labels', () => {
  const escaped = icons.iconStylesheet(new Map([['a"b\\c', icons.iconUri(models[0])]]));
  assert.match(escaped, /a\\"b\\\\c/);
});
check('no DOM-mutating injector is exported anymore', () => {
  assert.equal(icons.iconInjectorScript, undefined);
  assert.equal(css.includes('insertBefore'), false);
  assert.equal(css.includes('MutationObserver'), false);
});

console.log(failed ? `\n${failed} check(s) failed` : '\nall model icon checks passed');
process.exit(failed ? 1 : 0);
