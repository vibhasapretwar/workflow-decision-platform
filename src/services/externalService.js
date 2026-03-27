'use strict';

/**
 * Simulated External Dependency Service
 * Mimics real-world services like credit bureaus, identity checks, background verifications.
 * Configurable failure rate for testing retry logic.
 */

let callCount = {};
let forceFailure = {};

async function callExternalDependency(dependencyName, payload) {
  // Track calls per dependency for simulating transient failures
  callCount[dependencyName] = (callCount[dependencyName] || 0) + 1;

  await simulateLatency(100, 300);

  // If forced failure is set (for testing), fail N times then succeed
  if (forceFailure[dependencyName] && forceFailure[dependencyName] > 0) {
    forceFailure[dependencyName]--;
    throw new Error(`Simulated failure for dependency: ${dependencyName}`);
  }

  switch (dependencyName) {
    case 'credit_bureau':
      return simulateCreditBureau(payload);
    case 'identity_check':
      return simulateIdentityCheck(payload);
    case 'background_check':
      return simulateBackgroundCheck(payload);
    case 'document_verify':
      return simulateDocumentVerify(payload);
    default:
      throw new Error(`Unknown external dependency: ${dependencyName}`);
  }
}

function simulateCreditBureau(payload) {
  const score = payload.applicant?.annualIncome
    ? Math.min(850, 500 + Math.floor(payload.applicant.annualIncome / 1000))
    : 620;
  return { creditScore: score, bureau: 'SimBureau', fetchedAt: new Date().toISOString() };
}

function simulateIdentityCheck(payload) {
  const name = payload.applicant?.name || '';
  return {
    verified: name.length > 2,
    matchScore: name.length > 2 ? 0.97 : 0.3,
    provider: 'SimIdentity'
  };
}

function simulateBackgroundCheck(payload) {
  return {
    clearance: 'clean',
    flagCount: 0,
    provider: 'SimBackground',
    completedAt: new Date().toISOString()
  };
}

function simulateDocumentVerify(payload) {
  const hasDoc = payload.documents && payload.documents.length > 0;
  return {
    allVerified: hasDoc,
    verifiedCount: hasDoc ? payload.documents.length : 0,
    provider: 'SimDocVerify'
  };
}

function simulateLatency(minMs, maxMs) {
  const delay = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  return new Promise(resolve => setTimeout(resolve, delay));
}

// Test utilities
function setForceFailure(dependencyName, times) {
  forceFailure[dependencyName] = times;
}

function resetCounters() {
  callCount = {};
  forceFailure = {};
}

module.exports = { callExternalDependency, setForceFailure, resetCounters };
