// node --test hub/recordings.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { isSilentWav } from './recordings.mjs';

function wav(peak, { seconds = 5, bits = 16 } = {}) {
  const n = 8000 * seconds;
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(bits, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 5) * peak), 44 + i * 2);
  return new Uint8Array(b);
}

test('line noise is silent', () => assert.equal(isSilentWav(wav(32)), true)); // about -60 dB
test('quiet speech is not silent', () => assert.equal(isSilentWav(wav(330)), false)); // about -40 dB
test('anything unreadable is not silent', () => {
  assert.equal(isSilentWav(new Uint8Array(100)), false);
  assert.equal(isSilentWav(wav(0, { bits: 8 })), false);
  assert.equal(isSilentWav(wav(0, { seconds: 0 })), false);
});
