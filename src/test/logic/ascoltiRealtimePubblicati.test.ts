// @vitest-environment node
// Un ascolto `postgres_changes` su una tabella fuori dalla pubblicazione `supabase_realtime` non riceve
// niente. E se divide il canale con altri li zittisce tutti: il server rifiuta l'intera iscrizione
// mentre l'app si crede collegata. Il 23/12/2026 erano così gli appuntamenti del calendario (per i tre
// calendari esterni) e le fatture estere (per note_credito_storni). Nessuno vedeva errori.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Fotografia delle tabelle pubblicate, presa quando l'ultima migrazione era FOTOGRAFIA. Le migrazioni
// successive scritte per esteso (ADD/DROP TABLE public.x) si applicano da sole; una che compone il nome
// mentre gira fa fallire il test, e la fotografia va rifatta con:
//   select tablename from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' order by 1;
const FOTOGRAFIA = "20300119113000";
const PUBBLICATE_ALLA_FOTOGRAFIA = `
  ai_attivita_live ai_persona_memory appointments commercial_access_revisions commessa_campo_sync company_costs
  contratti_subappalto conversazioni customer_messages documenti_fiscali fatture_ricevute finanza_revisioni
  generale_fotografie generale_piano_versioni generale_piano_voci internal_chat_messages invoices
  marketing_opportunities messaging_conversations messaging_messages notifications openwa_messages order_events
  order_messages passaggi_chiamata platform_support_threads preventivi_segnali prima_nota_entries render_sessions
  ritenute_garanzia sal_subappaltatori silvio_tool_steps sms_logs subappaltatori_sicurezza subappalto_segnali
  support_conversations support_messages task_comments task_refresh_signal ticket_messages unita_immobiliari
  whatsapp_messages
`.trim().split(/\s+/);

// Ascolti su tabelle non pubblicate, noti e in attesa di una scelta: pubblicare la tabella o togliere
// l'ascolto. Oggi non ricevono niente. Accanto, cosa tiene aggiornata la schermata nel frattempo.
// Una tabella nuova non va aggiunta qui per far passare il test: o si pubblica o non si ascolta.
const IN_ATTESA: Record<string, string> = {
  accountant_company_access: "la delega si ricontrolla ogni 30 s",
  accountant_notifications: "rilettura ogni 60 s",
  ad_spend_guard: "niente: l'avviso di pausa automatica delle campagne non compare",
  ai_action_proposals: "niente: contatore ed elenco delle azioni proposte restano fermi",
  ai_agent_conversations: "statistiche rilette ogni 60 s",
  ai_agents_v2: "statistiche rilette ogni 60 s",
  ai_chat_sessions: "statistiche rilette ogni 60 s",
  ai_conversations_v2: "statistiche rilette ogni 60 s",
  ai_credit_transactions: "statistiche rilette ogni 60 s",
  ai_credit_usage: "statistiche rilette ogni 60 s",
  company_feature_overrides: "niente fino al ritorno sulla pagina",
  company_subscriptions: "niente fino al ritorno sulla pagina",
  email_inbox: "contatori ed elenco ogni 60 s; l'avviso «Nuova email» non compare",
  gps_positions: "rilettura a intervallo",
  meta_campaigns: "niente: gli avvisi di stato delle campagne non compaiono",
  order_items: "niente fino al ritorno sulla pagina",
  public_chat_sessions: "statistiche rilette ogni 60 s",
  referral_companies: "niente fino al ritorno sulla pagina",
  silvio_persona_memory: "niente fino al ritorno sulla pagina",
  staff_permissions: "permessi riletti ogni 30 s e al ritorno sulla scheda",
  survey_areas: "niente fino al ritorno sulla pagina (in cantiere ogni 4 minuti)",
  survey_elements: "niente fino al ritorno sulla pagina (in cantiere ogni 4 minuti)",
  survey_media: "niente fino al ritorno sulla pagina (in cantiere ogni 4 minuti)",
  surveys: "niente fino al ritorno sulla pagina (in cantiere ogni 4 minuti)",
};

const radice = process.cwd();
type Ascolto = { dove: string; canale: string; tabelle: string[] | null; unaSola: boolean };
// Si alza quando il nome si sceglie con `a ? … : …`: ne parte una sola, quindi non si mescolano.
let scelta = false;

function sorgenti(cartella: string): string[] {
  return readdirSync(cartella, { withFileTypes: true }).flatMap(voce => {
    const percorso = join(cartella, voce.name);
    if (voce.isDirectory()) return voce.name === "test" || voce.name === "__tests__" ? [] : sorgenti(percorso);
    return /\.tsx?$/.test(voce.name) && !/\.(test|spec)\./.test(voce.name) ? [percorso] : [];
  });
}

const nudo = (e: ts.Expression): ts.Expression =>
  ts.isAsExpression(e) || ts.isParenthesizedExpression(e) || ts.isSatisfiesExpression(e) ? nudo(e.expression) : e;

/** La dichiarazione `const nome = …` visibile dal punto in cui il nome è usato. */
function dichiarazione(nome: string, da: ts.Node): ts.VariableDeclaration | undefined {
  for (let nodo: ts.Node | undefined = da.parent; nodo; nodo = nodo.parent) {
    if (!ts.isBlock(nodo) && !ts.isSourceFile(nodo)) continue;
    for (const istruzione of nodo.statements) {
      if (!ts.isVariableStatement(istruzione)) continue;
      const trovata = istruzione.declarationList.declarations.find(d => ts.isIdentifier(d.name) && d.name.text === nome);
      if (trovata) return trovata;
    }
  }
}

/** I valori che `nome` può assumere come variabile di un `for (… of …)` che racchiude il punto d'uso. */
function daCiclo(nome: string, da: ts.Node): string[] | null | undefined {
  for (let nodo: ts.Node | undefined = da.parent; nodo; nodo = nodo.parent) {
    if (!ts.isForOfStatement(nodo) || !ts.isVariableDeclarationList(nodo.initializer)) continue;
    const variabile = nodo.initializer.declarations[0].name;
    const primo = ts.isArrayBindingPattern(variabile) ? variabile.elements[0] : undefined;
    const coincide = ts.isIdentifier(variabile)
      ? variabile.text === nome
      : !!primo && ts.isBindingElement(primo) && primo.name.getText() === nome;
    if (!coincide) continue;
    const su = nudo(nodo.expression);
    // for (const [table, …] of Object.entries(mappa))
    if (ts.isCallExpression(su) && su.expression.getText() === "Object.entries" && ts.isIdentifier(su.arguments[0])) {
      const mappa = dichiarazione(su.arguments[0].getText(), su)?.initializer;
      const oggetto = mappa && nudo(mappa);
      return oggetto && ts.isObjectLiteralExpression(oggetto)
        ? oggetto.properties.map(p => p.name!.getText().replace(/["']/g, "")) : null;
    }
    if (!ts.isArrayLiteralExpression(su)) return null;
    const nomi = su.elements.map(elemento => {
      const voce = ts.isArrayLiteralExpression(elemento) ? elemento.elements[0] : elemento;
      return voce && ts.isStringLiteralLike(voce) ? voce.text : null;
    });
    return nomi.every(Boolean) ? (nomi as string[]) : null;
  }
  return undefined;
}

function valori(espressione: ts.Expression): string[] | null {
  const e = nudo(espressione);
  if (ts.isStringLiteralLike(e)) return [e.text];
  if (ts.isConditionalExpression(e)) {
    scelta = true;
    const [a, b] = [valori(e.whenTrue), valori(e.whenFalse)];
    return a && b ? [...a, ...b] : null;
  }
  if (!ts.isIdentifier(e)) return null;
  const ciclo = daCiclo(e.text, e);
  if (ciclo !== undefined) return ciclo;
  const iniziale = dichiarazione(e.text, e)?.initializer;
  return iniziale ? valori(iniziale) : null;
}

/** La tabella di un filtro `{ event, schema, table }`, anche scritto con `...comune` o come scelta `a ? {…} : {…}`. */
function tabelleDelFiltro(argomento: ts.Expression): string[] | null {
  const e = nudo(argomento);
  if (ts.isConditionalExpression(e)) {
    scelta = true;
    const [a, b] = [tabelleDelFiltro(e.whenTrue), tabelleDelFiltro(e.whenFalse)];
    return a && b ? [...a, ...b] : null;
  }
  if (ts.isIdentifier(e)) {
    const iniziale = dichiarazione(e.text, e)?.initializer;
    return iniziale ? tabelleDelFiltro(iniziale) : null;
  }
  if (!ts.isObjectLiteralExpression(e)) return null;
  for (const p of e.properties) {
    if (p.name?.getText() !== "table") continue;
    if (ts.isShorthandPropertyAssignment(p)) return daCiclo("table", p) ?? valori(p.name);
    return ts.isPropertyAssignment(p) ? valori(p.initializer) : null;
  }
  for (const p of e.properties) {
    if (ts.isSpreadAssignment(p) && ts.isIdentifier(p.expression)) return tabelleDelFiltro(p.expression);
  }
  return null;
}

/** A quale `supabase.channel(…)` appartiene un `.on(…)`: la posizione di quella chiamata. */
function canaleDi(catena: ts.Expression): number | null {
  const e = nudo(catena);
  if (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression)) {
    return e.expression.name.text === "channel" ? e.pos : canaleDi(e.expression.expression);
  }
  if (ts.isIdentifier(e)) {
    const d = dichiarazione(e.text, e);
    return d?.initializer ? canaleDi(d.initializer) ?? d.pos : null;
  }
  return null;
}

function ascolti(): Ascolto[] {
  return sorgenti(join(radice, "src")).flatMap(file => {
    const testo = readFileSync(file, "utf8");
    if (!testo.includes("postgres_changes")) return [];
    const sf = ts.createSourceFile(file, testo, ts.ScriptTarget.Latest, true);
    const trovati: Ascolto[] = [];
    const visita = (nodo: ts.Node) => {
      if (ts.isCallExpression(nodo) && ts.isPropertyAccessExpression(nodo.expression) && nodo.expression.name.text === "on"
        && nodo.arguments.length >= 2 && nodo.arguments[0].getText().includes("postgres_changes")) {
        const riga = sf.getLineAndCharacterOfPosition(nodo.expression.name.getStart()).line + 1;
        const canale = canaleDi(nodo.expression.expression);
        const dove = `${relative(radice, file)}:${riga}`;
        scelta = false;
        const tabelle = tabelleDelFiltro(nodo.arguments[1]);
        trovati.push({ dove, canale: `${relative(radice, file)}#${canale ?? dove}`, tabelle, unaSola: scelta });
      }
      ts.forEachChild(nodo, visita);
    };
    visita(sf);
    return trovati;
  });
}

function pubblicateOggi(): Set<string> {
  const pubblicate = new Set(PUBBLICATE_ALLA_FOTOGRAFIA);
  const cartella = join(radice, "supabase/migrations");
  if (!existsSync(cartella)) throw new Error("cartella delle migrazioni non trovata");
  for (const nome of readdirSync(cartella).filter(n => n.endsWith(".sql") && n.slice(0, 14) > FOTOGRAFIA).sort()) {
    const sql = readFileSync(join(cartella, nome), "utf8").replace(/\/\*[\s\S]*?\*\/|--.*$/gm, "");
    if (!/publication\s+supabase_realtime/i.test(sql)) continue;
    for (const [, verbo, elenco] of sql.matchAll(/publication\s+supabase_realtime\s+(add|drop|set)\s+table\s+([^;']+)/gi)) {
      const nomi = elenco.split(",").map(t => t.trim().replace(/^(only\s+)?(public\.)?/i, "").replace(/"/g, ""));
      if (verbo.toLowerCase() === "set" || nomi.some(t => !/^[a-z0-9_]+$/i.test(t))) {
        throw new Error(`${nome}: non capisco quali tabelle pubblica, rifai la fotografia in questo test`);
      }
      for (const t of nomi) if (verbo.toLowerCase() === "add") pubblicate.add(t); else pubblicate.delete(t);
    }
  }
  return pubblicate;
}

describe("ascolti in diretta e tabelle pubblicate", () => {
  const tutti = ascolti();
  const pubblicate = pubblicateOggi();

  it("legge la tabella di ogni ascolto", () => {
    expect(tutti.length).toBeGreaterThan(50);
    expect(tutti.filter(a => !a.tabelle?.length).map(a => a.dove),
      "scrivi il nome della tabella per esteso, o in un elenco che si possa leggere dal codice").toEqual([]);
  });

  it("nessuna tabella ascoltata è fuori dalla pubblicazione senza essere in elenco", () => {
    const fuori = tutti.flatMap(a => (a.tabelle ?? [])
      .filter(t => !pubblicate.has(t) && !IN_ATTESA[t]).map(t => `${t} (${a.dove})`));
    expect(fuori, "l'evento non arriverà mai: pubblica la tabella con una migrazione o togli l'ascolto").toEqual([]);
  });

  it("nessun canale mescola tabelle pubblicate e no", () => {
    const perCanale = new Map<string, { pubblicate: Set<string>; mute: Set<string>; dove: string }>();
    for (const a of tutti) {
      const canale = perCanale.get(a.canale) ?? { pubblicate: new Set(), mute: new Set(), dove: a.dove };
      const nomi = a.tabelle ?? [];
      // Alternative in parte pubblicate e in parte no: ne parte una sola, il canale non è mescolato.
      if (a.unaSola && nomi.some(t => pubblicate.has(t)) && nomi.some(t => !pubblicate.has(t))) continue;
      for (const t of nomi) (pubblicate.has(t) ? canale.pubblicate : canale.mute).add(t);
      perCanale.set(a.canale, canale);
    }
    const mescolati = [...perCanale.values()].filter(c => c.pubblicate.size && c.mute.size)
      .map(c => `${c.dove}: ${[...c.mute].join(", ")} zittisce ${[...c.pubblicate].join(", ")}`);
    expect(mescolati, "il server rifiuta tutto il canale: separa o togli le tabelle non pubblicate").toEqual([]);
  });

  it("l'elenco di quelle in attesa non tiene voci superate", () => {
    const ascoltate = new Set(tutti.flatMap(a => a.tabelle ?? []));
    expect(Object.keys(IN_ATTESA).filter(t => pubblicate.has(t) || !ascoltate.has(t)),
      "ora è pubblicata o non è più ascoltata: toglila da IN_ATTESA").toEqual([]);
  });
});
