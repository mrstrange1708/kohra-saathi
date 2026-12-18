import { test, expect } from 'vitest';
import { classify, severity } from '../src/fog.js';

test.each([[1000, 'CLEAR'], [999, 'SHALLOW'], [500, 'SHALLOW'], [499, 'MODERATE'], [200, 'MODERATE'],
  [199, 'DENSE'], [50, 'DENSE'], [49, 'VERY_DENSE'], [0, 'VERY_DENSE']] as const)('%i m -> %s', (v, c) =>
  expect(classify(v)).toBe(c));
test('undefined -> UNKNOWN', () => expect(classify(undefined)).toBe('UNKNOWN'));
test('UNKNOWN severity is caution (2)', () => expect(severity('UNKNOWN')).toBe(2));
test('severity order', () => expect(['CLEAR', 'SHALLOW', 'MODERATE', 'DENSE', 'VERY_DENSE'].map(c => severity(c as never))).toEqual([0, 1, 2, 3, 4]));
