// Sanity test for third-party model selector icons.
//   node scripts/test-model-icons.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const icons = require(path.join(PLUGIN, 'assets', 'modelPatch', 'modelIcons.js'));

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

check('Qwen-hosted DeepSeek model shows Qwen (provider wins)', () => {
  const m = {
    name: 'models/custom/deepseek-v4.1-flash-1017',
    provider: 'custom',
    apiUrl: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1',
  };
  assert.equal(icons.iconFamily(m), 'qwen');
  assert.match(svgOf(icons.iconUri(m)), /#615CED/);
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
  }), 'qwen');
});
check('StepFun endpoint shows StepFun', () => {
  assert.match(svgOf(icons.iconUri({ name: 'models/custom/step-5', apiUrl: 'https://api.stepfun.com/step_plan/v1' })), /#00B96B/);
});
check('name fallback still works without an endpoint/provider', () => {
  assert.equal(icons.iconFamily({ name: 'models/custom/qwen4-max' }), 'qwen');
  assert.equal(icons.iconFamily({ name: 'models/custom/deepseek-v4-pro' }), 'deepseek');
});
check('iconDetails is provider-aware', () => {
  const details = icons.iconDetails({
    name: 'models/custom/deepseek-v4.1-flash-1017',
    apiUrl: 'https://token-plan.maas.qianwenaiapi.com/',
  });
  assert.match(svgOf(details.uri), /#615CED/);
});
check('provider overrides a generic name', () => {
  assert.match(svgOf(icons.iconUri({ name: 'models/custom/auto', provider: 'anthropic' })), /#D97757/);
});
check('OpenAI GPT detection', () => {
  assert.match(svgOf(icons.iconUri({ name: 'models/custom/gpt-5.1' })), /#8E918F/);
});
check('unknown models get the generic mark', () => {
  assert.match(svgOf(icons.iconUri({ name: 'models/custom/auto' })), /#8E918F/);
});

const models = [
  { name: 'models/custom/deepseek-v4-pro', displayName: 'DeepSeek-V4-Pro', enabled: true },
  { name: 'models/custom/qwen4-max', displayName: 'qwen4-max', enabled: true },
  { name: 'models/custom/step-5', displayName: 'step-5', enabled: true },
  { name: 'models/custom/disabled', displayName: 'disabled', enabled: false },
  { name: 'models/custom/copy', displayName: 'copy', copyFrom: 'models/custom/step-5' },
];
const map = icons.iconMap(models);
check('icon map includes visible display names', () => {
  assert.equal(map.size, 12);
  assert.ok(map.has('DeepSeek-V4-Pro'));
  assert.ok(map.has('qwen4-max'));
  assert.ok(map.has('step-5'));
});
check('icon map includes duplicate-label forms', () => {
  assert.ok(map.has('DeepSeek-V4-Pro (custom/deepseek-v4-pro)'));
  assert.ok(map.has('DeepSeek-V4-Pro (custom/deepseek-v4-pro #2)'));
});
check('icon map skips disabled and effort copies', () => {
  assert.equal(map.has('disabled'), false);
  assert.equal(map.has('copy'), false);
});

const css = icons.iconStylesheet(map);
check('stylesheet targets rows, custom rows and the trigger', () => {
  assert.match(css, /model-selector-item/);
  assert.match(css, /model-selector-custom-item/);
  assert.match(css, /model-selector-trigger/);
});
check('stylesheet fills the reserved row slot instead of adding a child', () => {
  assert.match(css, /\[data-testid="model-selector-item"\]\[data-model-label="DeepSeek-V4-Pro"\] > \[data-icon\]:first-child/);
  assert.match(css, /background-image: url\("data:image\/svg\+xml;base64,/);
});
check('stylesheet decorates the trigger with a pseudo-element only', () => {
  assert.match(css, /:not\(:has\(> img\[data-testid="model-selector-icon"\]\)\)::before/);
  assert.match(css, /:not\(:has\(> \[data-icon\]:first-child\)\)/);
  assert.match(css, /content: ""/);
});
check('stylesheet uses the native 14px icon box and padding', () => {
  assert.match(css, /flex: 0 0 14px/);
  assert.match(css, /width: 14px/);
  assert.match(css, /height: 14px/);
  assert.match(css, /padding-left: 6px/);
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
