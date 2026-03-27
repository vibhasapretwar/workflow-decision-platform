'use strict';

const Ajv = require('ajv');
const addFormats = require('ajv-formats');

const ajv = new Ajv({ allErrors: true });
addFormats(ajv);

const submitRequestSchema = {
  type: 'object',
  required: ['workflowId', 'requestId', 'payload'],
  properties: {
    workflowId: { type: 'string', minLength: 1 },
    requestId: { type: 'string', minLength: 1 },
    payload: { type: 'object' }
  },
  additionalProperties: false
};

const validateSubmitRequest = ajv.compile(submitRequestSchema);

function validate(schema, data) {
  const validate = schema === 'submitRequest' ? validateSubmitRequest : null;
  if (!validate) throw new Error(`Unknown schema: ${schema}`);

  const valid = validate(data);
  if (!valid) {
    const errors = validate.errors.map(e => `${e.instancePath} ${e.message}`.trim());
    return { valid: false, errors };
  }
  return { valid: true, errors: [] };
}

module.exports = { validate };
