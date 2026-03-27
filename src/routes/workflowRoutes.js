'use strict';

const express = require('express');
const router = express.Router();
const { getAllWorkflows, getWorkflow, registerWorkflow } = require('../config/workflowLoader');

// GET /api/workflows - List all loaded workflows
router.get('/', (req, res) => {
  const workflows = getAllWorkflows().map(w => ({
    workflowId: w.workflowId,
    name: w.name,
    description: w.description,
    stages: w.stages.length
  }));
  res.json({ total: workflows.length, workflows });
});

// GET /api/workflows/:workflowId - Get full workflow config
router.get('/:workflowId', (req, res) => {
  const wf = getWorkflow(req.params.workflowId);
  if (!wf) return res.status(404).json({ error: 'Workflow not found' });
  res.json(wf);
});

// POST /api/workflows - Register a new workflow at runtime
router.post('/', (req, res) => {
  const config = req.body;
  if (!config.workflowId || !config.stages) {
    return res.status(400).json({ error: 'workflowId and stages are required' });
  }
  registerWorkflow(config);
  res.status(201).json({ message: 'Workflow registered', workflowId: config.workflowId });
});

module.exports = router;
