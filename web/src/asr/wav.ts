/** Minimal PCM WAV reader (16 bit or float32, any channel count, mixed to mono). */
export interface Wave {
  sampleRate: number;
  samples: Float32Array;
}

export function readWav(buf: ArrayBuffer): Wave {
  const v = new DataView(buf);
  const tag = (o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("Not a WAV file");
  let off = 12;
  let fmt = 0;
  let channels = 1;
  let sampleRate = 16000;
  let bits = 16;
  while (off + 8 <= v.byteLength) {
    const id = tag(off);
    const size = v.getUint32(off + 4, true);
    const body = off + 8;
    if (id === "fmt ") {
      fmt = v.getUint16(body, true);
      channels = v.getUint16(body + 2, true);
      sampleRate = v.getUint32(body + 4, true);
      bits = v.getUint16(body + 14, true);
      if (fmt === 0xfffe) fmt = v.getUint16(body + 24, true);
    } else if (id === "data") {
      const frames = Math.floor(size / (channels * (bits / 8)));
      const out = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        let acc = 0;
        for (let c = 0; c < channels; c++) {
          const p = body + (i * channels + c) * (bits / 8);
          if (fmt === 3 && bits === 32) acc += v.getFloat32(p, true);
          else if (fmt === 1 && bits === 16) acc += v.getInt16(p, true) / 32768;
          else throw new Error(`Unsupported WAV format ${fmt}/${bits}`);
        }
        out[i] = acc / channels;
      }
      return { sampleRate, samples: out };
    }
    off = body + size + (size % 2);
  }
  throw new Error("WAV has no data chunk");
}
