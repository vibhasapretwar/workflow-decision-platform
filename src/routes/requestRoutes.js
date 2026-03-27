'use strict';

const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const { getWorkflow } = require('../config/workflowLoader');
const { executeWorkflow } = require('../engine/workflowExecutor');
const stateStore = require('../models/stateStore');
const { validate } = require('../utils/validator');

// POST /api/requests - Submit a new workflow request
router.post('/', async (req, res, next) => {
  try {
    const body = req.body;

    // Auto-generate requestId if not provided
    if (!body.requestId) body.requestId = uuidv4();

    const { valid, errors } = validate('submitRequest', body);
    if (!valid) return res.status(400).json({ error: 'Validation failed', details: errors });

    const { workflowId, requestId, payload } = body;

    const workflowConfig = getWorkflow(workflowId);
    if (!workflowConfig) {
      return res.status(404).json({ error: `Workflow not found: ${workflowId}` });
    }

    const result = await executeWorkflow(workflowConfig, requestId, payload);
    const statusCode = result.idempotent ? 200 : 201;
    return res.status(statusCode).json(result);

  } catch (err) {
    next(err);
  }
});

// GET /api/requests/:requestId - Get current state of a request
router.get('/:requestId', (req, res) => {
  const state = stateStore.get(req.params.requestId);
  if (!state) return res.status(404).json({ error: 'Request not found' });
  res.json(state);
});

// GET /api/requests/:requestId/history - Get full state change history
router.get('/:requestId/history', (req, res) => {
  const history = stateStore.getHistory(req.params.requestId);
  if (!history.length) return res.status(404).json({ error: 'No history found for this request' });
  res.json({ requestId: req.params.requestId, history });
});

// GET /api/requests - List all requests
router.get('/', (req, res) => {
  const all = stateStore.getAll();
  const { status, workflowId } = req.query;
  let filtered = all;
  if (status) filtered = filtered.filter(r => r.status === status);
  if (workflowId) filtered = filtered.filter(r => r.workflowId === workflowId);
  res.json({ total: filtered.length, requests: filtered });
});

module.exports = router;
