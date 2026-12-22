// Uno zip costruito in memoria senza ricopiare i file (22/12/2026).
//
// Le foto e i PDF entrano così come sono: sono già compressi, e ricomprimerli costerebbe
// solo CPU, che è il limite vero di una edge function. I CSV invece si comprimono.
// Lo zip è un elenco di pezzi: `inPezzi` li consegna a blocchi della misura che serve al
// caricamento, senza mai avere due copie dell'archivio in memoria.
//
// Si può costruire a più riprese: `ritira` consegna i pezzi già scritti, `indiceFinora` e
// `byte` bastano a riprenderlo in un'altra chiamata.

export function unisci(pezzi: Uint8Array[]): Uint8Array {
  const tutto = new Uint8Array(pezzi.reduce((s, p) => s + p.length, 0));
  let da = 0;
  for (const p of pezzi) { tutto.set(p, da); da += p.length; }
  return tutto;
}

const TABELLA = (() => {
  const t = new Uint32Array(256 * 8);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  for (let i = 0; i < 256; i++) for (let s = 1; s < 8; s++) t[s * 256 + i] = (t[(s - 1) * 256 + i] >>> 8) ^ t[t[(s - 1) * 256 + i] & 255];
  return t;
})();

/** CRC-32 a otto byte per volta; `da` riprende un calcolo già cominciato. */
export function crc32(b: Uint8Array, da = 0): number {
  let c = ~da, i = 0;
  const fine = b.length - 7;
  for (; i < fine; i += 8) {
    c ^= b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24);
    c = TABELLA[1792 + (c & 255)] ^ TABELLA[1536 + ((c >>> 8) & 255)] ^ TABELLA[1280 + ((c >>> 16) & 255)] ^ TABELLA[1024 + (c >>> 24)]
      ^ TABELLA[768 + b[i + 4]] ^ TABELLA[512 + b[i + 5]] ^ TABELLA[256 + b[i + 6]] ^ TABELLA[b[i + 7]];
  }
  for (; i < b.length; i++) c = TABELLA[(c ^ b[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

/** Un nome che ogni computer accetta: niente risalite di cartella né caratteri vietati da Windows. */
export function nomePulito(percorso: string): string {
  return percorso.split("/")
    // eslint-disable-next-line no-control-regex
    .map((p) => p.normalize("NFC").replace(/[\u0000-\u001f\u007f<>:"\\|?*]/g, "_").replace(/[. ]+$/g, "").trim().slice(0, 120))
    .filter((p) => p && p !== "." && p !== "..").join("/") || "file";
}

const accorcia = (nome: string, coda: string) => {
  const barra = nome.lastIndexOf("/"), punto = nome.lastIndexOf(".");
  return punto > barra + 1 ? `${nome.slice(0, punto)}${coda}${nome.slice(punto)}` : `${nome}${coda}`;
};

export interface Compresso { pezzi: Uint8Array[]; crc: number; originale: number }

export class ZipSemplice {
  private pezzi: Uint8Array[] = [];
  private indice: Uint8Array[] = [];
  private nomi = new Set<string>();
  byte = 0;

  constructor(private quando = new Date(), ripresa?: { byte: number; indice: Uint8Array }) {
    if (!ripresa) return;
    this.byte = ripresa.byte;
    const v = new DataView(ripresa.indice.buffer, ripresa.indice.byteOffset, ripresa.indice.byteLength);
    for (let da = 0; da < ripresa.indice.length;) {
      const fine = da + 46 + v.getUint16(da + 28, true);
      this.indice.push(ripresa.indice.subarray(da, fine));
      this.nomi.add(new TextDecoder().decode(ripresa.indice.subarray(da + 46, fine)).toLowerCase());
      da = fine;
    }
  }
  get voci(): number { return this.indice.length; }
  ritira(): Uint8Array[] { const p = this.pezzi; this.pezzi = []; return p; }
  indiceFinora(): Uint8Array { return unisci(this.indice); }

  private metti(b: Uint8Array) { this.pezzi.push(b); this.byte += b.length; }

  /** Restituisce il nome dato davvero: due file con lo stesso nome non si coprono. */
  aggiungi(percorso: string, contenuto: Uint8Array | Compresso): string {
    const base = nomePulito(percorso);
    let nome = base;
    for (let n = 2; this.nomi.has(nome.toLowerCase()); n++) nome = accorcia(base, ` (${n})`);
    this.nomi.add(nome.toLowerCase());

    const compresso = "pezzi" in contenuto;
    const dati = compresso ? contenuto.pezzi : [contenuto];
    const lungo = dati.reduce((s, p) => s + p.length, 0);
    const crc = compresso ? contenuto.crc : crc32(contenuto);
    const originale = compresso ? contenuto.originale : lungo;
    const nomeByte = new TextEncoder().encode(nome);
    const q = this.quando;
    const ora = (q.getHours() << 11) | (q.getMinutes() << 5) | (q.getSeconds() >> 1);
    const giorno = ((q.getFullYear() - 1980) << 9) | ((q.getMonth() + 1) << 5) | q.getDate();

    const scrivi = (v: DataView, da: number) => {
      v.setUint16(da, 20, true); v.setUint16(da + 2, 0x0800, true); v.setUint16(da + 4, compresso ? 8 : 0, true);
      v.setUint16(da + 6, ora, true); v.setUint16(da + 8, giorno, true); v.setUint32(da + 10, crc, true);
      v.setUint32(da + 14, lungo, true); v.setUint32(da + 18, originale, true); v.setUint16(da + 22, nomeByte.length, true);
    };
    const testa = new Uint8Array(30 + nomeByte.length), vt = new DataView(testa.buffer);
    vt.setUint32(0, 0x04034b50, true); scrivi(vt, 4); testa.set(nomeByte, 30);
    const voce = new Uint8Array(46 + nomeByte.length), vv = new DataView(voce.buffer);
    vv.setUint32(0, 0x02014b50, true); vv.setUint16(4, 20, true); scrivi(vv, 6);
    vv.setUint32(42, this.byte, true); voce.set(nomeByte, 46);
    this.indice.push(voce);
    this.metti(testa);
    for (const p of dati) this.metti(p);
    return nome;
  }

  chiudi(): Uint8Array[] {
    const da = this.byte, voci = this.indice.length;
    for (const v of this.indice) this.metti(v);
    const fine = new Uint8Array(22), v = new DataView(fine.buffer);
    v.setUint32(0, 0x06054b50, true); v.setUint16(8, voci, true); v.setUint16(10, voci, true);
    v.setUint32(12, this.byte - da, true); v.setUint32(16, da, true);
    this.metti(fine);
    return this.pezzi;
  }
}

/** Un testo che arriva a blocchi, compresso man mano. */
export class TestoCompresso {
  private flusso = new CompressionStream("deflate-raw");
  private penna = this.flusso.writable.getWriter();
  private uscita: Promise<Uint8Array[]>;
  private crc = 0;
  private originale = 0;

  constructor() {
    this.uscita = (async () => {
      const pezzi: Uint8Array[] = [];
      const lettore = this.flusso.readable.getReader();
      for (;;) { const { done, value } = await lettore.read(); if (done) return pezzi; pezzi.push(value as Uint8Array); }
    })();
  }
  async scrivi(testo: string): Promise<void> {
    const b = new TextEncoder().encode(testo);
    this.crc = crc32(b, this.crc);
    this.originale += b.length;
    await this.penna.write(b);
  }
  async chiudi(): Promise<Compresso> {
    await this.penna.close();
    return { pezzi: await this.uscita, crc: this.crc, originale: this.originale };
  }
}

/** I pezzi di uno zip rimessi in blocchi tutti della stessa misura (l'ultimo può essere più corto). */
export function* inPezzi(pezzi: Uint8Array[], misura: number): Generator<Uint8Array> {
  let blocco = new Uint8Array(misura), pieno = 0;
  for (const p of pezzi) {
    for (let da = 0; da < p.length;) {
      const n = Math.min(misura - pieno, p.length - da);
      blocco.set(p.subarray(da, da + n), pieno);
      pieno += n; da += n;
      if (pieno === misura) { yield blocco; blocco = new Uint8Array(misura); pieno = 0; }
    }
  }
  if (pieno > 0) yield blocco.subarray(0, pieno);
}
