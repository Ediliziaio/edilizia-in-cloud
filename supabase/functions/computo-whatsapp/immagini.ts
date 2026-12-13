/**
 * Formato e dimensioni di un'immagine PNG o JPEG lette dall'intestazione del file
 * (07/12/2026): nella stampa lato server del computo non c'è canvas, e jsPDF vuole
 * solo i dati e le dimensioni. Funzione pura; null per tutto il resto (SVG, WebP…).
 */
export function dimensioniImmagine(b: Uint8Array): { formato: "PNG" | "JPEG"; larghezza: number; altezza: number } | null {
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const larghezza = v.getUint32(16), altezza = v.getUint32(20);
    return larghezza > 0 && altezza > 0 ? { formato: "PNG", larghezza, altezza } : null;
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const marker = b[i + 1];
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 || marker === 0xff) { i += marker === 0xff ? 1 : 2; continue; }
      const lunghezza = (b[i + 2] << 8) | b[i + 3];
      // SOF0..SOF15 tranne DHT (C4), JPG (C8) e DAC (CC).
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const altezza = (b[i + 5] << 8) | b[i + 6], larghezza = (b[i + 7] << 8) | b[i + 8];
        return larghezza > 0 && altezza > 0 ? { formato: "JPEG", larghezza, altezza } : null;
      }
      i += 2 + lunghezza;
    }
  }
  return null;
}
