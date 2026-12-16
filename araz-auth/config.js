'use strict';
const fs = require('fs');
const path = require('path');

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(trimmed);
    if (!m) continue;
    let value = m[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(m[1] in process.env)) process.env[m[1]] = value;
  }
}

loadEnvFile(path.join(__dirname, '..', '.env'));

const config = {
  port: parseInt(process.env.PORT || '3000', 10),
  mongoUri: (process.env.ARAZ_MONGO_URI || process.env.MONGO_URI) || '',
  dbName: process.env.ARAZ_DB_NAME || process.env.DB_NAME || 'aras',
  tokenSecret: (process.env.ARAZ_TOKEN_SECRET || process.env.TOKEN_SECRET) || '',
  adminKey: (process.env.ARAZ_ADMIN_KEY || process.env.ADMIN_KEY) || '',
  loginLimit: parseInt(process.env.LOGIN_LIMIT || '10', 10),
  heartbeatLimit: parseInt(process.env.HEARTBEAT_LIMIT || '30', 10),
  tokenTtlSec: parseInt(process.env.TOKEN_TTL_SEC || '1800', 10),
  keyCacheTtlMs: parseInt(process.env.KEY_CACHE_TTL_MS || '15000', 10),
};

if (!config.mongoUri) throw new Error('MONGO_URI is required in .env');
if (!config.tokenSecret || config.tokenSecret.length < 32) {
  throw new Error('TOKEN_SECRET must be set in .env (min 32 chars)');
}
if (!config.adminKey || config.adminKey.length < 16) {
  throw new Error('ADMIN_KEY must be set in .env (min 16 chars)');
}

module.exports = config;
