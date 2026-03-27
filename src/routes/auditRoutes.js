'use strict';

const express = require('express');
const router = express.Router();
const auditLogger = require('../services/auditLogger');

// GET /api/audit/:requestId - Full audit trail for a request
router.get('/:requestId', (req, res) => {
  const entries = auditLogger.getByRequestId(req.params.requestId);
  if (!entries.length) return res.status(404).json({ error: 'No audit entries found' });
  res.json({ requestId: req.params.requestId, totalEvents: entries.length, trail: entries });
});

// GET /api/audit - All audit entries (admin)
router.get('/', (req, res) => {
  const all = auditLogger.getAll();
  res.json({ totalEvents: all.length, trail: all });
});

module.exports = router;
