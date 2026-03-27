'use strict';

const { evaluateRules, evaluateCondition } = require('../src/engine/rulesEngine');

describe('Rules engine - evaluateCondition', () => {
  const data = {
    applicant: { age: 25, income: 50000 },
    status: 'active',
    tags: ['a', 'b']
  };

  test('eq operator', () => {
    expect(evaluateCondition({ field: 'status', operator: 'eq', value: 'active' }, data)).toBe(true);
    expect(evaluateCondition({ field: 'status', operator: 'eq', value: 'inactive' }, data)).toBe(false);
  });

  test('gt / gte / lt / lte operators', () => {
    expect(evaluateCondition({ field: 'applicant.age', operator: 'gt', value: 18 }, data)).toBe(true);
    expect(evaluateCondition({ field: 'applicant.age', operator: 'gte', value: 25 }, data)).toBe(true);
    expect(evaluateCondition({ field: 'applicant.age', operator: 'lt', value: 18 }, data)).toBe(false);
    expect(evaluateCondition({ field: 'applicant.age', operator: 'lte', value: 25 }, data)).toBe(true);
  });

  test('in / nin operators', () => {
    expect(evaluateCondition({ field: 'status', operator: 'in', value: ['active', 'pending'] }, data)).toBe(true);
    expect(evaluateCondition({ field: 'status', operator: 'nin', value: ['inactive'] }, data)).toBe(true);
  });

  test('exists operator', () => {
    expect(evaluateCondition({ field: 'applicant.age', operator: 'exists' }, data)).toBe(true);
    expect(evaluateCondition({ field: 'applicant.missing', operator: 'exists' }, data)).toBe(false);
  });

  test('nested field resolution', () => {
    expect(evaluateCondition({ field: 'applicant.income', operator: 'gte', value: 40000 }, data)).toBe(true);
  });

  test('AND logic group', () => {
    const cond = {
      logic: 'AND',
      conditions: [
        { field: 'applicant.age', operator: 'gte', value: 18 },
        { field: 'applicant.income', operator: 'gte', value: 30000 }
      ]
    };
    expect(evaluateCondition(cond, data)).toBe(true);
  });

  test('OR logic group', () => {
    const cond = {
      logic: 'OR',
      conditions: [
        { field: 'applicant.age', operator: 'lt', value: 18 },
        { field: 'applicant.income', operator: 'gte', value: 30000 }
      ]
    };
    expect(evaluateCondition(cond, data)).toBe(true);
  });

  test('unknown operator throws', () => {
    expect(() => evaluateCondition({ field: 'status', operator: 'bogus', value: 'x' }, data)).toThrow();
  });
});

describe('Rules engine - evaluateRules', () => {
  test('all rules pass returns approved', () => {
    const rules = [
      { ruleId: 'r1', description: 'age', condition: { field: 'age', operator: 'gte', value: 18 }, onFail: 'rejected' }
    ];
    const { passed, finalOutcome } = evaluateRules(rules, { age: 25 });
    expect(passed).toBe(true);
    expect(finalOutcome).toBe('approved');
  });

  test('failing rule returns correct outcome', () => {
    const rules = [
      { ruleId: 'r1', description: 'age', condition: { field: 'age', operator: 'gte', value: 18 }, onFail: 'rejected' }
    ];
    const { passed, finalOutcome } = evaluateRules(rules, { age: 15 });
    expect(passed).toBe(false);
    expect(finalOutcome).toBe('rejected');
  });

  test('stopOnFail stops evaluation at first failure', () => {
    const rules = [
      { ruleId: 'r1', description: 'r1', condition: { field: 'a', operator: 'eq', value: 1 }, onFail: 'rejected', stopOnFail: true },
      { ruleId: 'r2', description: 'r2', condition: { field: 'b', operator: 'eq', value: 2 }, onFail: 'rejected' }
    ];
    const { trace } = evaluateRules(rules, { a: 0, b: 2 });
    expect(trace.length).toBe(1); // stopped after r1
  });

  test('trace contains all evaluated rules', () => {
    const rules = [
      { ruleId: 'r1', description: 'r1', condition: { field: 'a', operator: 'eq', value: 1 }, onFail: 'rejected', stopOnFail: false },
      { ruleId: 'r2', description: 'r2', condition: { field: 'b', operator: 'eq', value: 2 }, onFail: 'rejected', stopOnFail: false }
    ];
    const { trace } = evaluateRules(rules, { a: 1, b: 2 });
    expect(trace.length).toBe(2);
  });
});
