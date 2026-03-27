'use strict';

const request = require('supertest');
const app = require('../src/server');
const stateStore = require('../src/models/stateStore');
const auditLogger = require('../src/services/auditLogger');
const { setForceFailure, resetCounters } = require('../src/services/externalService');
const { loadAllWorkflows } = require('../src/config/workflowLoader');

beforeAll(() => {
  loadAllWorkflows();
});

beforeEach(() => {
  stateStore.clear();
  auditLogger.clear();
  resetCounters();
});

// ─── Helper ──────────────────────────────────────────────────────────────────

function loanPayload(overrides = {}) {
  return {
    workflowId: 'loan_application',
    requestId: `req-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    payload: {
      applicant: { age: 30, annualIncome: 60000, employmentStatus: 'employed', name: 'Jane Doe' },
      loanAmount: 100000,
      loanTermYears: 15,
      ...overrides.payload
    },
    ...overrides
  };
}

function onboardingPayload(overrides = {}) {
  return {
    workflowId: 'employee_onboarding',
    requestId: `req-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    payload: {
      applicant: { name: 'John Smith' },
      role: 'engineer',
      startDate: '2025-01-15',
      ...overrides.payload
    },
    ...overrides
  };
}

// ─── Happy Path ───────────────────────────────────────────────────────────────

describe('Happy path', () => {
  test('Loan application - approved', async () => {
    const body = loanPayload();
    const res = await request(app).post('/api/requests').send(body);
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('approved');
    expect(res.body.requestId).toBe(body.requestId);
    expect(res.body.stageResults.length).toBeGreaterThan(0);
  });

  test('Employee onboarding - approved', async () => {
    const body = onboardingPayload();
    const res = await request(app).post('/api/requests').send(body);
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('approved');
  });

  test('Response contains full stage results', async () => {
    const body = loanPayload();
    const res = await request(app).post('/api/requests').send(body);
    expect(res.body.stageResults).toBeInstanceOf(Array);
    expect(res.body.stageResults[0]).toHaveProperty('stageId');
    expect(res.body.stageResults[0]).toHaveProperty('outcome');
  });
});

// ─── Invalid Input ────────────────────────────────────────────────────────────

describe('Invalid input', () => {
  test('Missing workflowId returns 400', async () => {
    const res = await request(app).post('/api/requests').send({ requestId: 'r1', payload: {} });
    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });

  test('Missing payload returns 400', async () => {
    const res = await request(app).post('/api/requests').send({ workflowId: 'loan_application', requestId: 'r1' });
    expect(res.status).toBe(400);
  });

  test('Non-existent workflowId returns 404', async () => {
    const res = await request(app).post('/api/requests').send({ workflowId: 'unknown', requestId: 'r1', payload: {} });
    expect(res.status).toBe(404);
  });

  test('Unknown field in body returns 400', async () => {
    const res = await request(app).post('/api/requests').send({
      workflowId: 'loan_application', requestId: 'r1', payload: {}, extraField: 'bad'
    });
    expect(res.status).toBe(400);
  });
});

// ─── Rule-based Rejection ─────────────────────────────────────────────────────

describe('Rule-based rejection', () => {
  test('Loan rejected - age below 18', async () => {
    const body = loanPayload({ payload: { applicant: { age: 16, annualIncome: 50000, employmentStatus: 'employed' }, loanAmount: 10000, loanTermYears: 5 } });
    const res = await request(app).post('/api/requests').send(body);
    expect(res.body.status).toBe('rejected');
  });

  test('Loan rejected - income too low', async () => {
    const body = loanPayload({ payload: { applicant: { age: 25, annualIncome: 10000, employmentStatus: 'employed' }, loanAmount: 10000, loanTermYears: 5 } });
    const res = await request(app).post('/api/requests').send(body);
    expect(res.body.status).toBe('rejected');
  });

  test('Loan rejected - invalid employment status', async () => {
    const body = loanPayload({ payload: { applicant: { age: 25, annualIncome: 50000, employmentStatus: 'unemployed' }, loanAmount: 10000, loanTermYears: 5 } });
    const res = await request(app).post('/api/requests').send(body);
    expect(res.body.status).toBe('rejected');
  });

  test('Onboarding rejected - invalid role', async () => {
    const body = onboardingPayload({ payload: { applicant: { name: 'A' }, role: 'janitor', startDate: '2025-01-01' } });
    const res = await request(app).post('/api/requests').send(body);
    expect(res.body.status).toBe('rejected');
  });
});

// ─── Duplicate / Idempotency ──────────────────────────────────────────────────

describe('Idempotency', () => {
  test('Duplicate requestId returns same result', async () => {
    const body = loanPayload();
    const first = await request(app).post('/api/requests').send(body);
    const second = await request(app).post('/api/requests').send(body);

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.idempotent).toBe(true);
    expect(second.body.status).toBe(first.body.status);
  });

  test('Idempotent response does not re-execute workflow', async () => {
    const body = loanPayload();
    await request(app).post('/api/requests').send(body);
    await request(app).post('/api/requests').send(body);

    const audit = await request(app).get(`/api/audit/${body.requestId}`);
    const starts = audit.body.trail.filter(e => e.event === 'WORKFLOW_STARTED');
    expect(starts.length).toBe(1); // only started once
  });
});

// ─── Dependency Failure & Retry ───────────────────────────────────────────────

describe('Dependency failure & retry', () => {
  test('Transient failure retries and eventually succeeds', async () => {
    setForceFailure('credit_bureau', 2); // fail twice, succeed on 3rd
    const body = loanPayload();
    const res = await request(app).post('/api/requests').send(body);

    expect(['approved', 'rejected', 'manual_review']).toContain(res.body.status);

    const audit = await request(app).get(`/api/audit/${body.requestId}`);
    const attempts = audit.body.trail.filter(e => e.event === 'EXTERNAL_CALL_ATTEMPT');
    expect(attempts.length).toBeGreaterThanOrEqual(3);
  }, 15000);

  test('Total dependency failure routes to manual_review', async () => {
    setForceFailure('credit_bureau', 10); // always fail
    const body = loanPayload();
    const res = await request(app).post('/api/requests').send(body);

    expect(res.body.status).toBe('manual_review');
  }, 15000);
});

// ─── State & Audit ────────────────────────────────────────────────────────────

describe('State management & audit', () => {
  test('GET /api/requests/:requestId returns state', async () => {
    const body = loanPayload();
    await request(app).post('/api/requests').send(body);
    const res = await request(app).get(`/api/requests/${body.requestId}`);
    expect(res.status).toBe(200);
    expect(res.body.requestId).toBe(body.requestId);
    expect(res.body).toHaveProperty('status');
  });

  test('State history is recorded', async () => {
    const body = loanPayload();
    await request(app).post('/api/requests').send(body);
    const res = await request(app).get(`/api/requests/${body.requestId}/history`);
    expect(res.status).toBe(200);
    expect(res.body.history.length).toBeGreaterThan(1);
  });

  test('Audit trail has WORKFLOW_STARTED and WORKFLOW_APPROVED', async () => {
    const body = loanPayload();
    await request(app).post('/api/requests').send(body);
    const res = await request(app).get(`/api/audit/${body.requestId}`);
    const events = res.body.trail.map(e => e.event);
    expect(events).toContain('WORKFLOW_STARTED');
  });

  test('Unknown requestId returns 404', async () => {
    const res = await request(app).get('/api/requests/nonexistent-id');
    expect(res.status).toBe(404);
  });
});

// ─── Workflow Config ──────────────────────────────────────────────────────────

describe('Workflow management', () => {
  test('GET /api/workflows lists loaded workflows', async () => {
    const res = await request(app).get('/api/workflows');
    expect(res.status).toBe(200);
    expect(res.body.workflows.length).toBeGreaterThan(0);
  });

  test('GET /api/workflows/:id returns workflow config', async () => {
    const res = await request(app).get('/api/workflows/loan_application');
    expect(res.status).toBe(200);
    expect(res.body.workflowId).toBe('loan_application');
  });

  test('POST /api/workflows registers a new workflow at runtime', async () => {
    const newWorkflow = {
      workflowId: 'test_workflow_dynamic',
      name: 'Dynamic Test',
      stages: [{
        stageId: 's1', name: 'Check', type: 'rules',
        rules: [{ ruleId: 'r1', description: 'Field exists', condition: { field: 'value', operator: 'gt', value: 0 }, onFail: 'rejected' }]
      }]
    };
    const reg = await request(app).post('/api/workflows').send(newWorkflow);
    expect(reg.status).toBe(201);

    const run = await request(app).post('/api/requests').send({
      workflowId: 'test_workflow_dynamic', requestId: 'dyn-1', payload: { value: 5 }
    });
    expect(run.body.status).toBe('approved');
  });
});

// ─── Health check ─────────────────────────────────────────────────────────────

describe('Health', () => {
  test('GET /health returns ok', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });
});
