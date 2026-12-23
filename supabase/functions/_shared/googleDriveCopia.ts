/**
 * La copia di EiC Drive su Google Drive: cartelle e file di un'azienda, un giro alla volta.
 *
 * In un verso solo: niente di ciò che succede su Google torna nel gestionale, e niente viene mai cancellato su Google.
 * L'id di ogni cartella e di ogni file si prenota (generateIds) e si salva PRIMA di crearlo: se il giro si interrompe a
 * metà, quello dopo riprova con lo stesso id e Google risponde «c'è già» invece di fare un doppione.
 *
 * Qui non c'è niente di Deno: rete e archivio arrivano da fuori, così la prova gira contro un Google finto.
 */
export interface Documento {
  chiave: string; cliente_chiave: string; cliente: string; order_id: string; commessa: string; cartella: string; nome: string;
  bucket: string; path: string; byte: number; mime: string; impronta: string; drive_id: string | null; gia_su_google: boolean; tentativi: number;
}
export interface Elemento { chiave: string; drive_id: string; impronta: string | null }
export interface Archivio {
  daCopiare(max: number): Promise<Documento[]>;
  elementi(chiavi: string[]): Promise<Elemento[]>;
  salva(e: { chiave: string; drive_id: string; impronta: string | null; errore: string | null; tentativi: number; riprova_dal: string | null; copiato_il?: string }): Promise<void>;
  dimentica(chiavi: string[]): Promise<void>;
  /** I byte da `da` ad `a` compresi. */
  leggi(bucket: string, path: string, da: number, a: number): Promise<Uint8Array>;
}
export type Rete = (url: string, init?: RequestInit) => Promise<Response>;
export interface Esito { copiati: number; falliti: number; finito: boolean }

/** Il giro si ferma per tutta l'azienda: `stato` dice cosa scrivere sul collegamento. */
export class Fermo extends Error {
  constructor(message: string, readonly tipo: "da_ricollegare" | "aspetta", readonly minuti = 0) { super(message); }
}
class Mancante extends Error {}

export const NOMI_CARTELLE: Record<string, string> = {
  documenti_generali: "Documenti generali", preventivi_accettati: "Preventivi accettati", contratti_verbali: "Contratti e verbali",
  ddt: "DDT", fatture_fornitori: "Fatture fornitori", subappalti: "Contratti subappaltatori", sicurezza: "Sicurezza", sal: "SAL", foto_cantiere: "Foto cantiere",
};
const API = "https://www.googleapis.com/drive/v3";
const CARICA = "https://www.googleapis.com/upload/drive/v3";
const CARTELLA = "application/vnd.google-apps.folder";
/** Google vuole pezzi multipli di 256 KB. Otto mega alla volta: un video lungo non riempie la memoria. */
const PEZZO = 8 * 1024 * 1024;

export function nomePulito(nome: string, max = 120): string {
  // deno-lint-ignore no-control-regex
  const s = nome.replace(/[\u0000-\u001f\\/]+/g, " ").replace(/\s+/g, " ").trim() || "Documento";
  if (s.length <= max) return s;
  const est = /\.[A-Za-z0-9]{2,5}$/.exec(s)?.[0] ?? "";
  return s.slice(0, max - est.length).trimEnd() + est;
}

/** Cosa dice Google quando rifiuta, tradotto in «cosa si fa adesso». */
async function controlla(r: Response): Promise<Response> {
  if (r.ok || r.status === 409) return r;
  const testo = await r.text().catch(() => "");
  if (r.status === 401) throw new Fermo("Google ha chiuso il collegamento: va ricollegato.", "da_ricollegare");
  if (r.status === 404) throw new Mancante("Non c'è più su Google Drive");
  if (/storageQuotaExceeded|teamDriveFileLimitExceeded/.test(testo)) throw new Fermo("Lo spazio di Google Drive è finito.", "aspetta", 360);
  if (/accessNotConfigured|SERVICE_DISABLED/.test(testo)) throw new Fermo("Google Drive non è ancora attivo per il gestionale: avvisa l'assistenza.", "aspetta", 60);
  if (/insufficientPermissions|insufficientScopes|ACCESS_TOKEN_SCOPE_INSUFFICIENT/.test(testo)) throw new Fermo("Manca il permesso di creare file su Google Drive: ricollega e lascia la spunta.", "da_ricollegare");
  if (r.status === 429 || /rateLimitExceeded|RateLimitExceeded/.test(testo)) throw new Fermo("Google ha chiesto di rallentare: la copia riprende da sola.", "aspetta", 15);
  if (r.status >= 500) throw new Fermo("Google Drive non risponde: la copia riprende da sola.", "aspetta", 10);
  throw new Error(`Google ha rifiutato il file (${r.status})`);
}

export function copiatore(token: string, rete: Rete, archivio: Archivio) {
  const chiama = async (url: string, init: RequestInit = {}) => controlla(await rete(url, {
    ...init, headers: { Authorization: `Bearer ${token}`, ...(typeof init.body === "string" ? { "Content-Type": "application/json; charset=UTF-8" } : {}), ...init.headers },
  }));
  const scorta: string[] = [];
  const nuovoId = async () => {
    if (!scorta.length) scorta.push(...((await (await chiama(`${API}/files/generateIds?count=20&space=drive`)).json()) as { ids: string[] }).ids);
    return scorta.pop()!;
  };
  const cartelle = new Map<string, string>();

  async function cartella(chiave: string, nome: string, madre: string | null): Promise<string> {
    const pronta = cartelle.get(chiave);
    if (pronta) return pronta;
    let nota: Elemento | undefined = (await archivio.elementi([chiave]))[0];
    // Una cartella nel cestino accetta ancora file, ma nessuno li vedrebbe: se ne fa una nuova. Della principale si occupa `radice`.
    if (madre && nota?.impronta && await sparita(nota.drive_id)) { await archivio.dimentica([chiave]); nota = undefined; }
    let id = nota?.drive_id;
    if (!nota?.impronta) {
      if (!id) {
        id = await nuovoId();
        await archivio.salva({ chiave, drive_id: id, impronta: null, errore: null, tentativi: 0, riprova_dal: null });
      }
      await chiama(`${API}/files?fields=id`, { method: "POST", body: JSON.stringify({ id, name: nomePulito(nome), mimeType: CARTELLA, ...(madre ? { parents: [madre] } : {}) }) });
      await archivio.salva({ chiave, drive_id: id, impronta: "cartella", errore: null, tentativi: 0, riprova_dal: null, copiato_il: new Date().toISOString() });
    }
    cartelle.set(chiave, id!);
    return id!;
  }
  const catena = (d: Documento) => [`cartella:cliente:${d.cliente_chiave}`, `cartella:commessa:${d.order_id}`, `cartella:tipo:${d.order_id}:${d.cartella}`];

  /** Chi butta la cartella principale vuole smettere, non vederla ricomparire ogni cinque minuti. */
  async function radice(): Promise<string> {
    const nota = (await archivio.elementi(["cartella:radice"]))[0];
    if (nota?.impronta && await sparita(nota.drive_id)) {
      throw new Fermo("La cartella «Edilizia in Cloud» è stata eliminata da Google Drive: ricollega per ricrearla.", "da_ricollegare");
    }
    return cartella("cartella:radice", "Edilizia in Cloud", null);
  }
  async function sparita(id: string): Promise<boolean> {
    try { return ((await (await chiama(`${API}/files/${id}?fields=trashed`)).json()) as { trashed?: boolean }).trashed === true; }
    catch (e) { if (e instanceof Mancante) return true; throw e; }
  }

  async function carica(id: string, esiste: boolean, meta: { name: string; parents: string[] }, mime: string, byte: number, leggi: (da: number, a: number) => Promise<Uint8Array>): Promise<void> {
    const apri = (nuovo: boolean) => chiama(nuovo ? `${CARICA}/files?uploadType=resumable&fields=id` : `${CARICA}/files/${id}?uploadType=resumable&fields=id`, {
      method: nuovo ? "POST" : "PATCH", headers: { "X-Upload-Content-Type": mime },
      body: JSON.stringify(nuovo ? { id, ...meta } : { name: meta.name }),
    });
    let r = await apri(!esiste);
    // Creato da un giro interrotto prima di segnarlo: si riscrive lo stesso file.
    if (r.status === 409) r = await apri(false);
    const dove = r.headers.get("location");
    if (!dove || new URL(dove).hostname !== "www.googleapis.com") throw new Error("Google non ha aperto il caricamento");
    if (byte === 0) {
      const f = await controlla(await rete(dove, { method: "PUT", headers: { "Content-Type": mime }, body: new Uint8Array(0) }));
      if (f.status === 409) await carica(id, true, meta, mime, byte, leggi);
      return;
    }
    for (let da = 0; da < byte; da += PEZZO) {
      const a = Math.min(da + PEZZO, byte) - 1;
      const pezzo = await leggi(da, a);
      if (pezzo.byteLength !== a - da + 1) throw new Error("Il file nel gestionale è cambiato durante la copia");
      const f = await rete(dove, { method: "PUT", headers: { "Content-Type": mime, "Content-Range": `bytes ${da}-${a}/${byte}` }, body: pezzo as unknown as BodyInit });
      if (f.status === 308 && a < byte - 1) { await f.body?.cancel(); continue; }
      const fine = await controlla(f);
      if (fine.status === 409 && !esiste) return carica(id, true, meta, mime, byte, leggi);
      if (!fine.ok) throw new Error("Caricamento non completato");
      await fine.body?.cancel();
    }
  }

  async function giro(max: number, scade: () => boolean): Promise<Esito> {
    const documenti = await archivio.daCopiare(max);
    const esito: Esito = { copiati: 0, falliti: 0, finito: documenti.length < max };
    const madreDiTutto = await radice();
    for (const d of documenti) {
      if (scade()) { esito.finito = false; break; }
      const [cCliente, cCommessa, cTipo] = catena(d);
      let id = d.drive_id;
      try {
        const cliente = await cartella(cCliente, d.cliente, madreDiTutto);
        const commessa = await cartella(cCommessa, d.commessa || "Commessa", cliente);
        const tipo = await cartella(cTipo, NOMI_CARTELLE[d.cartella] ?? d.cartella, commessa);
        if (!id) {
          id = await nuovoId();
          await archivio.salva({ chiave: d.chiave, drive_id: id, impronta: null, errore: null, tentativi: d.tentativi, riprova_dal: null });
        }
        await carica(id, d.gia_su_google, { name: nomePulito(d.nome), parents: [tipo] }, d.mime, d.byte, (da, a) => archivio.leggi(d.bucket, d.path, da, a));
        await archivio.salva({ chiave: d.chiave, drive_id: id, impronta: d.impronta, errore: null, tentativi: 0, riprova_dal: null, copiato_il: new Date().toISOString() });
        esito.copiati++;
      } catch (e) {
        if (e instanceof Fermo) throw e;
        esito.falliti++;
        if (e instanceof Mancante) {
          // Qualcuno ha tolto il file o una delle sue cartelle: si dimentica solo quello che manca davvero, e si rifà.
          const via: string[] = [];
          for (const x of await archivio.elementi([cCliente, cCommessa, cTipo])) if (await sparita(x.drive_id)) { via.push(x.chiave); cartelle.delete(x.chiave); }
          await archivio.dimentica([...via, d.chiave]);
          continue;
        }
        if (!id) continue;
        const tentativi = d.tentativi + 1;
        await archivio.salva({
          chiave: d.chiave, drive_id: id, impronta: null, tentativi, errore: (e instanceof Error ? e.message : String(e)).slice(0, 300),
          riprova_dal: new Date(Date.now() + Math.min(2 ** tentativi * 5, 24 * 60) * 60_000).toISOString(),
        });
      }
    }
    return esito;
  }

  /** I file dei dati sono sempre gli stessi, riscritti: Google tiene da solo le versioni precedenti. Falso = da rifare al prossimo giro. */
  async function dati(file: { nome: string; contenuto: string }[]): Promise<boolean> {
    const madre = await cartella("cartella:dati", "Copia dei dati", await radice());
    for (const f of file) {
      const chiave = `dati:${f.nome}`;
      const nota = (await archivio.elementi([chiave]))[0];
      const id = nota?.drive_id ?? await nuovoId();
      const byte = new TextEncoder().encode(`\ufeff${f.contenuto}`);
      if (!nota) await archivio.salva({ chiave, drive_id: id, impronta: null, errore: null, tentativi: 0, riprova_dal: null });
      try {
        await carica(id, !!nota?.impronta, { name: f.nome, parents: [madre] }, "text/csv", byte.byteLength, (da, a) => Promise.resolve(byte.slice(da, a + 1)));
      } catch (e) {
        if (e instanceof Mancante) { await archivio.dimentica([chiave, "cartella:dati"]); return false; }
        throw e;
      }
      await archivio.salva({ chiave, drive_id: id, impronta: "dati", errore: null, tentativi: 0, riprova_dal: null, copiato_il: new Date().toISOString() });
    }
    return true;
  }
  return { giro, dati };
}
