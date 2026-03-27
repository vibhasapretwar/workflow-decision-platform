'use strict';

const { evaluateRules } = require('./rulesEngine');
const { callExternalDependency } = require('../services/externalService');
const stateStore = require('../models/stateStore');
const auditLogger = require('../services/auditLogger');
const { v4: uuidv4 } = require('uuid');

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 500;

async function executeWorkflow(workflowConfig, requestId, payload) {
  const existing = stateStore.get(requestId);

  // Idempotency: return existing result if already completed
  if (existing && ['approved', 'rejected', 'manual_review'].includes(existing.status)) {
    auditLogger.log(requestId, 'IDEMPOTENT_SKIP', { message: 'Request already processed', status: existing.status });
    return { idempotent: true, ...existing };
  }

  // Resume from last stage if partially processed
  const startStageIndex = existing ? existing.currentStageIndex : 0;
  const stageResults = existing ? [...existing.stageResults] : [];

  stateStore.upsert(requestId, {
    requestId,
    workflowId: workflowConfig.workflowId,
    status: 'processing',
    payload,
    stageResults,
    currentStageIndex: startStageIndex,
    createdAt: existing ? existing.createdAt : new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  auditLogger.log(requestId, 'WORKFLOW_STARTED', {
    workflowId: workflowConfig.workflowId,
    resumedFrom: startStageIndex
  });

  const stages = workflowConfig.stages;

  for (let i = startStageIndex; i < stages.length; i++) {
    const stage = stages[i];

    // Update current stage index in state
    stateStore.patch(requestId, { currentStageIndex: i });

    auditLogger.log(requestId, 'STAGE_STARTED', { stageId: stage.stageId, stageName: stage.name });

    let stageResult;

    try {
      stageResult = await executeStage(stage, payload, requestId);
    } catch (err) {
      auditLogger.log(requestId, 'STAGE_ERROR', { stageId: stage.stageId, error: err.message });
      stateStore.patch(requestId, { status: 'failed', updatedAt: new Date().toISOString() });
      throw err;
    }

    stageResults.push(stageResult);
    stateStore.patch(requestId, { stageResults, updatedAt: new Date().toISOString() });

    auditLogger.log(requestId, 'STAGE_COMPLETED', {
      stageId: stage.stageId,
      outcome: stageResult.outcome,
      trace: stageResult.trace
    });

    // Terminal outcomes
    if (stageResult.outcome === 'rejected') {
      stateStore.patch(requestId, { status: 'rejected', updatedAt: new Date().toISOString() });
      auditLogger.log(requestId, 'WORKFLOW_REJECTED', { stageId: stage.stageId });
      return buildFinalResponse(requestId);
    }

    if (stageResult.outcome === 'manual_review') {
      stateStore.patch(requestId, { status: 'manual_review', updatedAt: new Date().toISOString() });
      auditLogger.log(requestId, 'WORKFLOW_MANUAL_REVIEW', { stageId: stage.stageId });
      return buildFinalResponse(requestId);
    }
  }

  stateStore.patch(requestId, { status: 'approved', updatedAt: new Date().toISOString() });
  auditLogger.log(requestId, 'WORKFLOW_APPROVED', {});
  return buildFinalResponse(requestId);
}

async function executeStage(stage, payload, requestId) {
  const { stageId, name, type } = stage;

  if (type === 'rules') {
    const { passed, finalOutcome, trace } = evaluateRules(stage.rules, payload);
    return { stageId, name, outcome: finalOutcome, trace };
  }

  if (type === 'external') {
    return await executeExternalStage(stage, payload, requestId);
  }

  if (type === 'transform') {
    // Transform stages just enrich data, always pass
    return { stageId, name, outcome: 'approved', trace: [{ note: 'transform stage - no rules' }] };
  }

  throw new Error(`Unknown stage type: ${type}`);
}

async function executeExternalStage(stage, payload, requestId) {
  let attempt = 0;

  while (attempt < MAX_RETRIES) {
    attempt++;
    auditLogger.log(requestId, 'EXTERNAL_CALL_ATTEMPT', {
      stageId: stage.stageId,
      attempt,
      dependency: stage.dependency
    });

    try {
      const result = await callExternalDependency(stage.dependency, payload);

      auditLogger.log(requestId, 'EXTERNAL_CALL_SUCCESS', {
        stageId: stage.stageId,
        attempt,
        result
      });

      // Evaluate response rules if defined
      if (stage.rules && stage.rules.length > 0) {
        const mergedData = { ...payload, _external: result };
        const { passed, finalOutcome, trace } = evaluateRules(stage.rules, mergedData);
        return { stageId: stage.stageId, name: stage.name, outcome: finalOutcome, trace, externalResult: result };
      }

      return { stageId: stage.stageId, name: stage.name, outcome: 'approved', trace: [], externalResult: result };

    } catch (err) {
      auditLogger.log(requestId, 'EXTERNAL_CALL_FAILED', {
        stageId: stage.stageId,
        attempt,
        error: err.message
      });

      if (attempt >= MAX_RETRIES) {
        if (stage.onDependencyFailure === 'manual_review') {
          return { stageId: stage.stageId, name: stage.name, outcome: 'manual_review', trace: [{ error: err.message, note: 'dependency failure - routed to manual review' }] };
        }
        if (stage.onDependencyFailure === 'skip') {
          return { stageId: stage.stageId, name: stage.name, outcome: 'approved', trace: [{ note: 'dependency skipped after exhausted retries' }] };
        }
        throw err;
      }

      await sleep(RETRY_DELAY_MS * attempt);
    }
  }
}

function buildFinalResponse(requestId) {
  const state = stateStore.get(requestId);
  return {
    requestId,
    status: state.status,
    workflowId: state.workflowId,
    stageResults: state.stageResults,
    createdAt: state.createdAt,
    updatedAt: state.updatedAt
  };
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

module.exports = { executeWorkflow };
