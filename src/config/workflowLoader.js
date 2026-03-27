'use strict';

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const workflowRegistry = new Map();

function loadAllWorkflows() {
  const configDir = path.join(__dirname, '../../configs');
  if (!fs.existsSync(configDir)) return;

  const files = fs.readdirSync(configDir).filter(f => f.endsWith('.yaml') || f.endsWith('.yml'));
  files.forEach(file => {
    const filePath = path.join(configDir, file);
    const raw = fs.readFileSync(filePath, 'utf8');
    const config = yaml.load(raw);
    workflowRegistry.set(config.workflowId, config);
    console.log(`Loaded workflow: ${config.workflowId}`);
  });
}

function getWorkflow(workflowId) {
  return workflowRegistry.get(workflowId) || null;
}

function getAllWorkflows() {
  return Array.from(workflowRegistry.values());
}

function registerWorkflow(config) {
  workflowRegistry.set(config.workflowId, config);
}

module.exports = { loadAllWorkflows, getWorkflow, getAllWorkflows, registerWorkflow };
