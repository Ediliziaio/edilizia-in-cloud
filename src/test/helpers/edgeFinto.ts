/**
 * Un database e un ambiente Deno finti, quanto basta per eseguire il gestore VERO
 * di una edge function nei test (senza rete, senza Supabase).
 *
 * Il database tiene le tabelle in memoria e capisce i verbi che le funzioni dei
 * preventivi usano davvero: select (con l'elenco colonne), insert, update, upsert su id,
 * eq/neq/in/gte/gt/lte/lt/is/not, order, limit, single/maybeSingle, e anche
 * `await` sulla query. Ricordiamo tutte le scritture, per controllarle.
 */

export type Riga = Record<string, unknown>;

type Filtro = (r: Riga) => boolean;
export type Esito = { data: unknown; error: { message: string; code?: string } | null; count?: number | null };

function contieneJson(dato: unknown, cercato: unknown): boolean {
  if (Array.isArray(cercato)) return Array.isArray(dato) && cercato.every(v => dato.some(r => contieneJson(r, v)));
  if (cercato && typeof cercato === "object") {
    return !!dato && typeof dato === "object" && !Array.isArray(dato) &&
      Object.entries(cercato).every(([chiave, valore]) => contieneJson((dato as Riga)[chiave], valore));
  }
  return dato === cercato;
}

export class DbMinimo {
  tabelle: Record<string, Riga[]> = {};
  scritture: Array<{ tabella: string; tipo: "insert" | "update" | "upsert"; dati: unknown }> = [];
  rpcs: Record<string, (args: Record<string, unknown>) => unknown> = {
    // Nuova fonte delle assegnazioni continue: i dataset storici non ne
    // contengono, come una risposta valida e vuota del servizio reale.
    programmazione_cantieri_operatore: () => [],
  };
  rpcChiamate: Array<{ nome: string; args: Record<string, unknown> }> = [];

  from(tabella: string) {
    return new Interrogazione(this, tabella);
  }

  rpc(nome: string, args: Record<string, unknown> = {}) {
    this.rpcChiamate.push({ nome, args });
    const gestore = this.rpcs[nome];
    return Promise.resolve({ data: gestore ? gestore(args) : null, error: null as Esito["error"] });
  }
}

class Interrogazione {
  private filtri: Filtro[] = [];
  private verbo: "select" | "insert" | "update" | "upsert" = "select";
  private ignoraDuplicati = false;
  private colonne: string | null = null;
  private dati: unknown;
  private ordine: { colonna: string; crescente: boolean }[] = [];
  private massimo: number | null = null;
  private intervallo: [number, number] | null = null;
  private unica: "single" | "maybe" | null = null;
  private conSelectDopoScrittura = false;
  private conteggio = false;
  private soloTesta = false;

  constructor(private db: DbMinimo, private tabella: string) {}

  select(colonne = "*", opzioni?: { count?: "exact" | "planned" | "estimated"; head?: boolean }) {
    // { count: "exact", head: true }: il numero di righe in `count`, nessuna riga in `data`.
    this.conteggio = opzioni?.count != null;
    this.soloTesta = opzioni?.head === true;
    if (this.verbo === "select") this.colonne = colonne;
    else this.conSelectDopoScrittura = true;
    return this;
  }
  insert(dati: unknown) { this.verbo = "insert"; this.dati = dati; return this; }
  update(dati: unknown) { this.verbo = "update"; this.dati = dati; return this; }
  upsert(dati: Riga, opzioni?: { ignoreDuplicates?: boolean }) {
    this.verbo = "upsert"; this.dati = dati; this.ignoraDuplicati = opzioni?.ignoreDuplicates === true; return this;
  }
  abortSignal(_signal: AbortSignal) { return this; }
  eq(c: string, v: unknown) {
    this.filtri.push((r) => r[c] === v || (r[c] != null && typeof r[c] === "object" && JSON.stringify(r[c]) === v));
    return this;
  }
  neq(c: string, v: unknown) { this.filtri.push((r) => r[c] !== v); return this; }
  in(c: string, v: unknown[]) { this.filtri.push((r) => v.includes(r[c])); return this; }
  contains(c: string, v: Record<string, unknown>) {
    this.filtri.push(r => contieneJson(r[c], v));
    return this;
  }
  gte(c: string, v: unknown) { this.filtri.push((r) => String(r[c] ?? "") >= String(v)); return this; }
  gt(c: string, v: unknown) { this.filtri.push((r) => String(r[c] ?? "") > String(v)); return this; }
  lte(c: string, v: unknown) { this.filtri.push((r) => String(r[c] ?? "") <= String(v)); return this; }
  lt(c: string, v: unknown) { this.filtri.push((r) => String(r[c] ?? "") < String(v)); return this; }
  ilike(c: string, schema: string) {
    const re = new RegExp(`^${String(schema).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".")}$`, "i");
    this.filtri.push((r) => re.test(String(r[c] ?? "")));
    return this;
  }
  /** «a.ilike.%x%,b.eq.1,c.is.null»: basta che una condizione sia vera (niente and annidati). */
  or(espressione: string) {
    const condizioni = espressione.split(",").map((parte) => {
      const [c, op, ...resto] = parte.split(".");
      const v = resto.join(".");
      if (op === "ilike") {
        const re = new RegExp(`^${v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*")}$`, "i");
        return (r: Riga) => re.test(String(r[c] ?? ""));
      }
      if (op === "is" && v === "null") return (r: Riga) => r[c] == null;
      if (op === "eq") return (r: Riga) => String(r[c]) === v;
      if (op === "gte") return (r: Riga) => String(r[c] ?? "") >= v;
      if (op === "lte") return (r: Riga) => String(r[c] ?? "") <= v;
      return () => false;
    });
    this.filtri.push((r) => condizioni.some((f) => f(r)));
    return this;
  }
  is(c: string, v: unknown) { this.filtri.push((r) => (v === null ? r[c] == null : r[c] === v)); return this; }
  not(c: string, op: string, v: unknown) {
    if (op === "is") {
      const [colonna, chiave] = c.split("->>");
      this.filtri.push(r => {
        const valore = chiave ? (r[colonna] as Riga | null)?.[chiave] : r[colonna];
        return v === null ? valore != null : valore !== v;
      });
    }
    if (op === "in") {
      const esclusi = String(v).replace(/^\(|\)$/g, "").split(",").map((x) => x.trim().replace(/^"|"$/g, ""));
      this.filtri.push((r) => !esclusi.includes(String(r[c])));
    }
    return this;
  }
  order(colonna: string, opzioni?: { ascending?: boolean }) {
    this.ordine.push({ colonna, crescente: opzioni?.ascending !== false });
    return this;
  }
  limit(n: number) { this.massimo = n; return this; }
  range(from: number, to: number) { this.intervallo = [from, to]; return this; }
  single() { this.unica = "single"; return this; }
  maybeSingle() { this.unica = "maybe"; return this; }

  private corrisponde(r: Riga) { return this.filtri.every((f) => f(r)); }

  private proietta(r: Riga): Riga {
    if (!this.colonne || this.colonne === "*" || this.colonne.includes("(")) return { ...r };
    const nomi = this.colonne.split(",").map((c) => c.trim()).filter(Boolean);
    return Object.fromEntries(nomi.map((n) => [n, r[n]]));
  }

  private esegui(): Esito {
    const righe = (this.db.tabelle[this.tabella] ??= []);
    let risultato: Riga[];
    if (this.verbo === "insert") {
      const nuove = (Array.isArray(this.dati) ? this.dati : [this.dati]) as Riga[];
      this.db.scritture.push({ tabella: this.tabella, tipo: "insert", dati: this.dati });
      const create = nuove.map((n, i) => ({ id: `${this.tabella}-${righe.length + i + 1}`, ...n }));
      righe.push(...create);
      risultato = create;
    } else if (this.verbo === "update") {
      this.db.scritture.push({ tabella: this.tabella, tipo: "update", dati: this.dati });
      const toccate = righe.filter((r) => this.corrisponde(r));
      for (const r of toccate) Object.assign(r, this.dati as Riga);
      risultato = toccate;
    } else if (this.verbo === "upsert") {
      const dati = this.dati as Riga;
      this.db.scritture.push({ tabella: this.tabella, tipo: "upsert", dati });
      const esistente = righe.find(r => r.id === dati.id);
      if (esistente && this.ignoraDuplicati) risultato = [];
      else {
        if (esistente) Object.assign(esistente, dati);
        else righe.push({ ...dati });
        risultato = [esistente ?? dati];
      }
    } else {
      risultato = righe.filter((r) => this.corrisponde(r));
    }
    if (this.ordine.length) {
      risultato = [...risultato].sort((a, b) => {
        for (const { colonna, crescente } of this.ordine) {
          const sinistra = String(a[colonna] ?? "");
          const destra = String(b[colonna] ?? "");
          if (sinistra !== destra) return (sinistra < destra ? -1 : 1) * (crescente ? 1 : -1);
        }
        return 0;
      });
    }
    if (this.massimo != null) risultato = risultato.slice(0, this.massimo);
    if (this.intervallo) risultato = risultato.slice(this.intervallo[0], this.intervallo[1] + 1);
    const visibili = risultato.map((r) => (this.verbo === "select" || this.conSelectDopoScrittura ? this.proietta(r) : r));
    if (this.unica === "single") {
      return visibili.length === 1
        ? { data: visibili[0], error: null }
        : { data: null, error: { message: "JSON object requested, multiple (or no) rows returned", code: "PGRST116" } };
    }
    if (this.unica === "maybe") return { data: visibili[0] ?? null, error: null };
    if (this.conteggio) return { data: this.soloTesta ? null : visibili, error: null, count: visibili.length };
    return { data: this.verbo === "select" || this.conSelectDopoScrittura ? visibili : null, error: null };
  }

  then<T>(resolve: (v: Esito) => T) { return Promise.resolve(this.esegui()).then(resolve); }
}

/** Ambiente Deno per un test: variabili d'ambiente e `Deno.serve` che consegna il gestore. */
export function denoFinto(env: Record<string, string> = {}) {
  let gestore: ((req: Request) => Promise<Response> | Response) | null = null;
  const finto = {
    env: { get: (k: string) => env[k] },
    serve: (h: (req: Request) => Promise<Response> | Response) => { gestore = h; return { shutdown: async (): Promise<void> => undefined }; },
  };
  return { finto, gestore: () => gestore };
}
