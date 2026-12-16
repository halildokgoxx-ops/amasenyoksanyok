'use strict';
const { MongoClient } = require('mongodb');
const config = require('./config');

let client = null;
let db = null;

async function connect() {
  if (db) return db;
  client = new MongoClient(config.mongoUri, { serverSelectionTimeoutMS: 10000 });
  await client.connect();
  db = client.db(config.dbName);
  await ensureIndexes();
  return db;
}

async function ensureIndexes() {
  await db.collection('fivem_keys').createIndex({ key_hash: 1 }, { unique: true });
  await db.collection('fivem_keys').createIndex({ key_id: 1 }, { unique: true });
  await db.collection('fivem_keys').createIndex({ alias: 1 });
  await db.collection('fivem_audit').createIndex({ ts: -1 });
}

function keys() {
  return db.collection('fivem_keys');
}

function audit() {
  return db.collection('fivem_audit');
}

// ---- real store collections (Araz Store panel) ----
function storeKeys() {
  return db.collection('store_keys');
}

function storeProducts() {
  return db.collection('store_products');
}

function storeLogs() {
  return db.collection('store_key_logs');
}

async function close() {
  if (client) await client.close();
  client = null;
  db = null;
}

module.exports = { connect, close, keys, audit, storeKeys, storeProducts, storeLogs };
