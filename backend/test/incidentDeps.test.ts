import { test, expect } from 'vitest';
import { notifyResult } from '../src/lib/incidentDeps.js';

const payload = (o: unknown) => Buffer.from(JSON.stringify(o));
test('a Notify Lambda error is thrown so Step Functions retries/catches it, not recorded as "driver told"', () => {
  expect(() => notifyResult({ FunctionError: 'Unhandled', Payload: payload({ errorMessage: 'ThrottlingException: Rate exceeded' }) }))
    .toThrow(/ThrottlingException/);
});
test('a successful Notify result is parsed', () => {
  expect(notifyResult({ Payload: payload({ alertId: 'a1' }) })).toEqual({ alertId: 'a1' });
  expect(notifyResult({})).toEqual({});
});
