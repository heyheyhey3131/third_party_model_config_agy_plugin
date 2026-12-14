'use strict';

const fs = require('node:fs');
const path = require('node:path');

const logFile = path.join(__dirname, '..', 'cli-proxy.log');

function write(level, args) {
  if (level !== 'warn' && level !== 'error') return;
  const line = args.map((value) => {
    if (typeof value === 'string') return value.slice(0, 500);
    try {
      return JSON.stringify(value).slice(0, 500);
    } catch {
      return String(value).slice(0, 500);
    }
  }).join(' ');
  try {
    fs.appendFileSync(logFile, `${new Date().toISOString()} ${level} ${line}\n`);
  } catch {
    // Logging must not break the proxy.
  }
}

function logger(level) {
  return (...args) => write(level, args);
}

const api = {
  info: logger('info'),
  warn: logger('warn'),
  error: logger('error'),
  debug: logger('debug'),
  log: logger('info'),
  verbose: logger('debug'),
  silly: logger('debug'),
  transports: { file: { level: false }, console: { level: false } },
};
api.default = api;
module.exports = api;
