import { describe, expect, it } from "vitest";
import { copiatore, Fermo, nomePulito, type Archivio, type Documento, type Elemento } from "../../../supabase/functions/_shared/googleDriveCopia";

const doc = (n: number, altro: Partial<Documento> = {}): Documento => ({
  chiave: `file:${n}`, cliente_chiave: "c1", cliente: "Rossi/Srl", order_id: "o1", commessa: "A-1", cartella: "ddt", nome: `D${n}.pdf`,
  bucket: "b", path: `p${n}`, byte: 5, mime: "application/pdf", impronta: `v${n}`, drive_id: null, gia_su_google: false, tentativi: 0, ...altro,
});

/** Un Google finto con le sue regole: id doppio = 409, cartella madre assente = 404. */
function mondo(documenti: Documento[]) {
  const google = new Map<string, { name: string; parents: string[]; byte: number; trashed?: boolean }>();
  const note = new Map<string, Elemento & { tentativi: number; copiato_il?: string }>();
  let n = 0, rotto: ((url: string, m: string) => Response | null) | null = null;
  const risposta = (o: unknown, status = 200, headers = {}) => new Response(status === 204 ? null : JSON.stringify(o), { status, headers });
  const rete = async (url: string, init: RequestInit = {}) => {
    const u = new URL(url), m = init.method ?? "GET";
    const guasto = rotto?.(url, m); if (guasto) return guasto;
    if (u.pathname.endsWith("/generateIds")) return risposta({ ids: Array.from({ length: 3 }, () => `g${++n}`) });
    if (u.searchParams.has("sessione")) {
      const s = JSON.parse(u.searchParams.get("sessione")!) as { id: string; meta: { name: string; parents?: string[] } };
      const [, a, tot] = /-(\d+)\/(\d+)/.exec(new Headers(init.headers).get("content-range") ?? "") ?? [];
      if (+a < +tot - 1) return new Response(null, { status: 308 });
      google.set(s.id, { name: s.meta.name, parents: s.meta.parents ?? google.get(s.id)?.parents ?? [], byte: +tot });
      return risposta({ id: s.id });
    }
    const id = /\/files\/([^/]+)$/.exec(u.pathname)?.[1];
    if (m === "GET") return google.has(id!) ? risposta({ trashed: !!google.get(id!)!.trashed }) : risposta({}, 404);
    const meta = JSON.parse(init.body as string);
    if (m === "POST" && google.has(meta.id)) return risposta({}, 409);
    if (m === "POST" && meta.parents?.some((p: string) => !google.has(p))) return risposta({}, 404);
    if (m === "PATCH" && !google.has(id!)) return risposta({}, 404);
    if (u.pathname.startsWith("/upload")) return risposta({}, 200, { location: `https://www.googleapis.com/upload/x?sessione=${encodeURIComponent(JSON.stringify({ id: id ?? meta.id, meta }))}` });
    google.set(meta.id, { name: meta.name, parents: meta.parents ?? [], byte: 0 });
    return risposta({ id: meta.id });
  };
  const archivio: Archivio = {
    daCopiare: async (max) => documenti.map((d) => ({ ...d, drive_id: note.get(d.chiave)?.drive_id ?? null, gia_su_google: !!note.get(d.chiave)?.copiato_il, tentativi: note.get(d.chiave)?.tentativi ?? 0 }))
      .filter((d) => note.get(d.chiave)?.impronta !== d.impronta).slice(0, max),
    elementi: async (k) => k.flatMap((x): Elemento[] => { const e = note.get(x); return e ? [e] : []; }),
    salva: async (e) => { note.set(e.chiave, { ...note.get(e.chiave), ...e }); },
    dimentica: async (k) => k.forEach((x) => note.delete(x)),
    leggi: async (_b, _p, da, a) => new Uint8Array(a - da + 1),
  };
  const gira = () => copiatore("t", rete, archivio).giro(50, () => false);
  const nomi = () => [...google.values()].map((g) => g.name).sort();
  return { google, note, gira, nomi, rompi: (f: typeof rotto) => { rotto = f; }, copia: () => copiatore("t", rete, archivio) };
}

describe("copia su Google Drive", () => {
  it("crea Cliente → Commessa → Tipo una volta sola e non ricopia ciò che c'è già", async () => {
    const m = mondo([doc(1), doc(2)]);
    expect(await m.gira()).toMatchObject({ copiati: 2, falliti: 0 });
    expect(m.nomi()).toEqual(["A-1", "D1.pdf", "D2.pdf", "DDT", "Edilizia in Cloud", "Rossi Srl"]);
    expect(await m.gira()).toMatchObject({ copiati: 0 });
    expect(m.google.size).toBe(6);
  });

  it("un file cambiato riscrive lo stesso file", async () => {
    const d = doc(1), m = mondo([d]);
    await m.gira();
    d.impronta = "nuova"; d.byte = 9;
    await m.gira();
    expect(m.google.size).toBe(5);
    expect([...m.google.values()].find((g) => g.name === "D1.pdf")!.byte).toBe(9);
  });

  it("interrotto dopo il caricamento ma prima di segnarlo: nessun doppione", async () => {
    const m = mondo([doc(1)]);
    await m.gira();
    const n = m.note.get("file:1")!;
    m.note.set("file:1", { ...n, impronta: null, copiato_il: undefined });
    expect(await m.gira()).toMatchObject({ copiati: 1 });
    expect(m.google.size).toBe(5);
  });

  it("cartella tolta su Google: si rifà quella, senza duplicare le altre", async () => {
    const m = mondo([doc(1)]);
    await m.gira();
    m.google.delete(m.note.get("cartella:tipo:o1:ddt")!.drive_id);
    m.note.delete("file:1");
    await m.gira(); await m.gira();
    expect(m.nomi().filter((x) => x === "A-1")).toHaveLength(1);
    expect(m.nomi().filter((x) => x === "DDT")).toHaveLength(1);
    expect(m.note.get("file:1")?.impronta).toBe("v1");
  });

  it("cartella principale nel cestino: si ferma e chiede di ricollegare", async () => {
    const m = mondo([doc(1)]);
    await m.gira();
    m.google.get(m.note.get("cartella:radice")!.drive_id)!.trashed = true;
    await expect(m.gira()).rejects.toMatchObject({ tipo: "da_ricollegare" });
  });

  it("spazio finito e accesso revocato fermano il giro, un file rifiutato no", async () => {
    const m = mondo([doc(1), doc(2)]);
    m.rompi((u, x) => (x === "PUT" ? new Response('{"reason":"storageQuotaExceeded"}', { status: 403 }) : null));
    await expect(m.gira()).rejects.toBeInstanceOf(Fermo);
    m.rompi(() => new Response("{}", { status: 401 }));
    await expect(m.gira()).rejects.toMatchObject({ tipo: "da_ricollegare" });
    let prima = true;
    m.rompi((_u, x) => { if (x === "PUT" && prima) { prima = false; return new Response("{}", { status: 400 }); } return null; });
    expect(await m.gira()).toMatchObject({ copiati: 1, falliti: 1 });
  });

  it("file grandi a pezzi e copia dei dati sempre negli stessi file", async () => {
    const m = mondo([doc(1, { byte: 20 * 1024 * 1024 })]);
    await m.gira();
    expect([...m.google.values()].find((g) => g.name === "D1.pdf")!.byte).toBe(20 * 1024 * 1024);
    await m.copia().dati([{ nome: "Clienti.csv", contenuto: "a" }]);
    await m.copia().dati([{ nome: "Clienti.csv", contenuto: "abc" }]);
    expect(m.nomi().filter((x) => x === "Clienti.csv")).toHaveLength(1);
  });

  it("nomi leggibili anche se lunghissimi", () => {
    expect(nomePulito("a/b\\c\n.pdf")).toBe("a b c .pdf");
    expect(nomePulito("x".repeat(300) + ".jpg")).toMatch(/^x{116}\.jpg$/);
  });
});
