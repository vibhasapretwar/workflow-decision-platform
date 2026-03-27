'use strict';

/**
 * In-memory state store with full lifecycle history.
 * In production, replace with a persistent store (e.g. PostgreSQL, DynamoDB).
 */

const store = new Map();     // requestId -> current state
const history = new Map();   // requestId -> array of snapshots

function upsert(requestId, state) {
  const snapshot = { ...state, _snapshotAt: new Date().toISOString() };
  store.set(requestId, { ...state });
  if (!history.has(requestId)) history.set(requestId, []);
  history.get(requestId).push(snapshot);
}

function patch(requestId, delta) {
  const current = store.get(requestId);
  if (!current) throw new Error(`State not found for requestId: ${requestId}`);
  const updated = { ...current, ...delta, updatedAt: new Date().toISOString() };
  store.set(requestId, updated);
  history.get(requestId).push({ ...updated, _snapshotAt: new Date().toISOString() });
}

function get(requestId) {
  return store.get(requestId) || null;
}

function getHistory(requestId) {
  return history.get(requestId) || [];
}

function getAll() {
  return Array.from(store.values());
}

function clear() {
  store.clear();
  history.clear();
}

module.exports = { upsert, patch, get, getHistory, getAll, clear };
