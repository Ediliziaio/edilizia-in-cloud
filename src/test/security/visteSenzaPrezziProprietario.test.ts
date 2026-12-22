/**
 * Le viste «senza prezzi» girano coi diritti del proprietario (15/11/2026).
 *
 * Servono a chi non vede i costi: a quell'utente la regola restrittiva `costi_solo_con_permesso`
 * nasconde le righe della tabella, e la vista le restituisce coi costi vuoti, con le regole di
 * visibilità copiate nella WHERE. Se la vista gira coi diritti di chi legge (`security_invoker`),
 * la regola sulla tabella la svuota proprio per lui: dal 14/03 (20290314000002) l'ufficio senza
 * «Costi» vedeva le commesse senza nessuna voce. Ripristinate con 20290331090000.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(__dirname, "../../..", "supabase/migrations");
const files = readdirSync(DIR).filter((f) => /^\d{14}_.+\.sql$/.test(f)).sort();
const RIPRISTINO = "20290331090000_viste_senza_prezzi_coi_diritti_del_proprietario.sql";

const VISTE = [
  "order_items_senza_prezzi",
  "order_employees_senza_prezzi",
  "order_external_teams_senza_prezzi",
  "purchase_orders_senza_prezzi",
  "purchase_order_items_senza_prezzi",
  "supplier_rfq_quotes_senza_prezzi",
  "supplier_rfq_suppliers_senza_prezzi",
];

const senzaCommenti = (f: string) => readFileSync(join(DIR, f), "utf8").replace(/--[^\n]*/g, "");

describe("Viste senza prezzi", () => {
  it("il ripristino le riporta tutte ai diritti del proprietario", () => {
    const sql = senzaCommenti(RIPRISTINO);
    for (const v of VISTE) {
      expect(sql).toMatch(new RegExp(`alter\\s+view\\s+if\\s+exists\\s+public\\.${v}\\s+set\\s*\\(\\s*security_invoker\\s*=\\s*false\\s*\\)`, "i"));
    }
  });

  it("nessuna migrazione successiva le rimette coi diritti di chi legge", () => {
    const dopo = files.slice(files.indexOf(RIPRISTINO) + 1);
    const colpevoli = dopo.filter((f) => {
      const sql = senzaCommenti(f);
      // Una vista nominata, oppure un ciclo che le prende tutte (`like '%_senza_prezzi'`), con l'impostazione accesa.
      return /senza_prezzi/i.test(sql) && /security_invoker\s*=\s*(true|on)/i.test(sql);
    });
    expect(colpevoli).toEqual([]);
  });
});

/**
 * Lavorazioni bloccate a chi non ha «Costi» (22/12/2026): la pagina chiedeva una colonna che la vista
 * non aveva, e quattro viste erano tornate coi diritti di chi legge per mano di 20290801124900, che le
 * riaccende tutte in un ciclo senza nominarle: il controllo qui sopra non poteva vederlo.
 */
const RIPARAZIONE = "20291228200000_viste_senza_prezzi_colonne_e_righe.sql";

describe("Viste senza prezzi: righe e colonne", () => {
  const sql = senzaCommenti(RIPARAZIONE);

  it("le riporta al proprietario ripetendo le regole restrittive della tabella", () => {
    expect(sql).toMatch(/security_barrier = true, security_invoker = false/);
    expect(sql).toContain("private.order_items_antenato_visibile(order_items.order_id");
    expect(sql).toContain("public.commercial_ancestor_access(null::uuid, to_jsonb(order_external_teams.*))");
    expect(sql).toContain("public.commercial_ancestor_access(null::uuid, to_jsonb(order_employees.*))");
    expect(sql).toContain("private.office_order_rights(order_employees.order_id)");
    expect(sql).toContain("public.commercial_ancestor_access(x.company_id, to_jsonb(x.*))");
  });

  it("nessun ciclo successivo riaccende i diritti di chi legge su tutte le viste", () => {
    const colpevoli = files.slice(files.indexOf(RIPARAZIONE) + 1).filter((f) =>
      /alter\s+view\s+(public\.)?%[Is]\s+set\s*\(\s*security_invoker\s*=\s*(true|on)/i.test(senzaCommenti(f)) && !/_senza_prezzi/.test(senzaCommenti(f)));
    expect(colpevoli).toEqual([]);
  });

  it("ogni colonna chiesta dall'app c'è anche nella vista", () => {
    const tipi = readFileSync(join(__dirname, "../../..", "src/integrations/supabase/types.ts"), "utf8");
    const colonne = (nome: string) => {
      const da = tipi.indexOf(`\n      ${nome}: {\n        Row: {`);
      expect(da, nome).toBeGreaterThan(0);
      return new Set([...tipi.slice(da, tipi.indexOf("\n        }", da)).matchAll(/^ {10}(\w+):/gm)].map((m) => m[1]));
    };
    const viste = new Map(VISTE.map((v) => [v.replace("_senza_prezzi", ""), colonne(v)]));
    const radice = join(__dirname, "../..");
    const mancanti: string[] = [];
    let lette = 0;
    for (const f of readdirSync(radice, { recursive: true, encoding: "utf8" })) {
      if (!/\.tsx?$/.test(f) || f.startsWith("test/") || f.endsWith("types.ts")) continue;
      const testo = readFileSync(join(radice, f), "utf8");
      if (!testo.includes(".from(")) continue;
      for (const m of testo.matchAll(/\.from\(["'](\w+)["'](?: as \w+)?\)\s*\.select\(\s*(["'`])([\s\S]*?)\2/g)) {
        const vista = viste.get(m[1]);
        if (!vista) continue;
        lette++;
        // Fuori dagli embed e dalle parti calcolate restano solo le colonne della tabella.
        let campi = m[3].replace(/\$\{[^}]*\}/g, "");
        for (let prima = ""; prima !== campi; ) { prima = campi; campi = campi.replace(/[\w:!]*\([^()]*\)/g, ""); }
        for (const c of campi.split(",").map((x) => x.trim().split("::")[0].split(":").pop()!)) {
          if (/^\w+$/.test(c) && !vista.has(c)) mancanti.push(`${f}: ${m[1]}.${c}`);
        }
      }
    }
    expect(lette).toBeGreaterThan(20);
    expect(mancanti).toEqual([]);
  });
});
