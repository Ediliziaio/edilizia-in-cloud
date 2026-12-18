// Larghezza e altezza di un'immagine lette dai primi byte del file (PNG, JPEG,
// WebP), senza decodificarla. Servono a dire all'utente quando la foto è troppo
// piccola per leggerci le quote a penna: uno schizzo girato su WhatsApp arriva
// a 576 × 1024 px e i «72,5» diventano «12,5».

export interface DimensioniImmagine { larghezza: number; altezza: number }

/** Sotto questo lato lungo (px) le quote scritte a mano si leggono male. */
export const LATO_LUNGO_MINIMO_PX = 1200;

function daPng(b: Uint8Array): DimensioniImmagine | null {
  if (b.length < 24 || b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4e || b[3] !== 0x47) return null;
  const u32 = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  return { larghezza: u32(16), altezza: u32(20) };
}

function daJpeg(b: Uint8Array): DimensioniImmagine | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; }
    const lunghezza = (b[i + 2] << 8) | b[i + 3];
    // SOF0…SOF15, esclusi DHT (C4), JPG (C8) e DAC (CC)
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { altezza: (b[i + 5] << 8) | b[i + 6], larghezza: (b[i + 7] << 8) | b[i + 8] };
    }
    if (lunghezza < 2) return null;
    i += 2 + lunghezza;
  }
  return null;
}

function daWebp(b: Uint8Array): DimensioniImmagine | null {
  if (b.length < 30 || String.fromCharCode(...b.subarray(0, 4)) !== "RIFF" || String.fromCharCode(...b.subarray(8, 12)) !== "WEBP") return null;
  const tipo = String.fromCharCode(...b.subarray(12, 16));
  if (tipo === "VP8X") return { larghezza: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), altezza: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
  if (tipo === "VP8 ") return { larghezza: (b[26] | (b[27] << 8)) & 0x3fff, altezza: (b[28] | (b[29] << 8)) & 0x3fff };
  if (tipo === "VP8L") {
    const n = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0;
    return { larghezza: (n & 0x3fff) + 1, altezza: ((n >>> 14) & 0x3fff) + 1 };
  }
  return null;
}

export function dimensioniImmagine(bytes: Uint8Array): DimensioniImmagine | null {
  const d = daPng(bytes) ?? daJpeg(bytes) ?? daWebp(bytes);
  return d && d.larghezza > 0 && d.altezza > 0 ? d : null;
}

/** Dal data URL di un'immagine: bastano i primi 400 kB (l'intestazione EXIF può essere lunga). */
export function dimensioniDaDataUrl(dataUrl: string | undefined | null): DimensioniImmagine | null {
  if (!dataUrl) return null;
  const m = /^data:image\/[a-z0-9.+-]+;base64,/i.exec(dataUrl.slice(0, 80));
  if (!m) return null;
  try {
    const testa = dataUrl.slice(m[0].length, m[0].length + 533_336).replace(/[^A-Za-z0-9+/]/g, "");
    const binario = atob(testa.slice(0, testa.length - (testa.length % 4)));
    const bytes = new Uint8Array(binario.length);
    for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
    return dimensioniImmagine(bytes);
  } catch {
    return null;
  }
}

/** La frase per l'utente quando la foto è troppo piccola; null se va bene o non si sa. */
export function avvisoFotoPiccola(d: DimensioniImmagine | null, cosa = "foto"): string | null {
  if (!d || Math.max(d.larghezza, d.altezza) >= LATO_LUNGO_MINIMO_PX) return null;
  return `Foto troppo piccola (${d.larghezza} × ${d.altezza} px): le quote scritte a mano si leggono male e qualche numero può essere sbagliato. Ricarica l'originale della ${cosa} (quello scattato dal telefono, non la copia ricevuta su WhatsApp) e controlla le misure.`;
}
