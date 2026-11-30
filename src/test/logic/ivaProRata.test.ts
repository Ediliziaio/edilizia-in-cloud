// L12 — Il pro-rata di detraibilità: quale percentuale si applica, a cosa, e in che
// ordine.
//
// **Quello che questa prova difende non è il piano: è il contrario del piano.** Il
// perimetro chiedeva di applicare il pro-rata alla sola IVA degli acquisti a utilizzo
// promiscuo. La verifica su fonte primaria dice che si applica a TUTTA l'imposta a monte:
//
//   circ. Min. Finanze 328/E/1997 §3.3    «da applicare a tutta l'imposta a monte e non
//                                         soltanto a quella relativa a beni e servizi ad
//                                         uso promiscuo»; i soggetti misti «non devono
//                                         procedere ad alcuna distinzione degli acquisti»
//   circ. 328/E/1997 §3.3.1               «applicata a tutti gli acquisti»
//   AdE risposta a interpello 2/2021      «a tutta l'imposta assolta a monte sugli
//                                         acquisti e non soltanto a quella relativa ai
//                                         beni e servizi utilizzati promiscuamente»
//
// Se qualcuno, un giorno, riproverà a mettere l'afferenza specifica fuori dal pro-rata,
// i casi di questo file diventano rossi. È il loro scopo.
// Ragione per esteso: docs/iva-split-payment-pro-rata-20261130.md §2.
//
// Il codice SQL arriva dalla migrazione 20290726120000, non da una copia.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";

const PRORATA = "20290726120000_iva_pro_rata_provvisoria_definitiva";
const migrazione = (nome: string) => readFileSync(`supabase/migrations/${nome}.sql`, "utf8");

/** Il blocco `create or replace function public.<nome>(…) as $function$ … $function$;`. */
function funzione(file: string, nome: string): string {
  const sql = migrazione(file);
  const inizio = sql.indexOf(`create or replace function public.${nome}(`);
  if (inizio < 0) throw new Error(`${nome} non è in ${file}`);
  const fine = sql.indexOf("$function$;", sql.indexOf("$function$", inizio) + 10);
  if (fine < 0) throw new Error(`${nome}: corpo non delimitato da $function$`);
  return sql.slice(inizio, fine + 11);
}
/** Un blocco `DO $tag$ … END $tag$;`. */
function blocco(file: string, tag: string): string {
  const sql = migrazione(file);
  const inizio = sql.indexOf(`DO $${tag}$`);
  const fine = sql.indexOf(`END $${tag}$;`, inizio);
  if (inizio < 0 || fine < 0) throw new Error(`il blocco ${tag} non è in ${file}`);
  return sql.slice(inizio, fine + `END $${tag}$;`.length);
}

const azienda = "10000000-0000-4000-8000-000000000001";
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.waitReady;
  // Le sole colonne che `iva_pro_rata` legge, non una di più.
  await db.exec(`create table fiscalita_impostazioni_iva(
    company_id uuid, anno integer,
    pro_rata_percentuale numeric(5,2), pro_rata_definitivo_percentuale numeric(5,2),
    primary key (company_id, anno))`);
  await db.exec(funzione(PRORATA, "iva_pro_rata"));
}, 60000);

const prorata = async (anno: number) =>
  (await db.query<{ r: { percentuale: number | null; fonte: string | null; definitiva_anno: number | null; proposta_anno_precedente: number | null } }>(
    "select iva_pro_rata($1, $2) as r", [azienda, anno])).rows[0].r;

const scrivi = (anno: number, provvisoria: number | null, definitiva: number | null) =>
  db.query(
    `insert into fiscalita_impostazioni_iva values ($1, $2, $3, $4)
       on conflict (company_id, anno) do update
          set pro_rata_percentuale = $3, pro_rata_definitivo_percentuale = $4`,
    [azienda, anno, provvisoria, definitiva]);

describe("Quale percentuale si applica, e da dove viene", () => {
  it("nessuna riga, nessun pro-rata: non si inventa una percentuale", async () => {
    const p = await prorata(2030);
    expect(p.percentuale).toBeNull();
    expect(p.fonte).toBeNull();
  });

  it("la provvisoria scritta sull'anno è quella che si applica", async () => {
    await scrivi(2026, 70, null);
    const p = await prorata(2026);
    expect(Number(p.percentuale)).toBe(70);
    expect(p.fonte).toBe("anno");
  });

  it("se l'anno non ha una provvisoria, si applica la definitiva dell'anno prima (art. 19 c. 5, secondo periodo)", async () => {
    await scrivi(2024, null, 65);
    await scrivi(2025, null, null);
    const p = await prorata(2025);
    expect(Number(p.percentuale)).toBe(65);
    expect(p.fonte).toBe("definitiva_anno_precedente");
    expect(Number(p.proposta_anno_precedente)).toBe(65);
  });

  it("la provvisoria dell'anno vince sulla proposta dell'anno prima", async () => {
    await scrivi(2024, null, 65);
    await scrivi(2025, 70, null);
    const p = await prorata(2025);
    expect(Number(p.percentuale)).toBe(70);
    expect(p.fonte).toBe("anno");
    // La proposta si vede comunque: serve a chi guarda la pagina.
    expect(Number(p.proposta_anno_precedente)).toBe(65);
  });

  it("la definitiva dell'anno NON entra nelle liquidazioni di quell'anno", async () => {
    // Solo la definitiva del 2027, nessuna provvisoria: nel 2027 non si applica
    // niente. Serve all'anno dopo e al conguaglio, non a sé stessa.
    await scrivi(2026, null, null);
    await scrivi(2027, null, 80);
    const p = await prorata(2027);
    expect(p.percentuale).toBeNull();
    expect(Number(p.definitiva_anno)).toBe(80);
  });

  it("una percentuale a zero è una scelta, non un campo vuoto", async () => {
    await scrivi(2028, 0, null);
    const p = await prorata(2028);
    expect(Number(p.percentuale)).toBe(0);
    expect(p.fonte).toBe("anno");
  });
});

describe("Il pro-rata si applica a tutta l'IVA degli acquisti", () => {
  const sostituzione = blocco(PRORATA, "righi");

  it("la base è il VP5 intero: nessuna quota promiscua, nessuna afferenza", () => {
    // Il calcolo vero, nel testo della sostituzione che la migrazione esegue.
    expect(sostituzione).toContain("vp5 := round(vp5 * v_prorata_pct / 100, 2);");
    // Se qualcuno reintroducesse le quote per afferenza, questi nomi tornerebbero.
    expect(sostituzione).not.toContain("vp5_promiscuo");
    expect(sostituzione).not.toContain("afferenza");
  });

  it("la percentuale la decide `iva_pro_rata`, non più il campo grezzo", () => {
    expect(sostituzione).toContain("v_prorata := public.iva_pro_rata(p_company, p_anno);");
    const dopo = sostituzione.slice(sostituzione.indexOf("n := d;"));
    expect(dopo).not.toContain("imp.pro_rata_percentuale");
  });

  it("l'avviso dice che la percentuale vale su tutta l'IVA degli acquisti", () => {
    expect(sostituzione).toContain("si applica a tutta l''''IVA degli acquisti del periodo");
  });

  it("quando la percentuale arriva dall'anno prima, l'avviso lo dice e nomina il conguaglio", () => {
    expect(sostituzione).toContain("definitiva_anno_precedente");
    expect(sostituzione).toContain("applicata in via provvisoria: il conguaglio si fa nella dichiarazione annuale");
  });

  it("coi totali da registro il pro-rata non si riapplica: lo ha già incluso chi li ha scritti", () => {
    expect(sostituzione).toContain("IF NOT v_totali_registro AND v_prorata_pct IS NOT NULL THEN");
  });
});

describe("L'ordine: prima l'indetraibilità per oggetto, poi il pro-rata", () => {
  // Non c'è una circolare dedicata all'ordine: c'è la meccanica del modello IVA
  // approvato con provvedimento del Direttore dell'Agenzia — rigo VF21 (dell'acquisto
  // parzialmente detraibile entra in dichiarazione la sola quota indetraibile), rigo
  // VF27 (totale dell'IVA sugli acquisti imponibili, cioè la sola quota detraibile) e
  // rigo VF37, dove la percentuale di pro-rata moltiplica VF27. Risultato: il prodotto
  // delle due percentuali.
  //
  // Nel motore questo è già vero e NON è stato cambiato: `liquidazione_iva_periodo`
  // applica `detraibilita_percentuale` quando costruisce il VP5, e il pro-rata
  // moltiplica il VP5 così ottenuto. Misurato dal vivo su Edilizia Scavolo, in una
  // transazione annullata: un acquisto con IVA 100,00 e detraibilità al 40% muove il
  // VP5 di +40,00, e il pro-rata al 60% su quello dà 24,00 — non 36,00 né 60,00.
  it("il motore toglie l'indetraibilità per oggetto quando costruisce il VP5", () => {
    // L'ordine è fissato qui dal 30/01/2029: `acq_tutte` porta la quota detraibile
    // della riga, non l'imposta lorda, e il VP5 nasce da lì.
    const motore = migrazione("20290130100000_iva_detraibilita_per_fattura");
    expect(motore).toContain(
      "SELECT aliquota, imponibile, round(imposta * detraibile_pct / 100, 2) AS imposta FROM acq_righe",
    );
    // Vale anche per il reverse charge, che è un acquisto come gli altri.
    expect(motore).toContain("SELECT aliquota, 0::numeric, round(imposta * detraibile_pct / 100, 2) FROM rc");
  });

  it("il pro-rata moltiplica quel VP5, non l'imposta lorda", () => {
    const sostituzione = blocco(PRORATA, "righi");
    // `vp5` qui è già netto dell'indetraibilità: viene da `lipe.vp5` del motore.
    expect(sostituzione).toContain("vp5 := round(vp5 * v_prorata_pct / 100, 2);");
    expect(sostituzione).not.toContain("iva_lorda");
  });

  it("40% di detraibilità e 60% di pro-rata fanno 24%, e il conto è questo", () => {
    // Il conto che il motore esegue in due passi, scritto in uno: serve a fissare il
    // numero, perché «24» è la risposta e «36» o «60» sarebbero due modi di sbagliare.
    const imposta = 100;
    const dopoOggetto = Math.round(imposta * 40 / 100 * 100) / 100;
    const dopoProRata = Math.round(dopoOggetto * 60 / 100 * 100) / 100;
    expect(dopoOggetto).toBe(40);
    expect(dopoProRata).toBe(24);
  });
});

describe("Il conguaglio di fine anno", () => {
  const corpo = funzione(PRORATA, "iva_pro_rata_conguaglio");

  it("somma periodo per periodo, perché è così che l'arrotondamento è andato", () => {
    expect(corpo).toContain("v_detratto := v_detratto + round(coalesce((b #>> '{lipe,vp5}')::numeric, 0)");
  });

  it("senza la definitiva dell'anno non si dichiara calcolabile, e dice cosa manca", () => {
    expect(corpo).toContain("Indica la percentuale di pro-rata definitiva dell''anno");
  });

  it("un'azienda senza pro-rata non ha un conguaglio da fare", () => {
    expect(corpo).toContain("non applica il pro-rata in questo anno: nessun conguaglio");
  });

  it("dice dove va il numero, e che non è la rettifica dell'art. 19-bis2", () => {
    expect(corpo).toContain("dichiarazione IVA annuale (righi VF34 e VF37)");
    expect(corpo).toContain("Non è la rettifica della detrazione dell''art. 19-bis2 c. 4");
  });

  it("è chiusa al solo chi può scrivere la contabilità", () => {
    expect(corpo).toContain("security definer");
    expect(corpo).toContain("user_can_write_accountant_company");
  });
});
