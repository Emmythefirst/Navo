export interface Lights {
  count: number;
  x: Float32Array;
  y: Float32Array;
  c: Uint8Array;
  ghost: Uint8Array;
}

/** Reads what packOverview on the server wrote. */
export function unpackOverview(buffer: ArrayBuffer): Lights {
  const view = new DataView(buffer);
  const count = view.getUint32(0, true);
  const out: Lights = {
    count,
    x: new Float32Array(count),
    y: new Float32Array(count),
    c: new Uint8Array(count),
    ghost: new Uint8Array(count),
  };
  let at = 4 + count * 2;
  let y = 0;
  for (let i = 0; i < count; i += 1) {
    const word = view.getUint16(4 + i * 2, true);
    let step: number;
    do {
      step = view.getUint8(at);
      at += 1;
      y += step;
    } while (step === 255);
    out.x[i] = word & 0xfff;
    out.y[i] = y;
    out.c[i] = (word >> 12) & 7;
    out.ghost[i] = word >> 15;
  }
  return out;
}
