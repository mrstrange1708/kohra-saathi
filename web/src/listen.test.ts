import { test, expect } from 'vitest';
import { heardStop, pcm16 } from './listen';

test('stop phrases in Devanagari, Gurmukhi and romanised speech', () => {
  for (const s of ['हाँ, रुक गया', 'गाड़ी रोक दी है', 'ਰੁਕ ਗਿਆ', 'haan ruk gaya', 'Ruk gaye bhai', 'खड़ी कर दी']) expect(heardStop(s), s).toBe(true);
});
test('not a stop: still driving or a question', () => {
  for (const s of ['नहीं रुका', 'अभी चल रहा हूँ', 'रुकना है क्या', '', 'okay']) expect(heardStop(s), s).toBe(false);
});
test('float audio becomes clamped 16-bit little-endian PCM', () => {
  const b = new DataView(pcm16(new Float32Array([0, 1, -1, 2])).buffer);
  expect([0, 2, 4, 6].map(i => b.getInt16(i, true))).toEqual([0, 32767, -32768, 32767]);
});
