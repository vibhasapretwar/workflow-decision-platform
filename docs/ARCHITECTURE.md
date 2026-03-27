# Architecture Document: Workflow Decision Platform

## 1. Overview

The Workflow Decision Platform is a configurable, stateful rule evaluation engine. It accepts structured requests, routes them through a pipeline of rule-based and external stages, manages state transitions, and produces traceable decisions with full audit trails.

---

## 2. System Components

```
┌─────────────────────────────────────────────────────────┐
│                     Express HTTP API                     │
│   /api/requests   /api/workflows   /api/audit  /health  │
└────────────────────────┬────────────────────────────────┘
                         │
              ┌──────────▼──────────┐
              │   Input Validator   │  (AJV schema validation)
              └──────────┬──────────┘
                         │
              ┌──────────▼──────────┐
              │  Workflow Loader    │  (YAML config registry)
              └──────────┬──────────┘
                         │
              ┌──────────▼──────────┐
              │  Workflow Executor  │  (stage orchestrator)
              └──┬──────────────┬───┘
                 │              │
    ┌────────────▼───┐   ┌──────▼────────────┐
    │  Rules Engine  │   │  External Service  │
    │ (pure, sync)   │   │ (async + retries)  │
    └────────────────┘   └───────────────────┘
                 │              │
              ┌──▼──────────────▼───┐
              │     State Store     │  (lifecycle + history)
              └─────────┬───────────┘
                        │
              ┌─────────▼───────────┐
              │    Audit Logger     │  (append-only event log)
              └─────────────────────┘
```

---

## 3. Data Flow

1. **Client** sends `POST /api/requests` with `{ workflowId, requestId, payload }`
2. **Validator** checks the request schema using AJV
3. **Workflow Loader** resolves the YAML config for the given `workflowId`
4. **Workflow Executor** checks the State Store for an existing entry (idempotency guard)
5. For each **stage** in order:
   - `rules` stage → Rules Engine evaluates conditions, returns trace
   - `external` stage → External Service called with retry logic; response rules evaluated against merged data
   - Terminal outcomes (`rejected`, `manual_review`) short-circuit remaining stages
6. Final status written to **State Store** with full stage results
7. All transitions appended to **Audit Logger**
8. Response returned to client with status, stage results, and decision trace

---

## 4. Key Design Decisions

### 4.1 Configuration-Driven Workflows

All business logic (rules, stages, thresholds, outcomes) lives in YAML config files. The engine is generic — it does not know what a "loan" or "employee" is. Adding a new workflow requires only a new `.yaml` file and zero code changes.

**Trade-off:** YAML configs are less powerful than code (no arbitrary computation). This is intentional — it keeps configs auditable and prevents logic from leaking into data.

### 4.2 Pure Rules Engine

The rules engine is a stateless, pure function: `(rules, data) → { passed, outcome, trace }`. It has no side effects and no dependencies on the rest of the system. This makes it trivially unit-testable and replaceable.

**Trade-off:** Complex multi-entity joins or stateful comparisons require pre-enriching the payload before rule evaluation.

### 4.3 Idempotency at the Executor Level

Idempotency is checked inside `workflowExecutor` before any stage runs, using `requestId` as the natural key. If a terminal state already exists, the stored result is returned immediately without re-execution.

**Trade-off:** If a request is in-flight and a duplicate arrives, both may execute concurrently (no distributed lock). In production, a Redis lock or DB-level unique constraint on `requestId` would close this window.

### 4.4 Retry with Configurable Fallback

External stage failures retry up to 3 times with linear backoff. After exhaustion, `onDependencyFailure` determines the outcome:
- `manual_review` — routes for human intervention (safe default)
- `skip` — treats the stage as passed and continues

**Trade-off:** Retry delay is synchronous (blocks the request). For long timeouts, a job queue (Bull, SQS) is the correct approach.

### 4.5 In-Memory State Store with Snapshot History

State is stored in two Maps: current state and an array of snapshots per `requestId`. Every `patch()` call appends a new snapshot, giving a full change timeline with no additional infrastructure.

**Trade-off:** Data is lost on restart. In production, swap `stateStore.js` for a PostgreSQL adapter implementing the same interface (`get`, `upsert`, `patch`, `getHistory`). The rest of the system is decoupled from the storage implementation.

### 4.6 Append-Only Audit Log

The audit logger is a simple append-only array. Every significant event — stage start, rule trace, external call attempt, idempotent skip — is recorded with a timestamp. The log is queryable by `requestId`.

**Trade-off:** No query filtering beyond `requestId`. Production version should write to a structured log store (e.g. Elasticsearch, CloudWatch Logs).

---

## 5. Failure Handling Matrix

| Failure Type | Handling |
|---|---|
| Invalid request body | AJV validation → 400 with error details |
| Unknown workflowId | 404 response |
| Rule failure | Stage outcome set to `rejected` or `manual_review` per config |
| External dependency transient | Retry up to 3× with backoff |
| External dependency exhausted | `onDependencyFailure` outcome applied |
| Duplicate requestId (completed) | Idempotent return of stored result |
| Unexpected exception | Global error handler → 500, logged |

---

## 6. Configurability Model

Workflows are defined declaratively in YAML. The platform supports:

| Feature | How configured |
|---|---|
| New workflow | New `.yaml` file in `configs/` |
| Add/remove stage | Add/remove stage entry in YAML |
| Change threshold | Edit `value` field in rule condition |
| Change failure outcome | Edit `onFail` field |
| Add external dependency | Add `type: external` stage + new case in `externalService.js` |
| Register workflow at runtime | `POST /api/workflows` with JSON body |

---

## 7. Scaling Considerations

| Concern | Current | Production Path |
|---|---|---|
| State persistence | In-memory Map | PostgreSQL / DynamoDB |
| Audit log | In-memory array | CloudWatch / Elasticsearch |
| Concurrency safety | Single process | Redis distributed lock on `requestId` |
| Long-running workflows | Synchronous | Job queue (Bull / SQS) |
| Config hot-reload | Restart required | Config in DB, poll or event-driven reload |
| External dependencies | Simulated | Circuit breaker (opossum) + real HTTP clients |
| Horizontal scaling | Single node | Stateless API nodes + shared DB |

---

## 8. Assumptions

- `requestId` is provided by the caller and is assumed globally unique per business request
- All payload fields used in rules are present in the submitted payload (missing fields evaluate to `undefined`)
- External dependencies are trusted to return consistent schemas; no response schema validation is performed on their output
- Workflows are append-only (stages execute in order, no branching between stages)
- The platform is not responsible for notifying downstream systems about outcomes — that is the caller's responsibility
