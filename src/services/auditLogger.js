'use strict';

const auditLog = [];

function log(requestId, event, data) {
  const entry = {
    requestId,
    event,
    data,
    timestamp: new Date().toISOString()
  };
  auditLog.push(entry);
}

function getByRequestId(requestId) {
  return auditLog.filter(e => e.requestId === requestId);
}

function getAll() {
  return [...auditLog];
}

function clear() {
  auditLog.length = 0;
}

module.exports = { log, getByRequestId, getAll, clear };
