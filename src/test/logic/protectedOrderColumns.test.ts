import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { protectedOrderSelect, protectedOrderUrl } from "@/lib/orders/protectedOrderRequests";

const base = "https://example.supabase.co/rest/v1/";

// Dal 02/12/2026 su public.orders le colonne protette (importi, stato dei
// pagamenti, costo della finanziaria) non si leggono dalla tabella grezza:
// GRANT per colonna, migrazioni 20290801170000/170100/170200. Chi le vuole
// passa da orders_visibili, che le dà solo a chi ha il permesso.
// Le colonne sono quelle di private.office_projection_fields per 'orders'.
const PROTETTE = [
  "total_amount", "deposit_amount", "deposit_2_amount", "balance_amount",
  "financing_amount", "payment_type", "vat_rate", "vat_breakdown",
  "payment_terms", "tetto_importo",
  "financing_cost", "financing_cost_mode",
  "deposit_paid", "deposit_paid_date", "deposit_2_paid", "deposit_2_paid_date",
  "balance_paid", "balance_paid_date", "financing_paid", "financing_paid_date",
];

describe("Commesse: gli importi solo dalla vista", () => {
  // Il punto di questo test: le SCRITTURE devono andare alla vista come le
  // letture. Sulla tabella grezza il RETURNING delle colonne protette
  // fallirebbe per tutti, amministratori compresi.
  //
  // Non si può provare passando i metodi a protectedOrderUrl: non li prende, ed
  // è proprio quello il punto. Si prova che NON li prenda — l'arità resta 1 — e
  // che client.ts non gliene passi uno, altrimenti chi «uniformasse» questa
  // funzione alle altre tre manderebbe le scritture alla tabella grezza senza
  // che nessun test lo dica.
  it("non prende il metodo: una URL di scrittura va alla vista come una lettura", () => {
    expect(protectedOrderUrl).toHaveLength(1);
    const u = new URL(protectedOrderUrl(`${base}orders?id=eq.abc&select=*`));
    expect(u.pathname).toBe("/rest/v1/orders_visibili");
  });

  it("client.ts chiama protectedOrderUrl senza metodo, le altre tre col metodo", () => {
    const client = readFileSync(join(process.cwd(), "src/integrations/supabase/client.ts"), "utf8");
    const riga = client.split("\n").find((l) =>
      l.includes("protectedOrderUrl(") && l.includes("protectedBankUrl(") && l.includes("const projected")) ?? "";
    expect(riga, "la riga che compone le riscritture non c'è più").not.toBe("");
    // orders: nessun metodo (le scritture passano dalla vista)
    expect(riga).toContain("protectedOrderUrl(urlDi(originale))");
    expect(riga).not.toMatch(/protectedOrderUrl\([^)]*\),\s*metodo/);
    // le altre tre: col metodo, perché per loro le scritture vanno alle tabelle
    for (const f of ["protectedPhaseUrl", "protectedSalUrl", "protectedBankUrl"]) {
      expect(riga, `${f} deve ricevere il metodo`).toMatch(new RegExp(`${f}\\(.*\\),\\s*metodo`));
    }
  });

  it("conserva filtri, selezioni e colonne protette chieste per nome", () => {
    const u = new URL(protectedOrderUrl(`${base}orders?id=eq.abc&select=id,total_amount,vat_breakdown`));
    expect(u.pathname).toBe("/rest/v1/orders_visibili");
    expect(u.searchParams.get("id")).toBe("eq.abc");
    expect(u.searchParams.get("select")).toBe("id,total_amount,vat_breakdown");
  });

  it("riscrive gli embed di orders, con alias, hint e spazio dopo la virgola", () => {
    expect(protectedOrderSelect("id,orders(*)")).toBe("id,orders:orders_visibili(*)");
    expect(protectedOrderSelect("id, commessa:orders!inner(total_amount, order_code)"))
      .toBe("id, commessa:orders_visibili!inner(total_amount, order_code)");
  });

  it("lascia stare le RPC e le relazioni estranee", () => {
    expect(protectedOrderUrl(`${base}rpc/orders`)).toBe(`${base}rpc/orders`);
    expect(protectedOrderSelect("external_teams(vat_rate)")).toBe("external_teams(vat_rate)");
  });

  it("è idempotente: una URL già riscritta non cambia", () => {
    const una = protectedOrderUrl(`${base}orders?select=id,total_amount`);
    expect(protectedOrderUrl(una)).toBe(una);
  });
});

// `valori` di user_action_log può contenere importi: dal 02/12/2026 non è
// leggibile da authenticated (migrazione 20290801170000, che ha tolto la regola
// restrittiva office_log_financial_read, la quale svuotava il registro a chi non
// aveva costi e margini). Per user_action_log NON c'è una vista `_visibili`:
// chi la legge deve chiedere le colonne per nome, senza `valori` e senza `*`.
describe("Registro attività: il payload non si legge", () => {
  // `src` sono 7.317 file e 137 MB: decodificarli tutti in UTF-8 costava 4,2 s,
  // e dentro `test:critical`, in parallelo agli altri 40 file, andava oltre i
  // 5 s di vitest — un test che fa diventare rosso «Critical tests» su main,
  // che blocca tutte le PR. Quindi: si cammina con `withFileTypes` (niente
  // statSync per voce, 63 ms), si scarta col `Buffer.includes` senza decodifica
  // (0,9 s) e si decodificano solo i file che citano la tabella (due). Niente
  // `git grep`: prenderebbe solo i file già tracciati, e un file nuovo non
  // ancora aggiunto sfuggirebbe al controllo. Il timeout esplicito sotto è la
  // seconda cintura: anche su un runner più lento non può far cadere la CI.
  // La raccolta sta DENTRO l'it, non nel corpo del describe: nel corpo girerebbe
  // in fase di collezione, insieme a quella di tutti gli altri file della suite,
  // e il 41esimo file che ruba un secondo lì ha fatto sforare i 5 s a
  // src/test/security/vistePermessiDiChiLegge.test.ts, che legge tutte le
  // migrazioni ed era già al limite. Qui il costo sta sotto il timeout esplicito.
  const TABELLA = "user_action_log";

  it("nessuna lettura di user_action_log chiede `*` o `valori`", () => {
    const ago = Buffer.from(TABELLA);
    const candidati: string[] = [];
    const giro = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name);
        if (e.isDirectory()) { if (e.name !== "test" && e.name !== "node_modules") giro(p); }
        else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\./.test(e.name) && e.name !== "types.ts"
                 && readFileSync(p).includes(ago)) candidati.push(p);
      }
    };
    giro(join(process.cwd(), "src"));
    // Se la ricerca non trova più niente è rotta lei, non il codice: oggi la
    // tabella è citata da UserActivityLogTab e da logAttivitaUtente.
    expect(candidati.length, "nessun file cita più user_action_log: controllare il filtro").toBeGreaterThan(0);
    const errati: string[] = [];
    for (const f of candidati) {
      const s = readFileSync(f, "utf8");
      // sia .from("user_action_log").select(...) sia gli helper che passano il
      // nome della tabella e le colonne come argomenti (leggiFonte)
      for (const m of s.matchAll(/["'`]user_action_log["'`]\s*\)?\s*(?:,\s*|\s*\.\s*select\s*\(\s*)["'`]([^"'`]*)["'`]/g)) {
        const colonne = m[1];
        if (colonne.includes("*") || /\bvalori\b/.test(colonne)) errati.push(`${f}: ${colonne}`);
      }
      for (const m of s.matchAll(/from\(\s*["'`]user_action_log["'`]\s*\)\s*\.select\(\s*\)/g)) {
        errati.push(`${f}: ${m[0]}`);
      }
    }
    expect(errati).toEqual([]);
  }, 30_000);
});

// Il file della migrazione e l'elenco qui sopra devono dire la stessa cosa:
// se qualcuno aggiunge una colonna protetta al database e non qui, il test non
// la controlla più e la trappola torna a essere invisibile.
describe("L'elenco delle colonne protette resta allineato alla migrazione", () => {
  it("la migrazione cita tutte e 20 le colonne protette", () => {
    const sql = readFileSync(
      join(process.cwd(), "supabase/migrations/20290801170000_commessa_importi_per_colonna.sql"),
      "utf8",
    );
    for (const c of PROTETTE) expect(sql, `manca ${c}`).toContain(c);
    expect(PROTETTE).toHaveLength(20);
  });
});
