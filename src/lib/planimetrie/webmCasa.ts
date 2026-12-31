// WebM senza audio. I frame VP8 indipendenti provengono dal codificatore WebP del browser.
// La sequenza temporale dipende dall'indice del frame, mai dalla velocità della GPU.
export const fpsCasa = 12;
function bytes(n: number, lunghezza: number) {
  return Uint8Array.from(
    { length: lunghezza },
    (_, i) => Math.floor(n / 256 ** (lunghezza - 1 - i)) & 255,
  );
}
function elemento(id: number, ...contenuto: BlobPart[]) {
  const dati = new Blob(contenuto);
  if (dati.size >= 0xfffffff)
    throw Error("Video troppo grande. Riduci il numero di scene.");
  return new Blob([
    bytes(id, Math.ceil(id.toString(16).length / 2)),
    bytes(0x10000000 + dati.size, 4),
    dati,
  ]);
}
export function estraiVp8(buffer: ArrayBuffer) {
  const v = new DataView(buffer);
  if (
    buffer.byteLength >= 20 &&
    v.getUint32(0) === 0x52494646 &&
    v.getUint32(8) === 0x57454250
  ) {
    for (let i = 12; i + 8 <= buffer.byteLength;) {
      const size = v.getUint32(i + 4, true);
      if (i + 8 + size > buffer.byteLength) break;
      if (
        v.getUint32(i) === 0x56503820 &&
        size >= 10 &&
        (v.getUint8(i + 8) & 1) === 0
      )
        return buffer.slice(i + 8, i + 8 + size);
      i += 8 + size + (size % 2);
    }
  }
  throw Error(
    "Questo browser non supporta la codifica WebP richiesta. Scarica le scene.",
  );
}

export function creaWebm(frame: ArrayBuffer[], w: number, h: number, fps = fpsCasa, chiavi?: ReadonlySet<number>) {
  if (!Number.isInteger(fps) || fps<1 || fps>60) throw Error("Frequenza video non valida.");
  if (!frame.length) throw Error("Video vuoto.");
  const n = (id: number, valore: number) => elemento(id, bytes(valore, 4));
  const intestazione = elemento(
    0x1a45dfa3,
    n(0x4286, 1),
    n(0x42f7, 1),
    n(0x42f2, 4),
    n(0x42f3, 8),
    elemento(0x4282, "webm"),
    n(0x4287, 2),
    n(0x4285, 2),
  );
  const durata = new ArrayBuffer(8);
  new DataView(durata).setFloat64(0, (frame.length * 1000) / fps);
  const info = elemento(
    0x1549a966,
    n(0x2ad7b1, 1000000),
    elemento(0x4d80, "EIC"),
    elemento(0x5741, "EIC"),
    elemento(0x4489, durata),
  );
  const traccia = elemento(
    0x1654ae6b,
    elemento(
      0xae,
      n(0xd7, 1),
      n(0x73c5, 1),
      n(0x83, 1),
      elemento(0x86, "V_VP8"),
      n(0x23e383, Math.round(1e9 / fps)),
      elemento(0xe0, n(0xb0, w), n(0xba, h)),
    ),
  );
  const gruppi: Blob[] = [];
  for (let i = 0; i < frame.length; i += fps) {
    const blocchi = frame
      .slice(i, i + fps)
      .map((f, j) =>
        elemento(
          0xa3,
          new Uint8Array([0x81]),
          bytes(Math.round((j * 1000) / fps), 2),
          new Uint8Array([!chiavi || chiavi.has(i + j) ? 0x80 : 0]),
          f,
        ),
      );
    gruppi.push(
      elemento(0x1f43b675, n(0xe7, (i * 1000) / fps), ...blocchi),
    );
  }
  return new Blob(
    [intestazione, elemento(0x18538067, info, traccia, ...gruppi)],
    { type: "video/webm" },
  );
}
