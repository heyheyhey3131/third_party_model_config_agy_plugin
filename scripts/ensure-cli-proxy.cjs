'use strict';

const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { spawn } = require('node:child_process');

const PORT = Number(process.env.AGY_MODEL_PATCH_PORT || 51099);
const SCRIPT = __filename;
const STUBS = path.join(__dirname, 'stubs');
const RUNTIME = path.join(__dirname, '..', 'assets', 'modelPatch');
const DATA_DIR = path.join(os.homedir(), '.gemini', 'antigravity');

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    const done = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(400, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

function installStubs() {
  const orig = Module._resolveFilename;
  Module._resolveFilename = function (request, parent, isMain, options) {
    if (request === 'electron-log' || request === 'electron') {
      return path.join(STUBS, `${request}.js`);
    }
    return orig.call(this, request, parent, isMain, options);
  };
}

async function serve() {
  if (!fs.existsSync(path.join(RUNTIME, 'proxy.js'))) {
    throw new Error(`model patch runtime missing: ${RUNTIME}`);
  }
  installStubs();
  const { startProxy } = require(path.join(RUNTIME, 'proxy.js'));
  const port = await startProxy({
    port: PORT,
    dataDirectory: DATA_DIR,
    ideCloudCodeRouting: true,
    allowLanguageServerRouting: false,
  });
  process.stdout.write(`cli-proxy listening http://127.0.0.1:${port}\n`);
  process.stdin.resume();
}

async function ensure() {
  if (await portOpen(PORT)) {
    process.stdout.write(`cli-proxy already listening on ${PORT}\n`);
    return;
  }
  const child = spawn(process.execPath, [SCRIPT, '--serve'], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: process.env,
  });
  child.unref();
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (await portOpen(PORT)) {
      process.stdout.write(`cli-proxy started on ${PORT}\n`);
      return;
    }
    await new Promise((done) => setTimeout(done, 150));
  }
  throw new Error(`CLI model proxy did not start on 127.0.0.1:${PORT}`);
}

const mode = process.argv.includes('--serve') ? 'serve' : 'ensure';
(mode === 'serve' ? serve() : ensure()).catch((error) => {
  process.stderr.write(`${error && error.stack ? error.stack : error}\n`);
  process.exit(1);
});
