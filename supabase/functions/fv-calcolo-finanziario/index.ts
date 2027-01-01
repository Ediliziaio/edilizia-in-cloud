import { potenzaBatterieFv } from "../_shared/fvSimulazioneEnergetica.ts";
/**
 * Edge Function: fv-calcolo-finanziario (§14-26, §37.1)
 *
 * Cuore del modulo. Calcola tutto lo scenario finanziario di un progetto FV:
 * produzione → autoconsumo → incentivi → cassa cumulata 25 anni → NPV/IRR/payback
 * + sensitivity ±15% + what-if (auto elettrica + pompa calore) + confronti BTP/deposito.
 *
 * Body:
 *   { progetto_id, scenario_finanziamento?, prestito_durata?, prestito_taeg? }
 *
 * Output: oggetto FinancialScenario completo, salvato in fv_calcolo_finanziario
 * e denormalizzato sui campi flat di fv_progetti.
 *
 * Pattern: tutta la logica matematica è duplicata in /src/lib/fotovoltaico/
 * (per UI live preview) e qui (per server-side authoritativeness).
 * In W2 considereremo di estrarre in libreria condivisa via import map.
 */

import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import { calcolaEnergyFlows } from "../_shared/fvCalcoli.ts";
import { problemiConsumiFv, leggiAnalisiConsumi, profiloOrarioDaCodice } from "../_shared/fvBollette.ts";
import { contributoRedditoEnergetico, detrazioneCasaFv } from "../_shared/fvDetrazione.ts";
import { resaMappaFv } from "../_shared/fvMappa.ts";
import { flussiAnnoOrarioFv, type BilancioOrarioFv } from "../_shared/fvSimulazioneEnergetica.ts";
import { clientDelChiamante, richiediRigaVisibile } from "../_shared/permessoChiamante.ts";

interface Payload {
  progetto_id: string;
  versione_attesa?: string;
  scenario_finanziamento?: "cash" | "prestito" | "leasing" | "cessione";
  prestito_durata_anni?: number;
  prestito_taeg?: number;
  reddito_annuo?: number;
  // override sensitivity / what-if
  prezzo_energia_delta_pct?: number;
  scenario_auto_elettrica?: boolean;
  scenario_pompa_calore?: boolean;
}

interface ParametroDb { chiave: string; valore: number }

const ORIZZONTE_DEFAULT = 25;

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return errorResponse("Method not allowed", 405, corsHeaders);

  // deno-lint-ignore no-explicit-any
  let supabaseAdmin: any = null;
  let userId: string | null = null;

  try {
    const auth = await requireAuth(req, corsHeaders);
    userId = auth.userId;
    supabaseAdmin = auth.supabaseAdmin;

    const p = (await req.json()) as Payload;
    if (!p.progetto_id) return errorResponse("progetto_id mancante", 400, corsHeaders);

    // ── 1. Carica progetto + parametri + profilo + incentivi catalogo ─────
    const [progettoRes, paramsRes, catalogoRes, componentiRes, manodoperaRes, serviziRes] = await Promise.all([
      supabaseAdmin.from("fv_progetti").select("*").eq("id", p.progetto_id).maybeSingle(),
      supabaseAdmin.from("fv_parametri_calcolo").select("chiave, valore"),
      supabaseAdmin.from("fv_incentivi_catalogo").select("*").eq("attivo", true),
      supabaseAdmin.from("fv_componenti_progetto").select("*").eq("progetto_id", p.progetto_id),
      supabaseAdmin.from("fv_manodopera_progetto").select("*").eq("progetto_id", p.progetto_id),
      supabaseAdmin.from("fv_servizi_progetto").select("*").eq("progetto_id", p.progetto_id),
    ]);

    if (progettoRes.error || !progettoRes.data) {
      return errorResponse("Progetto non trovato", 404, corsHeaders);
    }
    const prog = progettoRes.data;

    // ── SICUREZZA (IDOR): il progetto è caricato via service-role (bypassa RLS),
    // quindi qui ripristiniamo il confine tenant a livello applicativo. Senza
    // questo controllo un utente autenticato potrebbe leggere margini/costi e
    // ANCHE eseguire UPDATE/INSERT (sotto) su progetti di altre aziende.
    // FAIL-CLOSED: requireCompanyAccess lancia un Response 403 (gestito dal
    // catch in fondo) se la company dell'utente è nulla o ≠ prog.company_id.
    // Eccezioni gestite dall'helper: super_admin e multi_company_access.
    await requireCompanyAccess(supabaseAdmin, userId, prog.company_id, corsHeaders);
    await richiediRigaVisibile(clientDelChiamante(req, prog.company_id), "fv_progetti", prog.id, "Progetto non trovato", corsHeaders);

    if (p.versione_attesa && p.versione_attesa !== prog.updated_at) {
      return errorResponse("Il preventivo è cambiato altrove. Ricarica la bozza prima del calcolo.", 409, corsHeaders);
    }

    // Regole di scontistica attive della company, per il clamp server-side
    // dello sconto commerciale. Caricate QUI (non nella Promise.all iniziale)
    // perché company_id è noto solo dopo il fetch del progetto.
    const { data: discountRulesData } = await supabaseAdmin
      .from("discount_rules")
      .select("*")
      .eq("company_id", prog.company_id)
      .eq("is_active", true);
    const discountRules = (discountRulesData ?? []) as Array<{
      scope: string;
      tipo_lavoro: string | null;
      importo_min: number | null;
      importo_max: number | null;
      sconto_max_pct: number | null;
      margine_min_pct: number | null;
    }>;

    const params = (paramsRes.data ?? []) as ParametroDb[];
    const par = (k: string, def: number): number => params.find((x) => x.chiave === k)?.valore ?? def;
    const catalogo = catalogoRes.data ?? [];

    // ── 2. Calcoli base ────────────────────────────────────────────────────

    if (!prog.potenza_kwp || !prog.ore_sole_annue || !prog.consumo_annuo_kwh) {
      return errorResponse("Il preventivo è incompleto: servono i consumi annui (fase Consumi), la potenza e le ore di sole (fase Impianto).", 400, corsHeaders);
    }

    // Costi totali dal sommatorio componenti + manodopera + servizi
    const componenti = componentiRes.data ?? [];
    const manodopera = manodoperaRes.data ?? [];
    const servizi = serviziRes.data ?? [];
    const costo_componenti_netto = componenti.reduce((s: number, c: { quantita: number; prezzo_unitario_netto: number }) => s + c.quantita * c.prezzo_unitario_netto, 0);
    const costo_componenti_vendita = componenti.reduce((s: number, c: { quantita: number; prezzo_unitario_vendita: number }) => s + c.quantita * c.prezzo_unitario_vendita, 0);
    const costo_manodopera_netto = manodopera.reduce((s: number, m: { ore: number; tariffa_oraria_netta: number }) => s + m.ore * m.tariffa_oraria_netta, 0);
    const costo_manodopera_vendita = manodopera.reduce((s: number, m: { ore: number; tariffa_oraria_vendita: number }) => s + m.ore * m.tariffa_oraria_vendita, 0);
    const costo_servizi_netto = servizi.reduce((s: number, x: { prezzo_netto: number; quantita: number }) => s + (x.prezzo_netto * x.quantita), 0);
    const costo_servizi_vendita = servizi.reduce((s: number, x: { prezzo_vendita: number; quantita: number }) => s + (x.prezzo_vendita * x.quantita), 0);

    const costo_totale_netto = costo_componenti_netto + costo_manodopera_netto + costo_servizi_netto;
    const prezzo_pieno_netto = costo_componenti_vendita + costo_manodopera_vendita + costo_servizi_vendita;

    // Costi d'acquisto mancanti: un componente senza costo (listino senza prezzi,
    // kit, prezzo a corpo) o una riga venduta senza costo. Il margine allora non
    // si conosce e resta vuoto: prima il costo si stimava al 75% del prezzo, e
    // usciva un margine del 25% che non esisteva.
    const senzaCosto = (vendita: unknown, netto: unknown) => Number(vendita) > 0 && !(Number(netto) > 0);
    const costi_incompleti =
      costo_totale_netto <= 0 ||
      componenti.some((c: Record<string, unknown>) => Number(c.quantita) > 0 && !(Number(c.prezzo_unitario_netto) > 0)) ||
      manodopera.some((m: Record<string, unknown>) => senzaCosto(m.tariffa_oraria_vendita, m.tariffa_oraria_netta)) ||
      servizi.some((x: Record<string, unknown>) => senzaCosto(x.prezzo_vendita, x.prezzo_netto));

    // ── 2a. Prezzo di vendita LIBERO a corpo (config manuale, stile Reonic) ──
    // Se il commerciale ha scritto un prezzo a mano (imponibile), QUELLO prende il
    // posto della somma delle righe o del prezzo del kit; lo sconto si toglie da lì
    // (dal 23/12/2026: prima con un prezzo a mano lo sconto era ignorato). Le righe
    // componenti/manodopera/servizi restano per il dettaglio tecnico e il COSTO.
    const prezzoManuale = Number((prog as { prezzo_vendita_manuale?: number | null }).prezzo_vendita_manuale ?? 0);
    const usaPrezzoManuale = Number.isFinite(prezzoManuale) && prezzoManuale > 0;
    const prezzo_base_netto = usaPrezzoManuale ? round2(prezzoManuale) : prezzo_pieno_netto;

    // ── 2b. Sconto commerciale (fv_progetti.sconto_tipo/sconto_valore) ─────
    // Clamp server-side sulle discount_rules — mirror semplificato di
    // evaluateDiscountRules client (src/lib/serramenti/discountRules.ts):
    //  - fascia importo valutata sul prezzo netto prima dello sconto
    //  - tipo_lavoro 'fotovoltaico' oppure regola senza tipo
    //  - solo scope 'globale' (per_commerciale/per_cliente_cat ignorati qui)
    //  - sconto max = quello della regola PIÙ RESTRITTIVA fra le matching (come
    //    compute_max_discount, sconto_max_azienda e discountRules.ts: col MASSIMO,
    //    fino al 06/10/2026, con due regole da 5% e 12% passava il 12%); fallback
    //    10% se nessuna regola
    //  - margine_min_pct: lo sconto non può portare il margine sotto il minimo
    const FALLBACK_SCONTO_PCT = 10;
    const scontoTipo = (prog.sconto_tipo as string | null) ?? null;
    const scontoValore = Number(prog.sconto_valore ?? 0);
    const sconto_eur_richiesto = scontoValore > 0
      ? (scontoTipo === "pct"
        ? prezzo_base_netto * (scontoValore / 100)
        : scontoValore)
      : 0;

    const regoleMatch = discountRules.filter((r) => {
      if (r.scope !== "globale") return false;
      const tipo = (r.tipo_lavoro ?? "").trim().toLowerCase();
      if (tipo && tipo !== "fotovoltaico") return false;
      const imMin = Number(r.importo_min ?? 0);
      const imMax = r.importo_max == null ? Infinity : Number(r.importo_max);
      return prezzo_base_netto >= imMin && prezzo_base_netto <= imMax;
    });
    const scontoMaxPct = regoleMatch.length > 0
      ? Math.min(...regoleMatch.map((r) => Number(r.sconto_max_pct ?? 0)))
      : FALLBACK_SCONTO_PCT;
    const margineMinPct = regoleMatch.length > 0
      ? Math.max(...regoleMatch.map((r) => Number(r.margine_min_pct ?? 0)))
      : 0;
    const capRegoleEur = prezzo_base_netto * (scontoMaxPct / 100);
    // Vincolo margine minimo: (P − s − C) / (P − s) ≥ m  →  s ≤ P − C/(1−m).
    // Senza costi veri il vincolo di margine non si può verificare: vale solo il
    // massimo delle regole (prima si calcolava su un costo inventato).
    const capMargineEur = costi_incompleti
      ? capRegoleEur
      : margineMinPct < 100
        ? Math.max(0, prezzo_base_netto - costo_totale_netto / (1 - margineMinPct / 100))
        : 0;
    const scontoCapEur = Math.max(0, Math.min(capRegoleEur, capMargineEur));
    const sconto_eur_applicato = round2(Math.min(sconto_eur_richiesto, scontoCapEur));
    const sconto_limitato = sconto_eur_richiesto > sconto_eur_applicato + 0.005;

    // TUTTE le metriche a valle (IVA inclusa, margine, incentivi, NPV/IRR/
    // payback/rata) usano il prezzo SCONTATO.
    const prezzo_vendita_netto = round2(prezzo_base_netto - sconto_eur_applicato);
    // L'aliquota è una frazione (0.10). Un valore salvato in percentuale (10)
    // avrebbe dato un prezzo IVA inclusa 11 volte quello vero: si riporta a
    // frazione (05/10/2026; oggi tutti i progetti hanno 0.10).
    const ivaSalvata = Number(prog.iva_aliquota ?? 0.10);
    const iva_aliquota = ivaSalvata > 1 ? ivaSalvata / 100 : ivaSalvata;
    const prezzo_vendita_iva_inclusa = prezzo_vendita_netto * (1 + iva_aliquota);
    const margine_eur = prezzo_vendita_netto - costo_totale_netto;
    const margine_pct = prezzo_vendita_netto > 0 ? margine_eur / prezzo_vendita_netto : 0;

    // ── 3. Produzione anno 1 ──────────────────────────────────────────────
    // Con ottimizzatori di potenza il PR migliora (~+3%): il wizard lo pubblicizza
    // ("PR +3%") ma prima il valore non veniva mai applicato (PR fisso a 0.85).
    const PR = prog.con_ottimizzatori
      ? par("performance_ratio_premium", 0.88)
      : par("performance_ratio_default", 0.85);
    const perdite =
      par("perdita_temperatura_pct", 0.04) +
      par("perdita_mismatch_pct", 0.02) +
      par("perdita_sporcamento_pct", 0.03) +
      par("perdita_inverter_pct", 0.02);
    const eff_netta = Math.max(0, 1 - perdite);
    // Ombreggiamento da ostacoli VICINI (alberi/edifici adiacenti), frazione 0..1.
    // L'orizzonte lontano è già in H(i)_y (PVGIS/Solar). Default 0 = nessun impatto.
    // Clamp a [0, 0.6] per robustezza contro valori fuori scala.
    const perdita_ombra = Math.min(0.6, Math.max(0, prog.perdita_ombreggiamento_pct ?? 0));
    const produzione_anno_1 =
      prog.potenza_kwp * (resaMappaFv(prog.layout_overlay)?.ore??prog.ore_sole_annue) * PR * eff_netta * (1 - perdita_ombra);

    // ── 4. Autoconsumo ────────────────────────────────────────────────────
    // Un conto solo, ora per ora: con l'analisi completa il profilo è quello dell'analisi, senza è quello
    // scelto nei Consumi. Prima senza analisi si usava una quota fissa, e lo stesso impianto rientrava in
    // 5 anni invece di 7 (23/12/2026).
    const analisiConsumi=leggiAnalisiConsumi(prog.analisi_consumi);
    const problemiConsumi=problemiConsumiFv(prog.analisi_consumi,prog.consumo_annuo_kwh,prog.costo_kwh_attuale);if(problemiConsumi.length)return errorResponse(problemiConsumi[0],400,corsHeaders);
    if(prog.analisi_consumi!=null&&!analisiConsumi)return errorResponse("Verifica i dati e il profilo dei consumi prima del calcolo.",400,corsHeaders);
    const resaOraria = resaMappaFv(prog.layout_overlay);
    const potenzaAccumuloKw = prog.con_accumulo ? potenzaBatterieFv(componenti) : undefined;
    const bilancioOrario:BilancioOrarioFv={potenzaAccumuloKw,profilo:analisiConsumi?.profilo??profiloOrarioDaCodice(prog.profilo_consumo),capacitaAccumulo:prog.con_accumulo?prog.capacita_accumulo_kwh??0:0,profiloSolare:resaOraria?.profiloSolare,pesiProduzioneMensili:resaOraria?.pesiMensili};
    const flussiOrari=calcolaEnergyFlows({potenzaAccumuloKw,analisi_consumi:analisiConsumi,profilo_orario:bilancioOrario.profilo,layout_overlay:prog.layout_overlay,potenza_kwp:prog.potenza_kwp,produzione_kwh:produzione_anno_1,has_accumulo:prog.con_accumulo,capacita_accumulo_kwh:prog.capacita_accumulo_kwh??0,consumo_annuo_kwh:prog.consumo_annuo_kwh});
    const autoconsumo_pct = flussiOrari.autoconsumo_pct;
    const energia_autoconsumata = Math.min(produzione_anno_1 * autoconsumo_pct, flussiOrari.consumo_simulato_kwh ?? prog.consumo_annuo_kwh);
    const energia_immessa = flussiOrari.ceduto_rete_kwh;
    const prezzo_kwh_attuale = prog.costo_kwh_attuale ?? par("costo_kwh_default_residenziale", 0.32);
    const casa = detrazioneCasaFv(prog);
    // Con il Reddito Energetico l'energia non consumata va al GSE (DM 8/8/2023, art. 5): nessun ricavo.
    const contributo_re = catalogo.some((x: { codice: string }) => x.codice === "REDDITO_ENERGETICO")
      ? contributoRedditoEnergetico(prog, prezzo_vendita_iva_inclusa)
      : 0;
    const prezzo_rid = contributo_re > 0 ? 0 : analisiConsumi?.prezzoImmissione ?? par("prezzo_rid_eur_kwh", 0.10);
    const risparmio_bolletta = energia_autoconsumata * prezzo_kwh_attuale;
    const ricavi_rid = energia_immessa * prezzo_rid;

    // ── 5. Selezione incentivi ────────────────────────────────────────────
    const incentivi = selezionaIncentivi({
      contributo_re,
      detrazione_casa: casa,
      archetipo: prog.archetipo,
      prima_casa: prog.prima_casa ?? false,
      costo_totale: prezzo_vendita_iva_inclusa,
      iva_aliquota_default: 0.22,
      // F9: aliquota IVA EFFETTIVAMENTE applicata al prezzo (default 10% agevolata).
      // Serve per derivare il netto in modo coerente (vedi IVA_10 sotto), invece
      // di dividere a tappeto per 1.22 mentre il prezzo è già IVA@10%.
      iva_aliquota_applicata: iva_aliquota,
      prezzo_vendita_netto,
      energia_immessa_anno_kwh: energia_immessa,
      prezzo_rid_kwh: prezzo_rid,
      durata_simulazione_anni: ORIZZONTE_DEFAULT,
      popolazione_comune: prog.popolazione_comune,
    }, catalogo);

    // Trova detrazione applicata
    const detrazione_app = incentivi.find((i: { codice: string }) => i.codice === "DETR_50_PRIMA" || i.codice === "DETR_36_SECONDA");
    const detrazione_totale = detrazione_app?.importo_eur ?? 0;
    const detrazione_anno_eur = detrazione_totale / 10;

    // ── 6. Cassa cumulata 25 anni ─────────────────────────────────────────
    const inflazione = par("inflazione_energia_annua", 0.025);
    const degradazione = par("degradazione_annua_pannelli", 0.005);
    const manutenzione = prog.potenza_kwp * par("costo_manutenzione_eur_per_kwp_anno", 8);
    // La sostituzione costa come l'inverter di questo impianto; se il prezzo non c'è (kit, prezzo a corpo),
    // 1.500 € fino a 6 kWp e in proporzione oltre. Prima erano 1.500 € anche per un impianto da 100 kWp.
    const prezzoInverter = componenti
      .filter((c: { categoria?: string | null }) => c.categoria === "inverter")
      .reduce((s: number, c: { quantita: number; prezzo_unitario_vendita: number }) => s + (Number(c.quantita) || 0) * (Number(c.prezzo_unitario_vendita) || 0), 0);
    const sostInverter = prezzoInverter > 0
      ? round2(prezzoInverter)
      : round2(par("costo_sostituzione_inverter_eur", 1500) * Math.max(1, Number(prog.potenza_kwp) / 6));
    // Il contributo a fondo perduto riduce la spesa del cliente: prima si mostrava ma non entrava nel rientro.
    const investimento_cliente = Math.max(0, round2(prezzo_vendita_iva_inclusa - contributo_re));
    const tassoNpv = par("tasso_sconto_npv", 0.04);

    const cassa = calcolaCassaCumulata({
      bilancio_orario: bilancioOrario,
      investimento_iniziale: investimento_cliente,
      produzione_anno_1_kwh: produzione_anno_1,
      autoconsumo_pct,
      // F6: cap autoconsumo al consumo annuo (qui `autoconsumo_pct` è la quota
      // GREZZA da profilo, non quella già limitata: senza cap il cashflow
      // sovrastimerebbe il risparmio bolletta su impianti sovradimensionati).
      consumo_annuo_kwh: prog.consumo_annuo_kwh,
      costo_kwh_attuale: prezzo_kwh_attuale,
      prezzo_rid_kwh: prezzo_rid,
      detrazione_annua_eur: detrazione_anno_eur,
      durata_detrazione_anni: 10,
      inflazione_energia_pct: inflazione,
      degradazione_pannelli_pct: degradazione,
      costo_manutenzione_anno_eur: manutenzione,
      costo_sostituzione_inverter_eur: sostInverter,
      anno_sostituzione_inverter: 12,
      orizzonte_anni: ORIZZONTE_DEFAULT,
    });
    const payback = calcolaPayback(cassa);
    const npv = calcolaNPV(cassa, tassoNpv);
    const irr = calcolaIRR(cassa);
    const risparmio_totale_25 = cassa.reduce((s, f) => s + (f.flusso > 0 ? f.flusso : 0), 0);

    // ── 7. Capienza IRPEF ─────────────────────────────────────────────────
    const reddito = p.reddito_annuo ?? prog.reddito_annuo_dichiarato ?? 0;
    // Stessa aliquota della detrazione applicata sopra (50% prima casa, 36% le altre): è
    // `prima_casa` a deciderla. Prima contava anche l'archetipo «privato_prima», quello di
    // serie: su una seconda casa (Fase 2) la capienza si verificava con il 50% e non con il 36%.
    // Dove la detrazione non spetta (azienda, capannone…) non c'è nessuna capienza da verificare.
    const aliquota_detrazione = !casa ? null : prog.prima_casa ? 0.5 : 0.36;
    const capienza = aliquota_detrazione === null ? { capienza_ok: null, recupero_pct: null, warning: null } : verificaCapienzaIrpef({
      costo_lavoro_eur: prezzo_vendita_iva_inclusa,
      aliquota_detrazione,
      reddito_annuo_lordo: reddito,
    });

    // ── 8. Sensitivity ±15% prezzo energia ────────────────────────────────
    const sens_minus15 = applicaSensitivity({
      base: cassa, delta: -0.15,
      input: { autoconsumo_pct, prezzo_kwh_base: prezzo_kwh_attuale, produzione_anno_1, ricavi_rid_anno_1: ricavi_rid, detrazione_anno_eur, manutenzione, inflazione, degradazione, sostInverter, investimento: investimento_cliente, prezzo_rid, tassoNpv, consumo_annuo_kwh: prog.consumo_annuo_kwh, bilancio_orario:bilancioOrario },
    });
    const sens_plus15 = applicaSensitivity({
      base: cassa, delta: +0.15,
      input: { autoconsumo_pct, prezzo_kwh_base: prezzo_kwh_attuale, produzione_anno_1, ricavi_rid_anno_1: ricavi_rid, detrazione_anno_eur, manutenzione, inflazione, degradazione, sostInverter, investimento: investimento_cliente, prezzo_rid, tassoNpv, consumo_annuo_kwh: prog.consumo_annuo_kwh, bilancio_orario:bilancioOrario },
    });

    // ── 9. What-if scenari ────────────────────────────────────────────────
    // consumo_extra_kwh: EV ≈ +3000 kWh/anno, PdC ≈ +4000 kWh/anno → alzano il
    // cap autoconsumo coerentemente col delta_autoconsumo (vedi simulaScenario).
    const scenarioEv = simulaScenario({ delta_autoconsumo: 0.20, consumo_extra_kwh: 3000, autoconsumo_base: autoconsumo_pct, base_input: { investimento: investimento_cliente, produzione_anno_1, prezzo_kwh_base: prezzo_kwh_attuale, prezzo_rid, detrazione_anno_eur, inflazione, degradazione, manutenzione, sostInverter, tassoNpv, consumo_annuo_kwh: prog.consumo_annuo_kwh, bilancio_orario:bilancioOrario } });
    const scenarioPdC = simulaScenario({ delta_autoconsumo: 0.30, risparmio_extra_annuo: 800, consumo_extra_kwh: 4000, autoconsumo_base: autoconsumo_pct, base_input: { investimento: investimento_cliente, produzione_anno_1, prezzo_kwh_base: prezzo_kwh_attuale, prezzo_rid, detrazione_anno_eur, inflazione, degradazione, manutenzione, sostInverter, tassoNpv, consumo_annuo_kwh: prog.consumo_annuo_kwh, bilancio_orario:bilancioOrario } });

    // ── 10. Confronti alternative ─────────────────────────────────────────
    const tassoBtp = par("tasso_btp_25anni", 0.038);
    const tassoDeposito = par("tasso_deposito_vincolato", 0.025);
    // Montante FV omogeneo al confronto finanziario: quanto resta in tasca a 25 anni
    // partendo dallo stesso capitale = somma dei flussi netti = cumulato_finale + investimento.
    // (Prima era `investimento + risparmi` → il capitale veniva contato DUE volte, gonfiando
    // il vantaggio FV di un intero investimento.)
    const cumulato_finale = cassa[cassa.length - 1]?.cumulato ?? 0;
    const fv_montante = cumulato_finale + investimento_cliente;
    // Alternative al NETTO dell'imposta sul rendimento (solo sul guadagno, non sul capitale):
    // BTP/titoli di Stato 12.5%, conto deposito 26%.
    const tassaBtp = par("tassa_rendita_btp", 0.125);
    const tassaDeposito = par("tassa_rendita_deposito", 0.26);
    const btp_lordo = investimento_cliente * Math.pow(1 + tassoBtp, ORIZZONTE_DEFAULT);
    const deposito_lordo = investimento_cliente * Math.pow(1 + tassoDeposito, ORIZZONTE_DEFAULT);
    const btp_montante = investimento_cliente + (btp_lordo - investimento_cliente) * (1 - tassaBtp);
    const deposito_montante = investimento_cliente + (deposito_lordo - investimento_cliente) * (1 - tassaDeposito);

    // ── 11. CO2 evitata ───────────────────────────────────────────────────
    const co2Factor = par("co2_factor_kg_per_kwh", 0.319);
    const produzione_25 = cassa.slice(1).reduce((s, f) => s + (f.produzione_kwh ?? 0), 0);
    const co2_evitata = Math.round(produzione_25 * co2Factor);

    // ── 12. Cassa mensile anno 1 ──────────────────────────────────────────
    // F6: stesso cap autoconsumo della cassa annuale, ripartito sui mesi con la
    // stessa distribuzione (cap_mese = consumo_annuo × pct). Senza cap il mese
    // estivo di un impianto sovradimensionato sovrastimerebbe il risparmio.
    const mesiOrari=flussiAnnoOrarioFv(produzione_anno_1,prog.consumo_annuo_kwh,bilancioOrario).mensili;
    const distMensile = mensileDistribution(prog.provincia ?? null);
    const cassa_mese = distMensile.map((pct, i) => {
      const prod_mese = mesiOrari?.[i].produzione??produzione_anno_1 * pct;
      const auto_mese = mesiOrari?.[i].autoconsumo??Math.min(prod_mese * autoconsumo_pct, prog.consumo_annuo_kwh * pct);
      const imm_mese = mesiOrari?.[i].immessa??Math.max(0, prod_mese - auto_mese);
      return {
        mese: i + 1,
        produzione_kwh: round2(prod_mese),
        flusso: round2(auto_mese * prezzo_kwh_attuale + imm_mese * prezzo_rid),
      };
    });

    // ── 13. Compongo risultato ────────────────────────────────────────────
    const risultato = {
      potenza_accumulo_kw: potenzaAccumuloKw ?? null,
      produzione_annua_kwh: round2(produzione_anno_1),
      autoconsumo_pct: round4(autoconsumo_pct),
      // I prezzi dell'energia con cui è stato fatto il calcolo: il confronto varianti e il
      // simulatore del wizard li leggevano da qui, ma la risposta non li dava e ripiegavano
      // su 0,32 e 0,10 per qualunque cliente.
      costo_kwh_attuale: prezzo_kwh_attuale,
      prezzo_rid_eur_kwh: prezzo_rid,
      energia_autoconsumata_kwh: round2(energia_autoconsumata),
      energia_immessa_rete_kwh: round2(energia_immessa),
      risparmio_bolletta_eur: round2(risparmio_bolletta),
      ricavi_rid_eur: round2(ricavi_rid),
      detrazione_anno_eur: round2(detrazione_anno_eur),
      contributo_eur: contributo_re,
      costo_sostituzione_inverter_eur: sostInverter,
      cassa_anno_per_anno: cassa,
      cassa_mese_anno1: cassa_mese,
      payback_anni: payback,
      npv_25_anni: round2(npv),
      irr_pct: irr,
      risparmio_totale_25_anni: round2(risparmio_totale_25),
      capienza_irpef_ok: capienza.capienza_ok,
      capienza_irpef_recuperabile_pct: capienza.recupero_pct,
      capienza_irpef_warning: capienza.warning,
      sensitivity_minus15: sens_minus15,
      sensitivity_plus15: sens_plus15,
      scenario_auto_elettrica: scenarioEv,
      scenario_pompa_calore: scenarioPdC,
      confronto_btp_25anni: { tasso: tassoBtp, montante: round2(btp_montante), delta_vs_fv: round2(fv_montante - btp_montante) },
      confronto_deposito_25anni: { tasso: tassoDeposito, montante: round2(deposito_montante), delta_vs_fv: round2(fv_montante - deposito_montante) },
      incentivi,
      co2_evitata_25_anni_kg: co2_evitata,
      inflazione_energia_pct: inflazione,
      // metadata
      costi: {
        costo_totale_netto: round2(costo_totale_netto),
        // Prezzo pieno PRE-sconto + sconto effettivamente applicato (clamp
        // server-side) + flag se lo sconto richiesto è stato limitato.
        prezzo_pieno_netto: round2(prezzo_pieno_netto),
        // Da dove parte lo sconto: il prezzo scritto a mano, se c'è, altrimenti il listino.
        prezzo_base_netto: round2(prezzo_base_netto),
        sconto_eur_applicato,
        sconto_limitato,
        prezzo_vendita_netto: round2(prezzo_vendita_netto),
        prezzo_vendita_iva_inclusa: round2(prezzo_vendita_iva_inclusa),
        // null = non disponibile: mancano i costi d'acquisto.
        margine_eur: costi_incompleti ? null : round2(margine_eur),
        margine_pct: costi_incompleti ? null : round4(margine_pct),
        costi_incompleti,
        // Somma dei componenti a prezzo di vendita: 0 = listino senza prezzi.
        costo_componenti_vendita: round2(costo_componenti_vendita),
      },
    };

    // Un preventivo già emesso, firmato o annullato non si riscrive: il suo prezzo, la
    // rata e i risultati sono quelli del documento che il cliente ha in mano (e da
    // cui nasce la commessa). Aprirlo in sola lettura e andare alla Fase 6 rilanciava
    // questo calcolo, che con le regole o i parametri di oggi poteva cambiare il
    // prezzo salvato e cancellare la rata. Non si scrive niente, e si risponde con
    // quello che è salvato (progetto + calcolo attivo): la schermata dice ciò che dice il documento.
    if (["emesso", "firmato", "annullato"].includes(String(prog.stato ?? ""))) {
      const { data: calcoloAttivo, error: errCalcoloAttivo } = await supabaseAdmin
        .from("fv_calcolo_finanziario")
        .select("*")
        .eq("progetto_id", p.progetto_id)
        .eq("attivo", true)
        .maybeSingle();
      if (errCalcoloAttivo) throw errCalcoloAttivo;
      return jsonResponse(
        { ...risultatoSalvato(risultato, prog, calcoloAttivo ?? null, iva_aliquota), sola_lettura: true },
        200,
        corsHeaders,
      );
    }

    // ── 14. Salva calcolo + denormalizza progetto ─────────────────────────
    // Disattivo precedenti. Un errore qui si ferma: con la vecchia riga ancora attiva
    // ce ne sarebbero due, e il PDF (che ne legge una sola) non si genererebbe più.
    const { error: errDisattiva } = await supabaseAdmin
      .from("fv_calcolo_finanziario")
      .update({ attivo: false })
      .eq("progetto_id", p.progetto_id)
      .eq("attivo", true);
    if (errDisattiva) throw errDisattiva;

    const { data: nuovo, error: errSalva } = await supabaseAdmin
      .from("fv_calcolo_finanziario")
      .insert({
        progetto_id: p.progetto_id,
        attivo: true,
        produzione_annua_kwh: produzione_anno_1,
        autoconsumo_pct,
        costo_kwh_attuale: prezzo_kwh_attuale,
        inflazione_energia_pct: inflazione,
        degradazione_pannelli_annua_pct: degradazione,
        performance_ratio: PR,
        prezzo_rid_eur_kwh: prezzo_rid,
        scenario_finanziamento: p.scenario_finanziamento ?? prog.scenario_finanziamento ?? "cash",
        prestito_durata_anni: p.prestito_durata_anni ?? null,
        prestito_taeg: p.prestito_taeg ?? null,
        reddito_annuo: reddito || null,
        aliquota_irpef: aliquota_detrazione,
        energia_autoconsumata_kwh: energia_autoconsumata,
        energia_immessa_rete_kwh: energia_immessa,
        risparmio_bolletta_eur: risparmio_bolletta,
        ricavi_rid_eur: ricavi_rid,
        detrazione_anno_eur: detrazione_anno_eur,
        cassa_anno_per_anno: cassa,
        cassa_mese_anno1: cassa_mese,
        payback_anni: payback,
        npv_25_anni: npv,
        irr_pct: irr,
        risparmio_totale_25_anni: risparmio_totale_25,
        capienza_irpef_ok: capienza.capienza_ok,
        capienza_irpef_recuperabile_pct: capienza.recupero_pct,
        sensitivity_minus15: sens_minus15,
        sensitivity_plus15: sens_plus15,
        scenario_auto_elettrica: scenarioEv,
        scenario_pompa_calore: scenarioPdC,
        confronto_btp_25anni: risultato.confronto_btp_25anni,
        confronto_deposito_25anni: risultato.confronto_deposito_25anni,
        incentivi,
      })
      .select()
      .single();

    if (errSalva) throw errSalva;

    // Denormalizza su progetto
    const { data: salvato, error: errProgetto } = await supabaseAdmin
      .from("fv_progetti")
      .update({
        produzione_annua_kwh: produzione_anno_1,
        autoconsumo_pct,
        costo_totale_netto,
        prezzo_vendita_iva_inclusa,
        margine_eur: costi_incompleti ? null : margine_eur,
        margine_pct: costi_incompleti ? null : margine_pct,
        // Audit sconto: quanto è stato EFFETTIVAMENTE concesso post-clamp.
        sconto_eur_applicato,
        // Prezzo cambiato: la rata salvata era sul prezzo vecchio e il PDF la
        // stamperebbe accanto a quello nuovo. Si toglie e la Fase 6 la rifà.
        ...(Math.abs((Number(prog.prezzo_vendita_iva_inclusa) || 0) - prezzo_vendita_iva_inclusa) >= 1
          ? { finanziamento_rata_eur: null, finanziamento_totale_dovuto_eur: null }
          : {}),
        incentivi_applicati: incentivi,
        capienza_irpef_ok: capienza.capienza_ok,
        capienza_irpef_warning: capienza.warning,
        risparmio_anno1: risparmio_bolletta + ricavi_rid,
        payback_anni: payback,
        npv_25_anni: npv,
        irr_pct: irr,
        co2_evitata_25_anni_kg: co2_evitata,
        ultima_modifica_by: userId,
      })
      .eq("id", p.progetto_id)
      .eq("company_id", prog.company_id)
      .eq("updated_at", prog.updated_at)
      .select("id,updated_at")
      .maybeSingle();
    // Prima l'errore si perdeva: il wizard mostrava il prezzo nuovo e il PDF, che legge
    // il progetto, usciva con quello vecchio.
    if (errProgetto) throw errProgetto;

    if (!salvato) return errorResponse("Il preventivo è cambiato durante il calcolo. Ricarica la bozza.", 409, corsHeaders);
    return jsonResponse({ ...risultato, versione_progetto: { id: salvato.id, updated_at: salvato.updated_at } }, 200, corsHeaders);
  } catch (err) {
    if (err instanceof Response) return err;
    // L'errore di Supabase è un oggetto semplice {message, code…}, non un Error:
    // con String() il wizard avrebbe mostrato «[object Object]».
    const msg = err instanceof Error
      ? err.message
      : typeof err === "object" && err !== null && typeof (err as { message?: unknown }).message === "string"
        ? (err as { message: string }).message
        : String(err);
    console.error("[fv-calcolo-finanziario] ERROR:", msg);
    return errorResponse(msg, 500, corsHeaders);
  }
});

// ─── Funzioni matematiche (copia ridotta da src/lib/fotovoltaico/) ─────────

interface FlussoAnno {
  anno: number;
  flusso: number;
  cumulato: number;
  produzione_kwh?: number;
  risparmio_bolletta_eur?: number;
  ricavi_rid_eur?: number;
  detrazione_eur?: number;
  manutenzione_eur?: number;
  sostituzione_inverter_eur?: number;
}

function calcolaCassaCumulata(input: {
  bilancio_orario?: BilancioOrarioFv;
  investimento_iniziale: number;
  produzione_anno_1_kwh: number;
  autoconsumo_pct: number;
  /** Cap fisico autoconsumo (kWh/anno). Se omesso → nessun cap (storico). */
  consumo_annuo_kwh?: number;
  costo_kwh_attuale: number;
  prezzo_rid_kwh: number;
  detrazione_annua_eur: number;
  durata_detrazione_anni: number;
  inflazione_energia_pct: number;
  degradazione_pannelli_pct: number;
  costo_manutenzione_anno_eur: number;
  costo_sostituzione_inverter_eur: number;
  anno_sostituzione_inverter: number;
  orizzonte_anni: number;
}): FlussoAnno[] {
  const flussi: FlussoAnno[] = [];
  let cumulato = 0;
  for (let anno = 0; anno <= input.orizzonte_anni; anno++) {
    if (anno === 0) {
      cumulato -= input.investimento_iniziale;
      flussi.push({ anno, flusso: round2(-input.investimento_iniziale), cumulato: round2(cumulato), produzione_kwh: 0, risparmio_bolletta_eur: 0, ricavi_rid_eur: 0, detrazione_eur: 0, manutenzione_eur: 0, sostituzione_inverter_eur: 0 });
      continue;
    }
    const prod_n = input.produzione_anno_1_kwh * Math.pow(1 - input.degradazione_pannelli_pct, anno - 1);
    const prezzo_n = input.costo_kwh_attuale * Math.pow(1 + input.inflazione_energia_pct, anno - 1);
    const rid_n = input.prezzo_rid_kwh * Math.pow(1.02, anno - 1);
    // CAP autoconsumo (identico al client finanziaria.ts): non si può
    // auto-consumare più del consumo annuo. Se omesso → nessun cap (storico).
    const orario=input.bilancio_orario&&input.consumo_annuo_kwh!=null?flussiAnnoOrarioFv(prod_n,input.consumo_annuo_kwh,input.bilancio_orario):null;
    const auto = orario?.autoconsumo ?? (input.consumo_annuo_kwh != null
      ? Math.min(prod_n * input.autoconsumo_pct, input.consumo_annuo_kwh)
      : prod_n * input.autoconsumo_pct);
    const imm = orario?.immessa ?? prod_n - auto;
    const risp = auto * prezzo_n;
    const rid = imm * rid_n;
    const det = anno <= input.durata_detrazione_anni ? input.detrazione_annua_eur : 0;
    const inv = anno === input.anno_sostituzione_inverter ? input.costo_sostituzione_inverter_eur : 0;
    const flusso = risp + rid + det - input.costo_manutenzione_anno_eur - inv;
    cumulato += flusso;
    flussi.push({ anno, flusso: round2(flusso), cumulato: round2(cumulato), produzione_kwh: round2(prod_n), risparmio_bolletta_eur: round2(risp), ricavi_rid_eur: round2(rid), detrazione_eur: round2(det), manutenzione_eur: round2(input.costo_manutenzione_anno_eur), sostituzione_inverter_eur: round2(inv) });
  }
  return flussi;
}

function calcolaPayback(cassa: FlussoAnno[]): number | null {
  for (let i = 1; i < cassa.length; i++) {
    if (cassa[i].cumulato >= 0) {
      const prev = cassa[i - 1].cumulato;
      const curr = cassa[i].cumulato;
      if (curr === prev) return cassa[i].anno;
      return Math.round((cassa[i].anno - 1 + (-prev / (curr - prev))) * 10) / 10;
    }
  }
  return null;
}

function calcolaNPV(cassa: FlussoAnno[], tasso: number): number {
  return cassa.reduce((s, x) => s + x.flusso / Math.pow(1 + tasso, x.anno), 0);
}

function calcolaIRR(cassa: FlussoAnno[], guess = 0.1): number | null {
  if (!(cassa[0]?.flusso < 0)) return null; // nessuna spesa iniziale: un rendimento non esiste
  let r = guess;
  for (let i = 0; i < 100; i++) {
    const npv = cassa.reduce((s, x) => s + x.flusso / Math.pow(1 + r, x.anno), 0);
    const dnpv = cassa.reduce((s, x) => s - (x.anno * x.flusso) / Math.pow(1 + r, x.anno + 1), 0);
    if (Math.abs(dnpv) < 1e-10) break;
    const rn = r - npv / dnpv;
    if (Math.abs(rn - r) < 1e-4) {
      if (rn < -0.5 || rn > 1) return null;
      return Math.round(rn * 10000) / 10000;
    }
    r = rn;
  }
  return null;
}

function calcolaIrpefLorda(reddito: number): number {
  if (reddito <= 0) return 0;
  if (reddito <= 28000) return reddito * 0.23;
  if (reddito <= 50000) return 28000 * 0.23 + (reddito - 28000) * 0.35;
  return 28000 * 0.23 + 22000 * 0.35 + (reddito - 50000) * 0.43;
}

function stimaDetrazioniBase(reddito: number): number {
  if (reddito <= 15000) return 1880;
  if (reddito <= 28000) return 1880 + (1910 - 1880) * ((reddito - 15000) / 13000);
  if (reddito <= 50000) return Math.max(0, 1910 * ((50000 - reddito) / 22000));
  return 0;
}

function verificaCapienzaIrpef(input: { costo_lavoro_eur: number; aliquota_detrazione: number; reddito_annuo_lordo: number }): { capienza_ok: boolean; recupero_pct: number; warning: string | null } {
  if (input.reddito_annuo_lordo === 0) {
    return { capienza_ok: false, recupero_pct: 0, warning: "Reddito non dichiarato — verifica capienza con commercialista" };
  }
  const det_totale = input.costo_lavoro_eur * input.aliquota_detrazione;
  const det_annua = det_totale / 10;
  const irpef_lorda = calcolaIrpefLorda(input.reddito_annuo_lordo);
  const det_base = stimaDetrazioniBase(input.reddito_annuo_lordo);
  const irpef_netta = Math.max(0, irpef_lorda - det_base);
  const det_recuperabile = Math.min(det_annua, irpef_netta);
  const recupero = det_annua > 0 ? det_recuperabile / det_annua : 0;
  let warning: string | null = null;
  if (recupero < 0.8) warning = "Capienza insufficiente — verifica con il commercialista quanta detrazione si recupera";
  return { capienza_ok: recupero >= 1, recupero_pct: round4(recupero), warning };
}

interface ScenarioInput {
  bilancio_orario?: BilancioOrarioFv;
  investimento: number;
  produzione_anno_1: number;
  prezzo_kwh_base: number;
  prezzo_rid: number;
  detrazione_anno_eur: number;
  inflazione: number;
  degradazione: number;
  manutenzione: number;
  sostInverter: number;
  tassoNpv: number;
  /** Cap autoconsumo (kWh/anno). Se omesso → nessun cap (storico). */
  consumo_annuo_kwh?: number;
}

function applicaSensitivity(args: { base: FlussoAnno[]; delta: number; input: ScenarioInput & { autoconsumo_pct: number; ricavi_rid_anno_1: number } }) {
  const cassa = calcolaCassaCumulata({
    bilancio_orario:args.input.bilancio_orario,
    investimento_iniziale: args.input.investimento,
    produzione_anno_1_kwh: args.input.produzione_anno_1,
    autoconsumo_pct: args.input.autoconsumo_pct,
    // Sensitivity varia solo il prezzo energia, non l'autoconsumo: cap = consumo base.
    consumo_annuo_kwh: args.input.consumo_annuo_kwh,
    costo_kwh_attuale: args.input.prezzo_kwh_base * (1 + args.delta),
    prezzo_rid_kwh: args.input.prezzo_rid,
    detrazione_annua_eur: args.input.detrazione_anno_eur,
    durata_detrazione_anni: 10,
    inflazione_energia_pct: args.input.inflazione,
    degradazione_pannelli_pct: args.input.degradazione,
    costo_manutenzione_anno_eur: args.input.manutenzione,
    costo_sostituzione_inverter_eur: args.input.sostInverter,
    anno_sostituzione_inverter: 12,
    orizzonte_anni: ORIZZONTE_DEFAULT,
  });
  return { payback_anni: calcolaPayback(cassa), npv: round2(calcolaNPV(cassa, args.input.tassoNpv)) };
}

function simulaScenario(args: { delta_autoconsumo: number; risparmio_extra_annuo?: number; consumo_extra_kwh?: number; autoconsumo_base: number; base_input: ScenarioInput }) {
  let newAuto = Math.min(1, args.autoconsumo_base + args.delta_autoconsumo);
  // EV/PdC alzano i consumi: se la base ha un cap, alzalo della stessa quota,
  // così il maggior autoconsumo non viene tagliato dal min() (coerente col client).
  const consumoCap = args.base_input.consumo_annuo_kwh != null
    ? args.base_input.consumo_annuo_kwh + (args.consumo_extra_kwh ?? 0)
    : undefined;
  if(args.base_input.bilancio_orario&&consumoCap!=null)newAuto=flussiAnnoOrarioFv(args.base_input.produzione_anno_1,consumoCap,args.base_input.bilancio_orario).quotaProduzioneUsata;
  const cassa = calcolaCassaCumulata({
    bilancio_orario:args.base_input.bilancio_orario,
    investimento_iniziale: args.base_input.investimento,
    produzione_anno_1_kwh: args.base_input.produzione_anno_1,
    autoconsumo_pct: newAuto,
    consumo_annuo_kwh: consumoCap,
    costo_kwh_attuale: args.base_input.prezzo_kwh_base,
    prezzo_rid_kwh: args.base_input.prezzo_rid,
    detrazione_annua_eur: args.base_input.detrazione_anno_eur,
    durata_detrazione_anni: 10,
    inflazione_energia_pct: args.base_input.inflazione,
    degradazione_pannelli_pct: args.base_input.degradazione,
    costo_manutenzione_anno_eur: args.base_input.manutenzione,
    costo_sostituzione_inverter_eur: args.base_input.sostInverter,
    anno_sostituzione_inverter: 12,
    orizzonte_anni: ORIZZONTE_DEFAULT,
  });
  // Aggiungo risparmio extra (es. gas) se presente
  if (args.risparmio_extra_annuo) {
    let cum = 0;
    for (let i = 0; i < cassa.length; i++) {
      if (i > 0) cassa[i].flusso = round2(cassa[i].flusso + args.risparmio_extra_annuo * Math.pow(1.03, i - 1));
      cum += cassa[i].flusso;
      cassa[i].cumulato = round2(cum);
    }
  }
  return { payback_anni: calcolaPayback(cassa), npv: round2(calcolaNPV(cassa, args.base_input.tassoNpv)), autoconsumo: round4(newAuto) };
}

interface IncentivoApplicato { codice: string; nome: string; tipo: string; importo_eur: number | null; durata_anni: number | null; info?: string }

function selezionaIncentivi(input: { detrazione_casa: boolean; archetipo: string; prima_casa: boolean; contributo_re: number; costo_totale: number; iva_aliquota_default: number; iva_aliquota_applicata?: number; prezzo_vendita_netto?: number; energia_immessa_anno_kwh: number; prezzo_rid_kwh: number; durata_simulazione_anni: number; popolazione_comune: number | null }, catalogo: Array<{ codice: string; nome: string; tipo: string; aliquota: number | null; plafond_max_eur: number | null }>): IncentivoApplicato[] {
  const cand: IncentivoApplicato[] = [];
  const get = (c: string) => catalogo.find((x) => x.codice === c);
  const isPriv = ["privato_prima","privato_seconda","privato_isee"].includes(input.archetipo);
  if (isPriv) {
    // Reddito Energetico
    if (input.contributo_re > 0) {
      const re = get("REDDITO_ENERGETICO");
      if (re) cand.push({ codice: "REDDITO_ENERGETICO", nome: re.nome, tipo: "fondo_perduto", importo_eur: input.contributo_re, durata_anni: 1, info: "Se la domanda al GSE viene accolta: il fondo va a esaurimento. L'energia non consumata resta al GSE." });
    }
    const detCod = input.prima_casa ? "DETR_50_PRIMA" : "DETR_36_SECONDA";
    // Stesse spese, un solo incentivo (DM 8/8/2023, art. 9): col contributo niente detrazione.
    const det = input.detrazione_casa && !(input.contributo_re > 0) ? get(detCod) : undefined;
    if (det) {
      const aliq = det.aliquota ?? (input.prima_casa ? 0.5 : 0.36);
      const plf = det.plafond_max_eur ?? 96000;
      const imp = Math.min(input.costo_totale * aliq, plf * aliq);
      cand.push({ codice: detCod, nome: det.nome, tipo: "detrazione_irpef", importo_eur: round2(imp), durata_anni: 10 });
    }
    // Con l'IVA ordinaria (capannone, ufficio) non c'è nessuno sconto da dichiarare.
    const iva = get("IVA_10");
    if (iva && (input.iva_aliquota_applicata ?? 0.10) < input.iva_aliquota_default) {
      // F9 fix: il netto va derivato dall'aliquota EFFETTIVAMENTE applicata
      // (default 10% agevolata), non dividendo per 1.22 — `costo_totale` è già
      // IVA@10% inclusa, quindi /1.22 sottostimava il netto e gonfiava lo sconto.
      // Il prezzo agevolato è GIÀ nel `costo_totale`: l'IVA_10 non è un incentivo
      // aggiuntivo da sommare, ma il risparmio INFORMATIVO rispetto all'aliquota
      // ordinaria (22%). Lo esponiamo come info, non come importo cumulabile.
      const ivaApplicata = input.iva_aliquota_applicata ?? 0.10;
      const netto = input.prezzo_vendita_netto ?? (input.costo_totale / (1 + ivaApplicata));
      const risparmio_vs_ordinaria = netto * (input.iva_aliquota_default - ivaApplicata);
      cand.push({ codice: "IVA_10", nome: iva.nome, tipo: "sconto_iva", importo_eur: null, durata_anni: null, info: `IVA agevolata ${Math.round(ivaApplicata * 100)}% già applicata: ~${round2(risparmio_vs_ordinaria)}€ di risparmio vs IVA ordinaria ${Math.round(input.iva_aliquota_default * 100)}%` });
    }
    if (input.popolazione_comune !== null && input.popolazione_comune < 50000) {
      const cer = get("CER_INFO");
      if (cer) cand.push({ codice: "CER_INFO", nome: cer.nome, tipo: "informativa", importo_eur: null, durata_anni: 20, info: "Tariffa sull'energia condivisa con una comunità energetica: requisiti da verificare con il GSE" });
    }
  }
  if (input.archetipo === "pmi") {
    const amm = get("AMMORTAMENTO_PMI");
    if (amm) {
      // F8 fix: `costo_totale * 0.04 * 25` = 100% del costo, ma quella è la BASE
      // DEDUCIBILE (ammortamento al 4%/anno per 25 anni = 100%), NON il risparmio
      // d'imposta. Il beneficio reale è la base deducibile × aliquota fiscale.
      // Assunzione conservativa: aliquota IRES 24% (default ragionevole; la quota
      // IRAP/sovraimposte regionali varia e non è inclusa). Da validare col business.
      const ALIQUOTA_FISCALE_PMI = 0.24;
      const base_deducibile = input.costo_totale; // 4%/anno × 25 anni = 100% del costo
      cand.push({ codice: "AMMORTAMENTO_PMI", nome: amm.nome, tipo: "deducibilita_fiscale", importo_eur: round2(base_deducibile * ALIQUOTA_FISCALE_PMI), durata_anni: 25 });
    }
  }
  // RID
  const rid = get("RID");
  if (rid && input.energia_immessa_anno_kwh > 0 && input.prezzo_rid_kwh > 0) {
    let totale = 0;
    for (let n = 1; n <= input.durata_simulazione_anni; n++) totale += input.energia_immessa_anno_kwh * input.prezzo_rid_kwh * Math.pow(1.02, n - 1);
    cand.push({ codice: "RID", nome: rid.nome, tipo: "tariffa_incentivante", importo_eur: round2(totale), durata_anni: input.durata_simulazione_anni });
  }
  return cand;
}

function mensileDistribution(provincia: string | null): number[] {
  const norte = new Set(["TO","VC","NO","CN","AT","AL","BI","VB","AO","MI","BG","BS","CO","CR","LC","LO","MN","MB","PV","SO","VA","VR","VI","BL","TV","VE","PD","RO","TN","BZ","GO","PN","TS","UD","GE","IM","SP","SV","BO","FC","FE","MO","PC","PR","RA","RE","RN"]);
  const sud = new Set(["AQ","CH","PE","TE","CB","IS","AV","BN","CE","NA","SA","BA","BT","BR","FG","LE","TA","CS","CZ","KR","RC","VV","MT","PZ"]);
  const isole = new Set(["AG","CL","CT","EN","ME","PA","RG","SR","TP","CA","NU","OR","SS","SU"]);
  const p = (provincia ?? "").toUpperCase();
  const pesi = norte.has(p)
    ? [0.035,0.05,0.08,0.095,0.12,0.13,0.135,0.12,0.095,0.07,0.04,0.03]
    : sud.has(p)
      ? [0.045,0.06,0.09,0.10,0.115,0.12,0.125,0.115,0.10,0.08,0.05,0.04]
      : isole.has(p)
        ? [0.05,0.06,0.09,0.10,0.115,0.12,0.125,0.115,0.10,0.08,0.05,0.045]
        : [0.04,0.055,0.085,0.10,0.115,0.125,0.13,0.115,0.10,0.075,0.045,0.035];
  // I pesi di Centro, Sud e Isole sommano a 1,02, 1,04 e 1,05 (solo il Nord a 1): così com'erano
  // i dodici mesi davano il 2-5% di energia in più di quella dell'anno. Si riportano a somma 1.
  const somma = pesi.reduce((a, b) => a + b, 0);
  return pesi.map((x) => x / somma);
}

/** I numeri che il progetto si porta dietro dall'ultimo calcolo (le colonne denormalizzate). */
const NUMERI_DEL_PROGETTO = ["produzione_annua_kwh", "autoconsumo_pct", "payback_anni", "npv_25_anni", "irr_pct"] as const;
/** I risultati scalari del calcolo attivo. Per `payback_anni` e `irr_pct` il vuoto vale qualcosa: non rientra mai. */
const NUMERI_DEL_CALCOLO = [
  "produzione_annua_kwh", "autoconsumo_pct", "costo_kwh_attuale", "prezzo_rid_eur_kwh",
  "energia_autoconsumata_kwh", "energia_immessa_rete_kwh", "risparmio_bolletta_eur", "ricavi_rid_eur",
  "detrazione_anno_eur", "payback_anni", "npv_25_anni", "irr_pct", "risparmio_totale_25_anni",
  "capienza_irpef_recuperabile_pct", "inflazione_energia_pct",
] as const;
/** I risultati strutturati del calcolo attivo (cassa, scenari, confronti, incentivi). */
const VOCI_DEL_CALCOLO = [
  "cassa_anno_per_anno", "cassa_mese_anno1", "capienza_irpef_ok", "sensitivity_minus15", "sensitivity_plus15",
  "scenario_auto_elettrica", "scenario_pompa_calore", "confronto_btp_25anni", "confronto_deposito_25anni", "incentivi",
] as const;

/**
 * La risposta per un preventivo emesso, firmato o annullato: quello che dice il documento.
 *
 * Ricalcolare con le righe, i parametri e le regole di oggi poteva dare un prezzo, una rata e un
 * payback diversi da quelli salvati e stampati, e la Fase 6 li mostrava accanto a un documento che
 * dice altro. Qui prezzo, sconto e margine vengono dal progetto, i risultati dal calcolo attivo;
 * quello che non è stato salvato resta il calcolo di oggi, per non lasciare buchi nella risposta.
 */
function risultatoSalvato(
  oggi: Record<string, unknown>,
  prog: Record<string, unknown>,
  calcolo: Record<string, unknown> | null,
  ivaAliquota: number,
): Record<string, unknown> {
  const numero = (v: unknown): number | null => {
    if (v == null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const out: Record<string, unknown> = { ...oggi };
  // Per gli emessi non attribuire retroattivamente i parametri correnti.
  out.inflazione_energia_pct = numero(calcolo?.inflazione_energia_pct);

  // I numeri principali scritti sul progetto all'ultimo calcolo (dove mancano resta quello di oggi).
  for (const k of NUMERI_DEL_PROGETTO) {
    const v = numero(prog[k]);
    if (v != null) out[k] = v;
  }
  if (typeof prog.capienza_irpef_ok === "boolean") {
    out.capienza_irpef_ok = prog.capienza_irpef_ok;
    out.capienza_irpef_warning = prog.capienza_irpef_warning ?? null;
  }
  const co2 = numero(prog.co2_evitata_25_anni_kg);
  if (co2 != null) out.co2_evitata_25_anni_kg = co2;

  // Il calcolo attivo: tutti i risultati.
  if (calcolo) {
    for (const k of NUMERI_DEL_CALCOLO) {
      if (!(k in calcolo)) continue;
      const v = numero(calcolo[k]);
      if (v != null || k === "payback_anni" || k === "irr_pct") out[k] = v;
    }
    for (const k of VOCI_DEL_CALCOLO) {
      if (calcolo[k] != null) out[k] = calcolo[k];
    }
  }

  // Prezzo, sconto e margine: quelli del progetto, cioè del documento.
  const prezzo = numero(prog.prezzo_vendita_iva_inclusa);
  if (prezzo != null && prezzo > 0) {
    const costi: Record<string, unknown> = { ...(oggi.costi as Record<string, unknown>) };
    const netto = round2(prezzo / (1 + ivaAliquota));
    const sconto = numero(prog.sconto_eur_applicato) ?? 0;
    const margineEur = numero(prog.margine_eur);
    costi.prezzo_vendita_iva_inclusa = round2(prezzo);
    costi.prezzo_vendita_netto = netto;
    costi.sconto_eur_applicato = sconto;
    costi.prezzo_pieno_netto = round2(netto + sconto);
    // Se lo sconto fu limitato dalle regole non è salvato: in sola lettura non c'è niente da avvisare.
    costi.sconto_limitato = false;
    const costo = numero(prog.costo_totale_netto);
    if (costo != null) costi.costo_totale_netto = costo;
    costi.margine_eur = margineEur;
    costi.margine_pct = margineEur == null ? null : numero(prog.margine_pct);
    costi.costi_incompleti = margineEur == null;
    out.costi = costi;
  }
  return out;
}

function round2(n: number): number { return Math.round(n * 100) / 100; }
function round4(n: number): number { return Math.round(n * 10000) / 10000; }
