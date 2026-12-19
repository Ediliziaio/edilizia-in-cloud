/**
 * Lo stato della piattaforma: i segnali del canarino, pronti per un'email.
 *
 * Stava dentro index.ts; dal 25/09/2026 lo usano due email, «Stato
 * piattaforma» e l'email unica del mattino (modo «mattino»), con gli stessi
 * segnali. Qui solo letture: lo snapshot del cron, i backup dal vivo, il conto
 * OpenRouter. L'invio lo fa chi chiama.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { righeAllarmeAperto, type RigaAllarme } from "../_shared/allarmeAITesti.ts";
import { type AziendaCheNonQuadra, righeMattino } from "../_shared/quadraturaAllarmeTesti.ts";
import { type AziendaCompletezza, righeCompletezza } from "../_shared/completezzaTesti.ts";

// Etichette in italiano per le sezioni del rapporto, nell'ordine di gravita'.
const SEZIONI: Array<{ key: string; titolo: string }> = [
  { key: "ai_allarmi_aperti", titolo: "AI ferma o a rischio: allarmi ancora aperti" },
  { key: "snapshot_vecchio", titolo: "Il controllo stesso: raccolta dati ferma" },
  { key: "backup_mancanti", titolo: "Aziende senza un backup da più di 8 giorni" },
  { key: "quadratura_aziende", titolo: "Scadenzario che non torna con la banca (Ri.Ba.)" },
  { key: "completezza_aziende", titolo: "Completezza degli acquisti: cosa manca, e se sta crescendo" },
  { key: "contabilita_salute", titolo: "Contabilità generale ferma, in errore o bloccata" },
  { key: "banche_salute", titolo: "Conti bancari collegati che non portano movimenti" },
  { key: "rate_coperte_aperte", titolo: "Rate dei fornitori pagate dalla banca ma ancora da pagare" },
  { key: "dunning_fermo", titolo: "Aziende in mancato pagamento SENZA solleciti" },
  { key: "cron_silenti", titolo: "Cron giornalieri che non girano da 26 ore" },
  { key: "http_errori_24h", titolo: "Errori HTTP dei cron (ultime 24h)" },
  { key: "whatsapp_numeri_bannati", titolo: "Numeri WhatsApp BANNATI (campagne in pausa)" },
  { key: "oauth_provider_giu", titolo: "Credenziali OAuth di piattaforma da controllare" },
  { key: "integrazioni_scadute", titolo: "Credenziali integrazioni scadute" },
  { key: "ricariche_esaurite", titolo: "Ricariche automatiche esaurite (serve il cliente)" },
  { key: "richiamo_caldo_bloccato", titolo: "Lead che hanno detto sì e nessuno li richiama" },
  { key: "openrouter_saldo", titolo: "Conto OpenRouter (tutta l'AI passa da lì)" },
];

/**
 * Saldo del conto OpenRouter — il conto prepagato da cui esce OGNI chiamata AI
 * della piattaforma (Silvio, personas, email, riassunti, OCR). Quando finisce
 * non fallisce una funzione: falliscono tutte, per tutte le aziende, e il
 * registro dice solo «402». E' gia' successo: il 23/08 «would exceed your
 * available credits» su Silvio, il 01/09 «requires at least $0.50 in balance»
 * sull'OCR dei PDF. Nessuno lo guardava, perche' nessuno lo riportava.
 *
 * Il saldo del conto lo espone /credits, ma SOLO a una chiave di tipo
 * «management» (con la chiave normale risponde 403): va creata su
 * openrouter.ai/settings/keys e salvata nei secrets come
 * OPENROUTER_MANAGEMENT_KEY. Finche' manca, si ripiega su /auth/key con la
 * chiave del router, che pero' dice solo quanto ha SPESO questa chiave e
 * quanto le resta se ha un tetto: senza tetto il saldo non si conosce, e il
 * rapporto lo scrive in fondo invece di fingere un numero.
 *
 * Sotto la soglia (OPENROUTER_SALDO_MINIMO_USD, default 20 $) diventa un
 * segnale. Il numero compare comunque in fondo al rapporto, anche quando va
 * bene: e' il modo in cui ci si accorge che sta calando.
 */
export interface SaldoOpenRouter {
  disponibile_usd: number | null;
  usato_usd: number | null;
  /** Da dove viene il numero: il conto intero, o solo questa chiave. */
  fonte: "conto" | "chiave" | null;
  /** Guasto vero del controllo (chiave presente ma la chiamata fallisce). */
  errore: string | null;
  /** Cosa manca per avere il saldo vero (non e' un guasto: e' configurazione). */
  nota: string | null;
}

export async function saldoOpenRouter(): Promise<SaldoOpenRouter> {
  const vuoto: SaldoOpenRouter = { disponibile_usd: null, usato_usd: null, fonte: null, errore: null, nota: null };
  const management = Deno.env.get("OPENROUTER_MANAGEMENT_KEY");
  const normale = Deno.env.get("OPENROUTER_API_KEY");

  if (management) {
    try {
      const res = await fetch("https://openrouter.ai/api/v1/credits", {
        headers: { Authorization: `Bearer ${management}` },
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) return { ...vuoto, errore: `OpenRouter /credits ha risposto ${res.status}` };
      const json = await res.json() as { data?: { total_credits?: number; total_usage?: number } };
      const crediti = Number(json?.data?.total_credits);
      const usato = Number(json?.data?.total_usage);
      if (!Number.isFinite(crediti) || !Number.isFinite(usato)) {
        return { ...vuoto, errore: "risposta /credits senza i totali" };
      }
      return {
        disponibile_usd: Math.round((crediti - usato) * 100) / 100,
        usato_usd: Math.round(usato * 100) / 100,
        fonte: "conto",
        errore: null,
        nota: null,
      };
    } catch (e) {
      return { ...vuoto, errore: e instanceof Error ? e.message : String(e) };
    }
  }

  if (!normale) return { ...vuoto, errore: "OPENROUTER_API_KEY assente nei secrets: l'AI non puo' funzionare" };
  const comeAverlo =
    "per il saldo del conto serve una chiave management (openrouter.ai/settings/keys) salvata come OPENROUTER_MANAGEMENT_KEY";
  try {
    // Documentato come GET /api/v1/key: funziona con la chiave normale e
    // descrive SOLO quella chiave (usage, limit, limit_remaining).
    const res = await fetch("https://openrouter.ai/api/v1/key", {
      headers: { Authorization: `Bearer ${normale}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return { ...vuoto, errore: `OpenRouter /key ha risposto ${res.status}: la chiave del router potrebbe essere revocata` };
    const json = await res.json() as { data?: { usage?: number; limit?: number | null; limit_remaining?: number | null } };
    const usato = Number(json?.data?.usage);
    const residuo = json?.data?.limit_remaining;
    return {
      disponibile_usd: typeof residuo === "number" && Number.isFinite(residuo) ? Math.round(residuo * 100) / 100 : null,
      usato_usd: Number.isFinite(usato) ? Math.round(usato * 100) / 100 : null,
      fonte: "chiave",
      errore: null,
      nota: typeof residuo === "number" ? null : `la chiave del router non ha un tetto, quindi il saldo non si legge: ${comeAverlo}`,
    };
  } catch (e) {
    return { ...vuoto, errore: e instanceof Error ? e.message : String(e) };
  }
}

function rigaHtml(item: Record<string, unknown>): string {
  const testo = Object.entries(item)
    .map(([k, v]) => `${k}: <strong>${String(v ?? "—")}</strong>`)
    .join(" · ");
  return `<li style="margin:4px 0;font-family:sans-serif;font-size:13px;color:#374151;">${testo}</li>`;
}

export interface StatoPiattaforma {
  /** Quanti segnali in tutto (una riga per problema). */
  totale: number;
  /** «Stato piattaforma — 4 segnali da guardare» */
  subject: string;
  /** Le sezioni con almeno un problema, nell'ordine di gravità. */
  problemi: Array<{ key: string; titolo: string; items: Array<Record<string, unknown>> }>;
  /** Le sezioni in HTML (o la riga «nessun segnale»). */
  corpoHtml: string;
  /** Caselle collegate e conto OpenRouter, in piccolo. */
  piedeHtml: string;
  /** Quando lo snapshot è stato raccolto. */
  generatoAlle: string;
}

export async function statoPiattaforma(
  supabase: SupabaseClient,
  // `anteprima`: si compone il rapporto senza lasciare traccia. Serve alla
  // misura della completezza, che di norma REGISTRA quello che misura (è la
  // memoria da cui nasce l'andamento): un'anteprima che scrive la riga di oggi
  // falserebbe il confronto del rapporto vero.
  opzioni: { anteprima?: boolean } = {},
): Promise<StatoPiattaforma> {
  // I vitali li raccoglie il cron SQL delle 03:52 UTC (ops-canarino-snapshot,
  // prima dei rapporti delle 06:00 di Roma, dal 25/09/2026):
  // via PostgREST la RPC sfora gli 8s di statement_timeout per colpa dello
  // storico pg_cron, su cui non possiamo mettere indici. Qui si legge la
  // riga pronta — e uno snapshot vecchio e' esso stesso un guasto da dire.
  const { data: snap, error } = await supabase
    .from("ops_canarino_snapshot")
    .select("vitali, generato_alle")
    .eq("id", 1)
    .maybeSingle();
  if (error) throw new Error(`snapshot: ${error.message}`);
  if (!snap) throw new Error("snapshot assente: il cron ops-canarino-snapshot non e' mai girato");
  const vitali = snap.vitali as Record<string, unknown>;

  const etaMinuti = Math.round((Date.now() - new Date(snap.generato_alle).getTime()) / 60000);
  if (etaMinuti > 120) {
    (vitali as Record<string, unknown>)["snapshot_vecchio"] = [
      { problema: `la raccolta dati non gira da ${Math.round(etaMinuti / 60)} ore`, cron: "ops-canarino-snapshot" },
    ];
  }

  // Backup: chi e' rimasto senza. Il cron del backup non legge la risposta, e
  // il 20/09/2026 le quattro aziende piu' grandi erano senza copia da una o
  // due settimane senza che nessuno lo sapesse. Controllo dal vivo (una
  // lettura svelta su storage.objects), non dallo snapshot delle 04:50.
  try {
    const { data: senzaBackup, error: errBackup } = await supabase.rpc("ops_backup_mancanti", { p_giorni: 8 });
    if (errBackup) throw new Error(errBackup.message);
    if (Array.isArray(senzaBackup) && senzaBackup.length > 0) {
      (vitali as Record<string, unknown>)["backup_mancanti"] = senzaBackup;
    }
  } catch (errBackup) {
    (vitali as Record<string, unknown>)["backup_mancanti"] = [
      { problema: "impossibile controllare i backup", dettaglio: (errBackup as Error).message },
    ];
  }

  // La quadratura dello scadenzario (30/11/2026): per ogni azienda, le distinte
  // Ri.Ba. che la banca ha addebitato e che non tornano con quello che risulta a
  // noi — oltre la soglia che l'azienda si è tarata. Su Impresa Vulcano la
  // differenza era di 24.671 € dal 31 agosto e nessuno l'ha avvisato per tre
  // mesi: qui una riga per azienda dice cosa non torna e di quanto. Lettura dal
  // vivo (il confronto guarda i movimenti bancari di ieri notte), non dallo
  // snapshot delle 03:52.
  try {
    const { data: nonQuadrano, error: errQuadratura } = await supabase.rpc("ops_quadratura_aziende");
    if (errQuadratura) throw new Error(errQuadratura.message);
    if (Array.isArray(nonQuadrano) && nonQuadrano.length > 0) {
      (vitali as Record<string, unknown>)["quadratura_aziende"] = righeMattino(nonQuadrano as AziendaCheNonQuadra[]);
    }
  } catch (errQuadratura) {
    (vitali as Record<string, unknown>)["quadratura_aziende"] = [
      { problema: "impossibile controllare la quadratura dello scadenzario", dettaglio: (errQuadratura as Error).message },
    ];
  }

  // L'indice di completezza degli acquisti (01/12/2026): per ogni azienda, le
  // sette cose che dicono se manca qualcosa — uscite di banca senza documento,
  // Ri.Ba. e RID senza distinta, addebiti che non quadrano, fatture ricevute
  // senza costo, rate senza scadenza, note di credito scollegate, mesi che la
  // banca non copre — e l'ANDAMENTO rispetto alla misura precedente.
  //
  // Su Impresa Vulcano un buco da 151.036,59 € è cresciuto per otto mesi: i
  // contatori c'erano tutti e nessuno li guardava. Qui è una riga per azienda,
  // le aziende che peggiorano in cima, e un buco che cresce si distingue da un
  // arretrato fermo. La funzione registra anche la misura di oggi: senza
  // memoria non c'è andamento, e senza andamento quel buco ricresce.
  try {
    const { data: completezza, error: errCompletezza } = await supabase.rpc("ops_completezza_aziende", {
      p_registra: !opzioni.anteprima,
    });
    if (errCompletezza) throw new Error(errCompletezza.message);
    if (Array.isArray(completezza) && completezza.length > 0) {
      (vitali as Record<string, unknown>)["completezza_aziende"] = righeCompletezza(completezza as AziendaCompletezza[]);
    }
  } catch (errCompletezza) {
    (vitali as Record<string, unknown>)["completezza_aziende"] = [
      { problema: "impossibile misurare la completezza degli acquisti", dettaglio: (errCompletezza as Error).message },
    ];
  }

  // La contabilità generale (09/12/2026): su Impresa Vulcano due fatture con lo stesso numero hanno fermato la
  // generazione delle scritture di TUTTA l'azienda, e la schermata scriveva «aggiornata» con l'ora di adesso.
  // `ops_contabilita_salute` dice quali aziende hanno la generazione ferma, in errore, senza piano dei conti o
  // con fatture sovrapposte da riconciliare: una riga per problema, alle 06:00, senza aspettare che qualcuno guardi.
  try {
    const { data: contabilita, error: errContabilita } = await supabase.rpc("ops_contabilita_salute");
    if (errContabilita) throw new Error(errContabilita.message);
    const daSegnalare = (Array.isArray(contabilita) ? contabilita : [])
      .filter((r: { problema?: string }) => r.problema !== "scritture congelate con la partita doppia spenta");
    if (daSegnalare.length > 0) {
      (vitali as Record<string, unknown>)["contabilita_salute"] = daSegnalare;
    }
  } catch (errContabilita) {
    (vitali as Record<string, unknown>)["contabilita_salute"] = [
      { problema: "impossibile controllare la contabilità generale", dettaglio: (errContabilita as Error).message },
    ];
  }

  // Rate pagate dalla banca e ancora «da pagare» (11/12/2026): da `20290901800000` lo stato
  // della rata si calcola dalle prove, quindi qui non dovrebbe esserci niente. Una riga vuol dire
  // una strada nuova che scrive lo stato senza passare dalle prove: il debito verso i fornitori
  // risulta più alto del vero (su un'impresa cliente erano 196.000 €).
  try {
    const { data: rate, error: errRate } = await supabase.rpc("ops_rate_coperte_ma_aperte");
    if (errRate) throw new Error(errRate.message);
    if (Array.isArray(rate) && rate.length > 0) {
      (vitali as Record<string, unknown>)["rate_coperte_aperte"] = rate;
    }
  } catch (errRate) {
    (vitali as Record<string, unknown>)["rate_coperte_aperte"] = [
      { azienda: "impossibile controllare le rate dei fornitori", dettaglio: (errRate as Error).message },
    ];
  }

  // I conti bancari (12/12/2026): Paving Stone aveva il conto collegato, il saldo aggiornato ogni
  // giorno e ZERO movimenti. La banca rifiutava la lettura dei movimenti, l'errore finiva in un
  // toast che spariva e la Tesoreria diceva soltanto «Nessun movimento con questi filtri». Una
  // settimana così, senza che nulla lo segnalasse. `ops_banche_salute` dice quali collegamenti
  // sono in errore, quali non hanno mai portato un movimento e quali non si aggiornano più.
  try {
    const { data: banche, error: errBanche } = await supabase.rpc("ops_banche_salute");
    if (errBanche) throw new Error(errBanche.message);
    if (Array.isArray(banche) && banche.length > 0) {
      (vitali as Record<string, unknown>)["banche_salute"] = banche;
    }
  } catch (errBanche) {
    (vitali as Record<string, unknown>)["banche_salute"] = [
      { problema: "impossibile controllare i collegamenti bancari", dettaglio: (errBanche as Error).message },
    ];
  }

  // Allarmi AI ancora aperti (credito esaurito o in calo, chiave rifiutata):
  // li apre il controllo ogni 5 minuti e le funzioni che vedono l'errore. Qui si
  // ripetono nel rapporto del mattino, con da quando e quante chiamate: chi ha
  // perso l'email di stanotte li trova comunque alle 06:00.
  try {
    const { data: allarmi, error: errAllarmi } = await supabase
      .from("ai_allarmi").select("*").is("chiuso_il", null).order("aperto_il", { ascending: true });
    if (errAllarmi) throw new Error(errAllarmi.message);
    if (allarmi && allarmi.length > 0) {
      const adesso = new Date();
      (vitali as Record<string, unknown>)["ai_allarmi_aperti"] = (allarmi as RigaAllarme[]).map((a) => righeAllarmeAperto(a, adesso));
    }
  } catch (errAllarmi) {
    (vitali as Record<string, unknown>)["ai_allarmi_aperti"] = [
      { problema: "impossibile leggere gli allarmi AI", dettaglio: (errAllarmi as Error).message },
    ];
  }

  // Conto OpenRouter: controllo dal vivo, non dallo snapshot (e' una chiamata
  // HTTP alla loro API, non una lettura del nostro database).
  const openrouter = await saldoOpenRouter();
  const sogliaUsd = Number(Deno.env.get("OPENROUTER_SALDO_MINIMO_USD") ?? "20") || 20;
  if (openrouter.errore) {
    (vitali as Record<string, unknown>)["openrouter_saldo"] = [
      { problema: "impossibile leggere il saldo", dettaglio: openrouter.errore },
    ];
  } else if (openrouter.disponibile_usd != null && openrouter.disponibile_usd < sogliaUsd) {
    (vitali as Record<string, unknown>)["openrouter_saldo"] = [
      {
        problema: `saldo sotto ${sogliaUsd} $: sotto zero si ferma l'AI di tutte le aziende`,
        disponibile_usd: openrouter.disponibile_usd,
        misurato_su: openrouter.fonte === "conto" ? "conto intero" : "tetto di questa chiave",
        ricarica: "https://openrouter.ai/settings/credits",
      },
    ];
  }

  const problemi = SEZIONI
    .map((s) => ({ ...s, items: (vitali?.[s.key] ?? []) as Array<Record<string, unknown>> }))
    .filter((s) => s.items.length > 0);
  const totale = problemi.reduce((n, s) => n + s.items.length, 0);

  const subject = totale === 0
    ? "Stato piattaforma — tutto regolare"
    : `Stato piattaforma — ${totale} segnali da guardare`;

  const corpo = totale === 0
    ? `<p style="font-family:sans-serif;font-size:14px;color:#374151;">Nessun segnale nelle ultime 24 ore: cron eseguiti, nessun errore HTTP rilevante, caselle e integrazioni attive, solleciti in corso dove servono.</p>`
    : problemi.map((s) => `
        <h3 style="font-family:sans-serif;font-size:14px;color:#111827;margin:16px 0 4px;">${s.titolo} (${s.items.length})</h3>
        <ul style="margin:0;padding-left:18px;">${s.items.map(rigaHtml).join("")}</ul>`).join("");

  const piedeHtml = `${(() => {
        const rotte = Number(vitali?.["caselle_scollegate_totale"] ?? 0);
        const tot = Number(vitali?.["caselle_collegate_totale"] ?? 0);
        if (!tot) return "";
        // Conteggio, non elenco: le singole caselle le riconnettono le aziende
        // (avvisate da system-emails-tick), il super-admin non puo' farlo.
        return `<p style="font-family:sans-serif;font-size:13px;color:#6b7280;margin-top:16px;">
          Caselle email collegate: <strong>${tot - rotte}/${tot}</strong> attive${rotte > 0 ? ` — ${rotte} scollegate, le aziende sono state avvisate` : ""}.
        </p>`;
      })()}
      ${openrouter.disponibile_usd != null
        ? `<p style="font-family:sans-serif;font-size:13px;color:#6b7280;margin-top:8px;">
          Conto OpenRouter: <strong>${openrouter.disponibile_usd.toFixed(2)} $</strong> disponibili${openrouter.fonte === "chiave" ? " (tetto della chiave del router)" : ""}${openrouter.usato_usd != null ? ` — usati finora ${openrouter.usato_usd.toFixed(2)} $` : ""}.
        </p>`
        : openrouter.nota
          ? `<p style="font-family:sans-serif;font-size:13px;color:#6b7280;margin-top:8px;">
          Conto OpenRouter: usati finora ${openrouter.usato_usd?.toFixed(2) ?? "—"} $ con la chiave del router; ${openrouter.nota}.
        </p>`
          : ""}`;

  return { totale, subject, problemi, corpoHtml: corpo, piedeHtml, generatoAlle: String(vitali?.generato_alle ?? snap.generato_alle ?? "") };
}
