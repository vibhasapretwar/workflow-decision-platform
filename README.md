# Workflow Decision Platform

A configurable, resilient workflow decision engine built with Node.js and Express. Processes structured requests through multi-stage rule evaluation pipelines with full auditability, idempotency, retry logic, and zero-code-change configurability.

---

## Quick Start

```bash
# Install dependencies
npm install

# Start the server
npm start

# Run tests
npm test

# Run with coverage
npm run test:coverage
```

Server runs at `http://localhost:3000`

---

## Project Structure

```
workflow-decision-platform/
├── configs/                   # YAML workflow definitions (add new workflows here)
│   ├── loan_application.yaml
│   ├── employee_onboarding.yaml
│   └── document_verification.yaml
├── src/
│   ├── server.js              # Express app entry point
│   ├── config/
│   │   └── workflowLoader.js  # Loads YAML configs into registry
│   ├── engine/
│   │   ├── rulesEngine.js     # Pure rules evaluator
│   │   └── workflowExecutor.js# Stage orchestrator, retry, idempotency
│   ├── middleware/
│   │   └── errorHandler.js    # Global error handling
│   ├── models/
│   │   └── stateStore.js      # In-memory state + history store
│   ├── routes/
│   │   ├── requestRoutes.js   # POST/GET request endpoints
│   │   ├── workflowRoutes.js  # Workflow management endpoints
│   │   └── auditRoutes.js     # Audit trail endpoints
│   ├── services/
│   │   ├── auditLogger.js     # Append-only audit log
│   │   └── externalService.js # Simulated external dependencies
│   └── utils/
│       └── validator.js       # AJV schema validation
└── tests/
    ├── workflow.test.js        # Integration tests
    └── rulesEngine.test.js     # Unit tests
```

---

## API Reference

### Submit a Request
```
POST /api/requests
```
```json
{
  "workflowId": "loan_application",
  "requestId": "req-001",
  "payload": {
    "applicant": {
      "age": 30,
      "annualIncome": 60000,
      "employmentStatus": "employed",
      "name": "Jane Doe"
    },
    "loanAmount": 100000,
    "loanTermYears": 15
  }
}
```

**Response:**
```json
{
  "requestId": "req-001",
  "status": "approved",
  "workflowId": "loan_application",
  "stageResults": [
    {
      "stageId": "eligibility_check",
      "name": "Basic Eligibility",
      "outcome": "approved",
      "trace": [
        { "ruleId": "age_check", "passed": true, "value": 30 },
        { "ruleId": "income_check", "passed": true, "value": 60000 }
      ]
    }
  ]
}
```

### Get Request State
```
GET /api/requests/:requestId
GET /api/requests/:requestId/history
GET /api/requests?status=approved&workflowId=loan_application
```

### Audit Trail
```
GET /api/audit/:requestId
GET /api/audit
```

### Workflow Management
```
GET  /api/workflows
GET  /api/workflows/:workflowId
POST /api/workflows          # Register a new workflow at runtime
```

### Health Check
```
GET /health
```

---

## Workflow Configuration

Add a new workflow by creating a `.yaml` file in `configs/` — no code changes needed.

```yaml
workflowId: vendor_approval
name: Vendor Approval Workflow
description: Approves vendors through compliance and financial checks

stages:
  - stageId: compliance_check
    name: Compliance Rules
    type: rules                   # rules | external | transform
    rules:
      - ruleId: registration_check
        description: Vendor must be registered
        condition:
          field: vendor.isRegistered
          operator: eq
          value: true
        onFail: rejected           # rejected | manual_review
        stopOnFail: true           # stop evaluating further rules

  - stageId: financial_verification
    name: Financial Verification
    type: external
    dependency: credit_bureau      # maps to externalService.js
    onDependencyFailure: manual_review
    rules:
      - ruleId: credit_threshold
        description: Credit score >= 700
        condition:
          field: _external.creditScore   # _external = response from dependency
          operator: gte
          value: 700
        onFail: rejected
```

### Supported Operators
| Operator | Description |
|----------|-------------|
| `eq`     | Equal |
| `neq`    | Not equal |
| `gt`     | Greater than |
| `gte`    | Greater than or equal |
| `lt`     | Less than |
| `lte`    | Less than or equal |
| `in`     | Value in array |
| `nin`    | Value not in array |
| `exists` | Field present and not null |
| `regex`  | Regex match |

### Logical Grouping
```yaml
condition:
  logic: AND    # or OR
  conditions:
    - field: age
      operator: gte
      value: 18
    - field: income
      operator: gte
      value: 30000
```

---

## Possible Statuses

| Status | Description |
|--------|-------------|
| `processing` | Workflow currently executing |
| `approved` | All stages passed |
| `rejected` | A rule failed with `onFail: rejected` |
| `manual_review` | Routed for human review (soft failure or dependency outage) |
| `failed` | Unexpected system error |

---

## Idempotency

Submit the same `requestId` multiple times safely. The system:
- Returns the existing result immediately (HTTP 200 with `idempotent: true`)
- Does not re-execute the workflow
- Records a `IDEMPOTENT_SKIP` audit event

---

## External Dependencies (Simulated)

| Dependency | What it simulates |
|------------|-------------------|
| `credit_bureau` | Returns a credit score based on income |
| `identity_check` | Returns match score for identity verification |
| `background_check` | Returns clearance status |
| `document_verify` | Verifies submitted documents |

Retry logic: up to **3 attempts** with exponential backoff (500ms, 1s, 1.5s). On exhaustion, routes to `onDependencyFailure` outcome (`manual_review` or `skip`).

---

## Scaling Considerations

- **State Store**: Replace `stateStore.js` with PostgreSQL/DynamoDB for persistence and horizontal scaling
- **Audit Log**: Stream to a dedicated logging service (e.g. CloudWatch, Datadog) or append-only DB table
- **External Calls**: Add circuit breaker (e.g. `opossum`) for production dependency management
- **Workflow Configs**: Store configs in a database or S3 to enable hot-reload without restart
- **Concurrency**: The executor is idempotent-safe but a distributed lock (Redis) should guard concurrent duplicate submissions
- **Queue**: For long-running workflows, decouple execution via a job queue (Bull, SQS)
