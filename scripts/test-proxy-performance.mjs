// Offline regression tests for replay, budgeting and real loopback SSE transport.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import Module, { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const require = createRequire(import.meta.url);
const load = Module._load;
const noop = () => {};
const log = { debug: noop, info: noop, warn: noop, error: noop };
Module._load = function (id, ...args) {
    return id === 'electron-log' ? log : load.call(this, id, ...args);
};
const { mapGeminiToOpenAI } = require('../assets/modelPatch/proxy/translators/openai');
const { trimContext, parseRetryAfter } = require('../assets/modelPatch/proxy/requestOptions');
const { getDiagnostics } = require('../assets/modelPatch/diagnostics');
const proxy = require('../assets/modelPatch/proxy');
Module._load = load;

const call = (args, id) => ({ functionCall: { name: 'read', args, id } });
const result = (id) => ({ functionResponse: { name: 'read', id, response: 'ok' } });
const model = (...parts) => ({ role: 'model', parts });
const user = (...parts) => ({ role: 'user', parts });
const map = (...contents) => mapGeminiToOpenAI({ contents }, 'test').messages;

test('history prefixes survive replay, key reordering and identical repeated calls', () => {
    const args = { z: [2, 1], a: { y: 1, x: 0 } };
    const pair = [model(call(args)), user(result())];
    const messages = map(...pair, ...pair);
    assert.deepEqual(messages.slice(0, 2), map(model(call({ a: { x: 0, y: 1 }, z: [2, 1] })), user(result())));
    assert.deepEqual(messages, map(...pair, ...pair, user({ text: 'next' })).slice(0, 4));
    assert.notEqual(messages[1].tool_call_id, messages[3].tool_call_id);
    for (const i of [0, 2])
        assert.equal(messages[i].tool_calls[0].id, messages[i + 1].tool_call_id);
    const collision = messages[1].tool_call_id;
    const mixed = map(...pair, model(call({}, collision)), user(result(collision)));
    assert.notEqual(mixed[1].tool_call_id, collision);
    assert.equal(mixed[2].tool_calls[0].id, collision);
});

test('parallel and split results retain explicit IDs and consume generated IDs once', () => {
    const messages = map(model(call({}, 'A'), call({}), call({}, 'B'), call({})),
        user(result(), result('B')), user(result('response-only'), result('A')));
    const ids = messages[0].tool_calls.map((tool) => tool.id);
    assert.equal(new Set(ids).size, 4);
    assert.deepEqual(messages.slice(1).map((m) => m.tool_call_id), [ids[1], 'B', ids[3], 'A']);
});

test('trim respects exact UTF-8 boundaries and keeps tool exchanges together', () => {
    const turn = [user({ text: '\u4e2d\u6587' }), model(call({})), user(result())];
    const body = { contents: [user({ text: 'older' }), ...turn] };
    const cost = Math.ceil(Buffer.byteLength(JSON.stringify({ contents: turn })) / 3);
    assert.deepEqual(trimContext(body, cost + 10, 10).contents, turn);
    assert.throws(() => trimContext(body, cost + 9, 10), /contextWindow/);
    assert.equal(parseRetryAfter('75'), 75000);
});

test('loopback routes, cache reporting, timeouts and retry limits', async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-proxy-perf-'));
    const seen = [];
    const server = http.createServer(async (req, res) => {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        seen.push(JSON.parse(raw));
        if (req.url === '/rate') {
            res.writeHead(429, { 'Retry-After': '75' });
            return res.end();
        }
        if (req.url === '/retry' && seen.length === 1) {
            res.writeHead(503, { 'Retry-After': '0.01' });
            return res.end();
        }
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write('data: {"choices":[{"delta":{"reasoning_content":"thinking"}}]}\n\n');
        if (req.url === '/stall') return;
        res.write('data: {"choices":[{"delta":{"content":"answer"},"finish_reason":"stop"}]}\n\n');
        res.end('data: {"choices":[],"usage":{"prompt_tokens":100,"cached_tokens":80}}\n\ndata: [DONE]\n\n');
    });
    t.mock.method(https, 'request', () => assert.fail('unexpected external request'));
    t.after(async () => {
        await proxy.stopProxy();
        server.close();
        server.closeAllConnections();
        fs.rmSync(dir, { recursive: true, force: true });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const probe = http.createServer();
    await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const port = probe.address().port;
    await new Promise((resolve) => probe.close(resolve));
    await proxy.startProxy({ port, dataDirectory: dir });
    const run = async (route, options = {}, cloud = true) => {
        seen.length = 0;
        const name = 'models/local-test';
        const config = {
            name, provider: 'custom', apiFormat: 'openai', rawUrl: true,
            apiUrl: `http://127.0.0.1:${server.address().port}/${route}`,
            timeout: 3000, retryBudgetMs: 4000, maxRetries: 2,
            supportsThinking: true, reasoningEffort: 'high', maxOutputTokens: 32768, ...options,
        };
        fs.writeFileSync(path.join(dir, 'custom_models.json'), JSON.stringify({ models: [config] }));
        const request = { contents: [user({ text: 'test' })] };
        const endpoint = cloud ? 'v1internal:streamGenerateContent' : `v1/${name}:streamGenerateContent`;
        const response = await fetch(`http://127.0.0.1:${port}/${endpoint}`, {
            method: 'POST', body: JSON.stringify(cloud ? { model: name, request } : request),
            signal: AbortSignal.timeout(6000),
        });
        const text = await response.text();
        const record = getDiagnostics().requests[0];
        assert.equal(seen.length, record.attempts);
        return { record, text, status: response.status };
    };
    const success = await run('retry');
    assert.match(success.text, /"response":.*answer/);
    assert.equal(success.record.attempts, 2);
    assert.equal(success.record.cachedTokens, 80);
    assert.ok(success.record.firstOutputMs <= success.record.firstVisibleMs);
    assert.equal(seen[1].max_tokens, 32768);
    assert.equal(seen[1].reasoning_effort, 'high');
    const standard = await run('ok', {}, false);
    assert.match(standard.text, /answer/);
    assert.doesNotMatch(standard.text, /"response":/);
    const rate = await run('rate');
    assert.equal(rate.status, 429);
    assert.equal(rate.record.attempts, 1);
    assert.ok(rate.record.latencyMs < 3000);
    for (const [key, kind] of [['idleTimeout', 'idle'], ['timeout', 'total'], ['retryBudgetMs', 'budget']]) {
        const stalled = await run('stall', { [key]: 200 });
        assert.match(stalled.text, /event: error/);
        assert.equal(stalled.record.status, 504);
        assert.equal(stalled.record.timeoutKind, kind);
        assert.equal(stalled.record.attempts, 1);
        assert.equal(stalled.record.firstVisibleMs, undefined);
    }
});
