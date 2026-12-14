'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

let osCryptKey;
let osCryptChecked = false;

function unwrapOsCryptKey() {
  if (osCryptChecked) return osCryptKey;
  osCryptChecked = true;
  try {
    const statePath = path.join(process.env.APPDATA || '', 'Antigravity', 'Local State');
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    const raw = Buffer.from(state.os_crypt.encrypted_key, 'base64');
    if (raw.subarray(0, 5).toString('utf8') !== 'DPAPI') return undefined;
    const script = path.join(os.tmpdir(), `agy-dpapi-${process.pid}.ps1`);
    fs.writeFileSync(script, [
      'param([string]$InB64)',
      'Add-Type -AssemblyName System.Security',
      '$in = [Convert]::FromBase64String($InB64)',
      "$out = [System.Security.Cryptography.ProtectedData]::Unprotect($in, $null, 'CurrentUser')",
      '[Convert]::ToBase64String($out)',
    ].join('\r\n'));
    try {
      const keyB64 = execFileSync('powershell.exe', [
        '-NoProfile',
        '-File',
        script,
        '-InB64',
        raw.subarray(5).toString('base64'),
      ], { encoding: 'utf8', windowsHide: true }).trim();
      const key = Buffer.from(keyB64, 'base64');
      if (key.length === 32) osCryptKey = key;
    } finally {
      fs.rmSync(script, { force: true });
    }
  } catch {
    osCryptKey = undefined;
  }
  return osCryptKey;
}

function decryptString(encrypted) {
  const key = unwrapOsCryptKey();
  const blob = Buffer.isBuffer(encrypted) ? encrypted : Buffer.from(encrypted);
  if (!key || blob.subarray(0, 3).toString('utf8') !== 'v10' || blob.length < 31) {
    throw new Error('OS credential decryption is unavailable');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, blob.subarray(3, 15));
  decipher.setAuthTag(blob.subarray(blob.length - 16));
  return Buffer.concat([
    decipher.update(blob.subarray(15, blob.length - 16)),
    decipher.final(),
  ]).toString('utf8');
}

module.exports = {
  app: {
    getPath() {
      return os.homedir();
    },
    getAppPath() {
      return '';
    },
  },
  safeStorage: {
    isEncryptionAvailable() {
      return !!unwrapOsCryptKey();
    },
    decryptString,
  },
};
