// Regression test for per-response custom-model attribution.
// Uses a local OpenAI-compatible server; no external network or credentials.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import Module, { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "ag-response-attribution-"));
const dataDir = path.join(scratch, "data");
fs.mkdirSync(dataDir, { recursive: true });
const logStub = path.join(scratch, "node_modules", "electron-log");
fs.mkdirSync(logStub, { recursive: true });
fs.writeFileSync(path.join(logStub, "package.json"), JSON.stringify({ name: "electron-log", version: "0.0.0-test", main: "index.js" }));
fs.writeFileSync(path.join(logStub, "index.js"), `'use strict';\nconst log = () => {};\nmodule.exports = Object.assign(log, { info: log, warn: log, error: log, debug: log, verbose: log, silly: log, transports: {} });\n`);
process.env.NODE_PATH = path.join(scratch, "node_modules");
Module._initPaths();

const { runCustomModelRequest, responseModelVersion, stopCustomRequests } = require(
  path.join(PLUGIN, "assets", "modelPatch", "proxy", "customRequest.js"),
);
const responseAttribution = require(
  path.join(PLUGIN, "assets", "modelPatch", "proxy", "responseAttribution.js"),
);
responseAttribution.configure(dataDir);
const effortOverrides = require(
  path.join(PLUGIN, "assets", "modelPatch", "proxy", "effortOverrides.js"),
);
effortOverrides.configure(dataDir);

let failed = 0;
async function check(label, fn) {
  try {
    await fn();
    console.log(`ok   ${label}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${label} — ${error.message}`);
  }
}

function captureResponse() {
  const chunks = [];
  return {
    chunks,
    status: 0,
    headers: {},
    headersSent: false,
    writableEnded: false,
    destroyed: false,
    writableNeedDrain: false,
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers;
      this.headersSent = true;
    },
    write(chunk) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk));
      return true;
    },
    end(chunk) {
      if (chunk) this.write(chunk);
      this.writableEnded = true;
    },
    once() { return this; },
    removeListener() { return this; },
  };
}

function parseSse(text) {
  return text
    .split(/\r?\n\r?\n/)
    .map((event) => event.trim())
    .filter(Boolean)
    .filter((event) => event.startsWith("data:"))
    .map((event) => event.slice(5).trim())
    .filter((data) => data !== "[DONE]")
    .map((data) => JSON.parse(data));
}

const seenModels = [];
const seenEfforts = [];
const server = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => { raw += chunk; });
  req.on("end", () => {
    try {
      const parsedRequest = JSON.parse(raw || "{}");
      seenModels.push(parsedRequest.model);
      seenEfforts.push(parsedRequest.reasoning_effort);
    } catch {
      seenModels.push(undefined);
    }
    if (req.url === "/fail") {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "forced test failure" } }));
      return;
    }
    if (req.url === "/stream") {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      for (const chunk of [
        { id: "test-stream", choices: [{ delta: { content: "hello" }, finish_reason: null }] },
        { id: "test-stream", choices: [{ delta: { content: " world" }, finish_reason: "stop" }] },
      ]) {
        res.write(`data: ${JSON.stringify(chunk)}\n\n`);
      }
      res.end("data: [DONE]\n\n");
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      id: "test-json",
      choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }));
  });
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const common = {
  provider: "custom",
  apiFormat: "openai",
  apiKey: "",
  maxRetries: 0,
  retryBudgetMs: 5000,
  timeout: 5000,
  rawUrl: true,
};
const primary = {
  ...common,
  name: "models/test/primary",
  displayName: "Primary Display",
  externalModelName: "primary-model",
  apiUrl: `${origin}/fail`,
  fallbackModels: ["models/test/fallback"],
};
const fallback = {
  ...common,
  name: "models/test/fallback",
  displayName: "Fallback Display",
  externalModelName: "fallback-model",
  apiUrl: `${origin}/json`,
  supportsThinking: true,
  reasoningEffort: "high",
};
const streamingFallback = {
  ...fallback,
  name: "models/test/stream-fallback",
  displayName: "Stream Fallback Display",
  externalModelName: "stream-fallback",
  apiUrl: `${origin}/stream`,
  reasoningEffort: "xhigh",
};
const body = {
  contents: [{ role: "user", parts: [{ text: "hello" }] }],
  generationConfig: { maxOutputTokens: 32 },
};

try {
  check("model label prefers displayName", () => {
    assert.equal(responseModelVersion(primary), "Primary Display");
    assert.equal(responseModelVersion({ displayName: "Kimi K3.1 Pro", responseReasoningEffort: "high" }), "Kimi K3.1 Pro (High)");
    assert.equal(responseModelVersion({ displayName: "Step-5 (Low)", responseReasoningEffort: "xhigh" }), "Step-5 (XHigh)");
    assert.equal(responseModelVersion({ displayName: "DeepSeek-V4-Pro", responseReasoningEffort: "none" }), "DeepSeek-V4-Pro (None)");
  });
  check("model label falls back to externalModelName", () => {
    assert.equal(responseModelVersion({ externalModelName: "external-only" }), "external-only");
  });
  check("model label strips models/ from the saved name", () => {
    assert.equal(responseModelVersion({ name: "models/saved-name" }), "saved-name");
  });

  const jsonResponse = captureResponse();
  await runCustomModelRequest(jsonResponse, primary, body, false, [primary, fallback], true);
  check("non-stream fallback response is attributed to the effective model", () => {
    const payload = JSON.parse(jsonResponse.chunks.join(""));
    assert.equal(payload.response.modelVersion, "Fallback Display (High)");
    assert.equal(payload.response.candidates[0].content.parts[0].text, "ok");
  });

  const streamPrimary = {
    ...primary,
    name: "models/test/stream-primary",
    displayName: "Stream Primary Display",
    apiUrl: `${origin}/stream`,
    fallbackModels: [],
  };
  const streamResponse = captureResponse();
  await runCustomModelRequest(streamResponse, streamPrimary, body, true, [streamPrimary], true);
  check("every streamed chunk carries the effective model", () => {
    const events = parseSse(streamResponse.chunks.join(""));
    assert.ok(events.length >= 2);
    for (const event of events) assert.equal(event.response.modelVersion, "Stream Primary Display");
  });

  check("per-conversation slider effort is included in every streamed label", async () => {
    const overridePrimary = {
      ...streamPrimary,
      name: "models/test/override-primary",
      displayName: "Override Display",
      externalModelName: "override-primary",
      supportsThinking: true,
      reasoningEffort: "low",
    };
    effortOverrides.setLevel(overridePrimary.name, "xhigh", "effort-test-conversation");
    const overrideResponse = captureResponse();
    await runCustomModelRequest(
      overrideResponse,
      overridePrimary,
      { ...body, conversationId: "effort-test-conversation" },
      true,
      [overridePrimary],
      true,
    );
    const events = parseSse(overrideResponse.chunks.join(""));
    assert.ok(events.length >= 2);
    for (const event of events) assert.equal(event.response.modelVersion, "Override Display (XHigh)");
    assert.equal(seenEfforts.at(-1), "xhigh");
  });

  const fallbackStreamPrimary = {
    ...primary,
    name: "models/test/fallback-stream-primary",
    displayName: "Fallback Stream Primary",
    fallbackModels: [streamingFallback.name],
  };
  const fallbackStreamResponse = captureResponse();
  await runCustomModelRequest(
    fallbackStreamResponse,
    fallbackStreamPrimary,
    body,
    true,
    [fallbackStreamPrimary, streamingFallback],
    true,
  );
  check("streamed fallback chunks are attributed to the fallback model", () => {
    const events = parseSse(fallbackStreamResponse.chunks.join(""));
    assert.ok(events.length >= 2);
    for (const event of events) assert.equal(event.response.modelVersion, "Stream Fallback Display (XHigh)");
  });
  check("fallback actually reached the upstream server", () => {
    assert.ok(seenModels.includes("primary-model"));
    assert.ok(seenModels.includes("fallback-model"));
    assert.ok(seenModels.includes("stream-fallback"));
  });

  const savedFile = responseAttribution.dataFilePath(dataDir);
  const snapshot = responseAttribution.getResponseAttributionsSnapshot(
    [primary, fallback, streamPrimary, fallbackStreamPrimary, streamingFallback],
    [
      { name: primary.name, placeholderId: "MODEL_PLACEHOLDER_M101", placeholderValue: 1101 },
      { name: streamPrimary.name, placeholderId: "MODEL_PLACEHOLDER_M102", placeholderValue: 1102 },
      { name: fallbackStreamPrimary.name, placeholderId: "MODEL_PLACEHOLDER_M103", placeholderValue: 1103 },
    ],
    dataDir,
  );
  check("persisted attribution records omit plaintext prompts/responses", () => {
    const raw = fs.readFileSync(savedFile, "utf8");
    assert.equal(raw.includes("hello world"), false);
    assert.ok(snapshot.records.some((r) => r.primaryName === primary.name && r.displayLabel === "Fallback Display (High)" && r.fallback === true));
    assert.ok(snapshot.records.some((r) => r.primaryName === fallbackStreamPrimary.name && r.displayLabel === "Stream Fallback Display (XHigh)" && r.fallback === true));
    const persisted = JSON.parse(raw);
    assert.equal(persisted.customHistory[fallback.name], "Fallback Display");
    assert.equal(persisted.customHistory[streamingFallback.name], "Stream Fallback Display");
  });
  await check("generation-test requests are excluded from persisted chat attributions", async () => {
    const testRes = captureResponse();
    await runCustomModelRequest(testRes, streamPrimary, body, false, [streamPrimary], true, "generation-test");
    const after = responseAttribution.getResponseAttributionsSnapshot([streamPrimary], [{ name: streamPrimary.name, placeholderValue: 1102 }], dataDir);
    assert.equal(after.records.length, snapshot.records.length);
  });

  function loadMainWorldResolver(filePath) {
    const src = fs.readFileSync(filePath, "utf8");
    const marker = "const RESPONSE_ATTRIBUTION_MAIN_WORLD = `";
    const start = src.indexOf(marker);
    assert.ok(start >= 0, `missing Main World script in ${path.basename(filePath)}`);
    const bodyStart = start + marker.length;
    const end = src.indexOf("`;", bodyStart);
    assert.ok(end > bodyStart, `unterminated Main World script in ${path.basename(filePath)}`);
    const templateCode = src.slice(bodyStart, end);
    const evaluated = vm.runInNewContext("`" + templateCode + "`");
    const sandbox = {
      window: { addEventListener: () => {}, postMessage: () => {} },
      document: {
        getElementById: () => ({}),
        head: { append: () => {} },
        querySelector: () => null,
        querySelectorAll: () => [],
        createElement: () => ({ setAttribute() {}, style: {} }),
        body: null,
        documentElement: null,
      },
      TextEncoder,
      Uint8Array,
      Int32Array,
      DataView,
      Array,
      Set,
      WeakMap,
      WeakSet,
      Math,
      Number,
      String,
      Object,
      queueMicrotask,
    };
    sandbox.window.window = sandbox.window;
    vm.runInNewContext(evaluated, sandbox, { filename: path.basename(filePath) });
    assert.equal(typeof sandbox.window.__agResolveTurnAttribution, "function");
    return { resolve: sandbox.window.__agResolveTurnAttribution, src, mainWorldCode: evaluated };
  }

  for (const preloadFile of [
    path.join(PLUGIN, "assets", "modelPatch", "customPreload.js"),
    path.join(PLUGIN, "assets", "preload-inject.js"),
  ]) {
    const labelName = path.basename(preloadFile);
    const { resolve, src, mainWorldCode } = loadMainWorldResolver(preloadFile);
    check(`${labelName} resolves fallback, native/custom/historical, mixed turns, and unknown enums`, () => {
      const nonStreamStep = [{
        metadata: { generatorModel: 1101 },
        step: { case: "plannerResponse", value: { response: "ok", thinking: "", toolCalls: [] } },
      }];
      const nonStreamOut = resolve(snapshot, nonStreamStep);
      assert.equal(nonStreamOut.label, "Fallback Display (High)");
      assert.equal(nonStreamOut.matchedRecord, true);

      const streamFallbackStep = [{
        metadata: { generatorModel: 1103 },
        step: { case: "plannerResponse", value: { response: "hello world", thinking: "", toolCalls: [] } },
      }];
      const streamFallbackOut = resolve(snapshot, streamFallbackStep);
      assert.equal(streamFallbackOut.label, "Stream Fallback Display (XHigh)");
      assert.equal(streamFallbackOut.matchedRecord, true);

      const multiStepTurn = [
        { metadata: { generatorModel: 1102 }, step: { case: "plannerResponse", value: { response: "hello world", thinking: "", toolCalls: [] } } },
        { metadata: { generatorModel: 1101 }, step: { case: "plannerResponse", value: { response: "ok", thinking: "", toolCalls: [] } } },
      ];
      assert.equal(resolve(snapshot, multiStepTurn).label, "Fallback Display (High)");

      const historicalStep = [{
        metadata: { generatorModel: 1102 },
        step: { case: "plannerResponse", value: { response: "older turn without attribution record", thinking: "", toolCalls: [] } },
      }];
      const histOut = resolve(snapshot, historicalStep);
      assert.equal(histOut.label, "Stream Primary Display");
      assert.equal(histOut.matchedRecord, false);

      const builtinStep = [{
        metadata: { generatorModel: 35 },
        step: { case: "plannerResponse", value: { response: "ok", thinking: "", toolCalls: [] } },
      }];
      assert.equal(resolve(snapshot, builtinStep).label, "");

      const namedNativeStep = [{
        metadata: { generatorModel: 333 },
        step: { case: "plannerResponse", value: { response: "ok", thinking: "", toolCalls: [] } },
      }];
      assert.equal(resolve(snapshot, namedNativeStep).label, "Claude 4.5 Sonnet");

      const fiberNativeStep = [{
        metadata: { generatorModel: 1528 },
        step: { case: "plannerResponse", value: { response: "ok", thinking: "", toolCalls: [] } },
      }];
      const fiberNativeOut = resolve(snapshot, fiberNativeStep, {
        1528: { label: "Gemini 4 Hydrogen (High)", isCustom: false },
      });
      assert.equal(fiberNativeOut.label, "Gemini 4 Hydrogen (High)");
      assert.equal(fiberNativeOut.isCustom, false);

      responseAttribution.recordNativeCatalog({
        models: {
          "gemini-4-neon": { displayName: "Gemini 4 Neon (Medium)", model: "MODEL_PLACEHOLDER_M525" },
          "custom-should-ignore": { displayName: "Fake Custom", model: "MODEL_PLACEHOLDER_M525" },
        },
        clientModelConfigs: [
          { label: "Claude Opus 5.5 (Thinking)", modelOrAlias: { choice: { case: "model", value: 1318 } }, isCustom: false },
        ],
      });
      const richSnapshot = responseAttribution.getResponseAttributionsSnapshot(
        [streamPrimary],
        [{ name: streamPrimary.name, placeholderValue: 1102 }],
        dataDir,
        { "models/custom/deleted-step-preview": 594 },
      );
      assert.equal(richSnapshot.modelsByEnum["1525"].displayLabel, "Gemini 4 Neon (Medium)");
      assert.equal(richSnapshot.modelsByEnum["1318"].displayLabel, "Claude Opus 5.5 (Thinking)");
      assert.equal(richSnapshot.modelsByEnum["1594"].displayLabel, "deleted-step-preview");

      const mixedFinalNativeTurn = [
        { metadata: { generatorModel: 1102 }, step: { case: "plannerResponse", value: { response: "hello world", thinking: "", toolCalls: [] } } },
        { metadata: { generatorModel: 1525 }, step: { case: "plannerResponse", value: { response: "ok", thinking: "", toolCalls: [] } } },
      ];
      assert.equal(resolve(richSnapshot, mixedFinalNativeTurn).label, "Gemini 4 Neon (Medium)");

      const deletedCustomStep = [{
        metadata: { generatorModel: 1594 },
        step: { case: "plannerResponse", value: { response: "older deleted model turn", thinking: "", toolCalls: [] } },
      }];
      assert.equal(resolve(richSnapshot, deletedCustomStep).label, "deleted-step-preview");

      const unicodeText = "你好世界 🎉\r\n第二行";
      responseAttribution.recordAttribution({
        primaryName: streamPrimary.name,
        effectiveModel: { name: "models/custom/unicode", displayName: "Unicode Fallback" },
        responseText: unicodeText,
        timestamp: Date.now(),
      });
      const unicodeSnapshot = responseAttribution.getResponseAttributionsSnapshot(
        [streamPrimary],
        [{ name: streamPrimary.name, placeholderValue: 1102 }],
        dataDir,
      );
      const unicodeOut = resolve(unicodeSnapshot, [{
        metadata: { generatorModel: 1102 },
        step: { case: "plannerResponse", value: { response: unicodeText, thinking: "", toolCalls: [] } },
      }]);
      assert.equal(unicodeOut.label, "Unicode Fallback");
      assert.equal(unicodeOut.matchedRecord, true);
    });
    check(`${labelName} keeps model attribution accessible without inserting React children`, () => {
      assert.ok(src.includes("const attributionA11y = new WeakMap()"));
      assert.ok(src.includes("applyRowAttribution(row, result.label)"));
      assert.ok(src.includes("row.setAttribute('aria-label', accessibleLabel)"));
      assert.ok(src.includes("row.setAttribute('role', 'group')"));
      assert.ok(mainWorldCode.includes('content:attr(data-ag-model-version) / ""'));
      assert.ok(mainWorldCode.includes('attr(data-ag-model-version) / ""'));
      assert.ok(src.includes("attributionA11y.delete(row)"));
      assert.equal(mainWorldCode.includes("row.appendChild"), false);
      assert.equal(mainWorldCode.includes("row.removeChild"), false);
    });
    check(`${labelName} balances timestamp and model separator spacing`, () => {
      const timestampRule = mainWorldCode
        .split(':has(> span[data-screenshot-volatile])::after{')[1]
        ?.split('}')[0];
      assert.ok(timestampRule, 'missing timestamp separator rule');
      assert.ok(timestampRule.includes('00b7'), 'missing middle dot');
      assert.equal((timestampRule.match(/00a0/g) || []).length, 2, 'expected symmetric separator spacing');
      assert.ok(timestampRule.includes('padding-inline-start:0'), 'timestamp variant must remove extra inline padding');
      assert.ok(timestampRule.includes('margin-inline-start:-0.25rem'), 'timestamp variant must offset the native flex gap');
    });
    check(`${labelName} keeps immediate picker search scheduling and rAF focus`, () => {
      assert.ok(src.includes("schedulePickerCheck()"));
      assert.ok(src.includes("window.requestAnimationFrame(focusSearch)"));
      assert.ok(src.includes("triggerLabel"));
      assert.ok(src.includes("/^Select model\\b/i.test(triggerLabel)"));
      assert.ok(src.includes("installResponseAttribution()"));
    });
  }
} finally {
  stopCustomRequests();
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(scratch, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} response-attribution check(s) failed` : "\nall response-attribution checks passed");
process.exit(failed ? 1 : 0);
