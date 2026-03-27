'use strict';

/**
 * Rules Engine
 * Evaluates a list of rules against a data payload.
 * Returns a trace of each rule evaluated with outcome and reason.
 */

function evaluateRules(rules, data) {
  const trace = [];
  let passed = true;
  let finalOutcome = 'approved';

  for (const rule of rules) {
    const result = evaluateSingleRule(rule, data);
    trace.push(result);

    if (!result.passed) {
      passed = false;
      finalOutcome = rule.onFail || 'rejected';
      if (rule.stopOnFail !== false) break; // default: stop on first failure
    }
  }

  return { passed, finalOutcome: passed ? 'approved' : finalOutcome, trace };
}

function evaluateSingleRule(rule, data) {
  const { ruleId, description, condition } = rule;
  try {
    const passed = evaluateCondition(condition, data);
    return {
      ruleId,
      description,
      passed,
      condition,
      value: resolveField(condition.field, data),
      evaluatedAt: new Date().toISOString()
    };
  } catch (err) {
    return {
      ruleId,
      description,
      passed: false,
      error: err.message,
      evaluatedAt: new Date().toISOString()
    };
  }
}

function evaluateCondition(condition, data) {
  const { field, operator, value, conditions, logic } = condition;

  // Logical grouping: AND / OR
  if (logic && conditions) {
    if (logic === 'AND') return conditions.every(c => evaluateCondition(c, data));
    if (logic === 'OR') return conditions.some(c => evaluateCondition(c, data));
  }

  const actual = resolveField(field, data);

  switch (operator) {
    case 'eq':    return actual === value;
    case 'neq':   return actual !== value;
    case 'gt':    return Number(actual) > Number(value);
    case 'gte':   return Number(actual) >= Number(value);
    case 'lt':    return Number(actual) < Number(value);
    case 'lte':   return Number(actual) <= Number(value);
    case 'in':    return Array.isArray(value) && value.includes(actual);
    case 'nin':   return Array.isArray(value) && !value.includes(actual);
    case 'exists': return actual !== undefined && actual !== null;
    case 'regex': return new RegExp(value).test(String(actual));
    default:      throw new Error(`Unknown operator: ${operator}`);
  }
}

function resolveField(fieldPath, data) {
  if (!fieldPath) return undefined;
  return fieldPath.split('.').reduce((obj, key) => (obj != null ? obj[key] : undefined), data);
}

module.exports = { evaluateRules, evaluateSingleRule, evaluateCondition };
