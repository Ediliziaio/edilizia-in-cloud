/**
 * Le regole sui materiali valgono anche fuori dallo schermo.
 *
 * Il blocco materiali del modulo dice da dove può venire una riga (computo, magazzino,
 * riga libera), quali unità si usano e se la quantità è obbligatoria. Finché il controllo
 * stava solo nell'app Campo, bastava un rapportino scritto da WhatsApp, da un'app vecchia o
 * da uno script per scavalcarlo in silenzio.
 *
 * Il controllo vero sta nel trigger `campo_rapportino_materiali_regole`, provato il
 * 08/12/2026 sul database in transazioni annullate: la riga a regola passa, le tre
 * violazioni sono rifiutate col messaggio che dice cosa correggere, e un'azienda che non ha
 * configurato niente (Vulcano: `materiali` assente) scrive esattamente come prima.
 *
 * Questo controllo tiene ferme quelle tre verifiche sull'ULTIMA definizione nelle
 * migrazioni: una `CREATE OR REPLACE` successiva che riporta un corpo più permissivo
 * toglierebbe la protezione senza che nessuno se ne accorga.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CARTELLA = join(__dirname, "../../../supabase/migrations");
const MIGRAZIONI = readdirSync(CARTELLA).filter(f => /^\d{14}_.+\.sql$/.test(f)).sort();

/** L'ultimo file che nomina questa cosa. All'indietro, e ci si ferma: i file sono migliaia. */
function ultimoFileCon(cercato: RegExp): string {
  for (const file of [...MIGRAZIONI].reverse()) {
    const testo = readFileSync(join(CARTELLA, file), "utf8");
    if (cercato.test(testo)) return testo;
  }
  throw new Error(`Nessuna migrazione nomina ${cercato}`);
}

function ultimaDefinizione(nome: string): string {
  const inizio = new RegExp(`create\\s+or\\s+replace\\s+function\\s+${nome.replace(".", "\\.")}\\s*\\(`, "i");
  for (const file of [...MIGRAZIONI].reverse()) {
    const testo = readFileSync(join(CARTELLA, file), "utf8");
    const trovato = inizio.exec(testo);
    if (trovato) return testo.slice(trovato.index);
  }
  throw new Error(`Nessuna definizione di ${nome} nelle migrazioni`);
}

describe("Le regole sui materiali del modulo", () => {
  const corpo = ultimaDefinizione("public.campo_rapportino_materiali_regole");

  it("rifiuta una riga che viene da una sorgente non ammessa", () => {
    expect(corpo).toMatch(/v_sorgente\s*=\s*any\(v_sorgenti\)/i);
    expect(corpo).toMatch(/i materiali si prendono solo da/i);
  });

  it("rifiuta un'unità fuori dall'elenco dell'azienda", () => {
    expect(corpo).toMatch(/v_unita_riga\s*=\s*any\(v_unita\)/i);
    expect(corpo).toMatch(/le unità ammesse sono/i);
  });

  it("rifiuta un materiale senza quantità quando l'azienda la vuole", () => {
    expect(corpo).toMatch(/v_quantita_obbligatoria/);
    expect(corpo).toMatch(/vuole la quantità/i);
  });

  it("non tocca chi non ha configurato niente: regole assenti, si prosegue", () => {
    expect(corpo).toMatch(/if\s+v_regole\s+is\s+null[^;]*then\s+return\s+new;/i);
  });

  it("non inciampa su un rapportino vecchio di cui si correggono solo le ore", () => {
    expect(corpo).toMatch(/tg_op\s*=\s*'UPDATE'\s+and\s+new\.materiali_usati\s+is\s+not\s+distinct\s+from\s+old\.materiali_usati/i);
  });

  it("il trigger è davvero agganciato prima della scrittura", () => {
    const file = ultimoFileCon(/trg_campo_rapportino_materiali_regole/);
    expect(file).toMatch(/before\s+insert\s+or\s+update\s+on\s+public\.campo_rapportini/i);
  });
});

/**
 * Lo stesso per l'avanzamento: l'azienda può pretendere che chi dice di aver lavorato su una
 * lavorazione dica anche QUANTO (09/12/2026). Provato lo stesso giorno in transazioni annullate su
 * DEMO2-0025: senza configurazione passa come prima; acceso, la lavorazione senza il «quanto» è
 * rifiutata col nome dentro il messaggio; una voce finita o una quantità basta; una lavorazione
 * senza voci passa, perché non c'è niente da misurare.
 */
describe("Le regole sull'avanzamento del modulo", () => {
  const corpo = ultimaDefinizione("public.campo_rapportino_avanzamento_regole");

  it("rifiuta la lavorazione dichiarata senza dire quanto, quando l'azienda lo vuole", () => {
    expect(corpo).toMatch(/avanzamento'->>'quantita_obbligatoria'/);
    expect(corpo).toMatch(/bisogna dichiarare quanto si è fatto/i);
  });

  it("basta una voce finita, o avanzata di una quantità o di una percentuale", () => {
    expect(corpo).toMatch(/sottofasi_fatte/);
    expect(corpo).toMatch(/a\.value->>'quantita'/);
    expect(corpo).toMatch(/a\.value->>'percentuale'/);
    expect(corpo).toMatch(/if\s+coalesce\(v_dette,\s*0\)\s*>\s*0\s+then\s+continue;/i);
  });

  // Pretenderlo dove non c'è niente da misurare bloccherebbe il rapportino senza via d'uscita.
  it("lascia passare la lavorazione senza voci", () => {
    expect(corpo).toMatch(/from\s+public\.order_work_subphases\s+s\s+where\s+s\.phase_id/i);
    expect(corpo).toMatch(/if\s+coalesce\(v_voci,\s*0\)\s*=\s*0\s+then\s+continue;/i);
  });

  it("non tocca chi non ha configurato niente", () => {
    expect(corpo).toMatch(/if\s+not\s+coalesce\(v_obbligatoria,\s*false\)\s+then\s+return\s+new;/i);
  });

  // La regola è «chi dichiara deve dire quanto», non «lo storico non si tocca più»: senza questa
  // esenzione l'ufficio non poteva più correggere le ore di un rapportino scritto prima che
  // l'interruttore si accendesse (09/12/2026).
  it("l'ufficio può correggere un rapportino vecchio, il service role no", () => {
    expect(corpo).toMatch(/can_edit_orders/);
    expect(corpo).toMatch(/auth\.role\(\),\s*''\)\s*<>\s*'service_role'/);
  });

  it("non inciampa su un rapportino di cui si correggono solo le ore", () => {
    expect(corpo).toMatch(/tg_op\s*=\s*'UPDATE'\s+and\s+new\.fasi_lavorate\s+is\s+not\s+distinct\s+from\s+old\.fasi_lavorate/i);
  });

  it("il trigger è davvero agganciato prima della scrittura", () => {
    const file = ultimoFileCon(/create trigger campo_rapportino_avanzamento_regole/i);
    expect(file).toMatch(/before\s+insert\s+or\s+update\s+of\s+fasi_lavorate\s+on\s+public\.campo_rapportini/i);
  });
});
