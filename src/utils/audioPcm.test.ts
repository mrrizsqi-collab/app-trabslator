import test from "node:test";
import assert from "node:assert/strict";
import {
  float32ToInt16Pcm,
  int16ToBase64,
  float32ToBase64Pcm16,
  base64ToFloat32Pcm,
  calculateRmsLevel,
} from "./audioPcm";

test("float32ToInt16Pcm clamps out-of-range values and converts ends accurately", () => {
  const input = new Float32Array([-1.5, -1, 0, 1, 1.8]);
  const pcm = float32ToInt16Pcm(input);
  assert.deepEqual(Array.from(pcm), [-32768, -32768, 0, 32767, 32767]);
});

test("base64 round-trip preserves 16-bit PCM signal within quantization tolerance", () => {
  const input = new Float32Array([-0.75, -0.25, 0, 0.25, 0.5, 0.9]);
  const encoded = float32ToBase64Pcm16(input);
  assert.equal(typeof encoded, "string");
  assert.ok(encoded.length > 0);

  const decoded = base64ToFloat32Pcm(encoded);
  assert.equal(decoded.length, input.length);
  for (let i = 0; i < input.length; i++) {
    assert.ok(Math.abs(decoded[i] - input[i]) < 0.0005);
  }
});

test("int16ToBase64 encodes little-endian bytes properly", () => {
  const pcm = new Int16Array([258]); // 0x0102 -> [0x02, 0x01] in little-endian
  const b64 = int16ToBase64(pcm);
  const decoded = base64ToFloat32Pcm(b64);
  assert.ok(Math.abs(decoded[0] - 258 / 32767) < 0.00001);
});

test("calculateRmsLevel returns 0 for silence and <= 1 for loud signals", () => {
  assert.equal(calculateRmsLevel(new Float32Array(0)), 0);
  assert.equal(calculateRmsLevel(new Float32Array([0, 0, 0])), 0);
  const loud = new Float32Array([0.8, -0.8, 0.8, -0.8]);
  assert.equal(calculateRmsLevel(loud), 1);
  const moderate = new Float32Array([0.1, -0.1, 0.1, -0.1]);
  const level = calculateRmsLevel(moderate);
  assert.ok(level > 0.2 && level < 0.3);
});
