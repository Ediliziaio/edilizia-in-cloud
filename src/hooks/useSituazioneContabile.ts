/**
 * A che punto sono i conti dell'anno (25/12/2026): cosa è da registrare, cosa non quadra, cosa scade.
 * Non calcola niente di suo: mette insieme i controlli che le altre viste fanno già, ognuno col posto dove si
 * sistema. Un controllo che non si è riusciti a leggere finisce in `nonLetti`, mai fra quelli superati.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { chiave, haApertura, testoSaldiMancanti, useEsercizio, useSaldiMancanti } from "@/hooks/useContabilitaGenerale";
import { useControlloIva } from "@/hooks/useControlloIva";
import { usePagheScoperte } from "@/hooks/usePagheScoperte";
import { usePermissions } from "@/hooks/usePermissions";
import { bilancioASezioni, bilancioCee, bilancioDiVerifica, saldiPerConto } from "@/lib/contabilita/bilancioCee";
import { percorsoIva, type PassoIva } from "@/lib/contabilita/percorsoIva";
import type { ContoContabile, Scrittura } from "@/lib/contabilita/libroGiornale";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { formatDateIt } from "@/lib/formatters";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export type GruppoSituazione = "registrare" | "quadrare" | "scadere";
export interface VoceSituazione {
  chiave: string;
  gruppo: GruppoSituazione;
  titolo: string;
  spiega?: string;
  urgente?: boolean;
  /** Dove si sistema: un cambio di vista (`vai`) o un'altra pagina (`to`). */
  azione?: { etichetta: string; vai?: Record<string, string>; to?: string };
  /** I singoli casi, da leggere senza cambiare pagina. */
  elenco?: string[];
  /** Si sistema qui, col suo comando. */
  comando?: "saldi" | "costi";
}

interface ContoBanca { nome: string; manuale: boolean; ultimo_movimento: string | null; giorni_fermo: number | null; movimenti: number; da_riconciliare: number; importo_da_riconciliare: number }
interface Quadratura { contabile: number; banca: number; differenza: number; conti: ContoBanca[] }
interface F24Aperto { tributo_code: string; tributo_descrizione: string; importo: number; data_scadenza: string; anno: number; mese: number | null }

/** Oltre questi giorni senza movimenti un estratto si considera fermo: come in `QuadraturaBanca`. */
const GIORNI_FERMO = 7;
/** Quanto in là si guarda per gli F24 da pagare. */
const GIORNI_SCADENZE = 30;
const giorno = (piu = 0) => new Date(Date.now() + piu * 86400000).toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });

/** Dove porta ogni passo del percorso IVA: gli stessi indirizzi della vista IVA. */
function versoPassoIva(p: PassoIva): Record<string, string> {
  const { vai, periodo } = p.azione!;
  const dentro: Record<string, string> = vai === "impostazioni" ? { iva: "liquidazione", iva_vista: "impostazioni_iva" }
    : vai === "ricezione" ? { iva: "registri", registro: "acquisti" }
    : vai === "lipe" ? { iva: "liquidazione", iva_vista: "iva", iva_periodo: String(periodo ?? "") }
    : vai === "f24" ? { iva: "liquidazione", iva_vista: "f24", ...(periodo ? { mese: String(periodo) } : {}) }
    : { iva: "contabile" };
  return { vista: "iva", ...dentro };
}

export function useSituazioneContabile({ companyId, anno, scritture, conti, puoScrivere }: {
  companyId: string; anno: number; scritture: readonly Scrittura[]; conti: ContoContabile[]; puoScrivere: boolean;
}) {
  const t = useT();
  const permessi = usePermissions();
  const vedeFatture = permessi.isLoading ? null : permessi.canViewBilling ? true : null;
  const esercizio = useEsercizio(companyId, anno);
  const saldiMancanti = useSaldiMancanti(companyId, anno, scritture);
  const iva = useControlloIva(companyId, anno, vedeFatture);
  const paghe = usePagheScoperte(companyId, anno);
  const banca = useQuery({
    queryKey: chiave(companyId, "quadratura-banca"),
    queryFn: async () => {
      const { data, error } = await db.rpc("contabilita_quadratura_banca", { p_company: companyId });
      if (error) throw error;
      return data as Quadratura;
    },
  });
  const costi = useQuery({
    queryKey: chiave(companyId, "costi-senza-conto", anno),
    queryFn: async () => {
      const { data, error } = await db.rpc("contabilita_costi_senza_conto", { p_company: companyId, p_anno: anno });
      if (error) throw error;
      return data as { fatture: number; importo: number; fornitori: unknown[] };
    },
  });
  const escluse = useQuery({
    queryKey: chiave(companyId, "escluse-quante", anno),
    queryFn: async () => {
      const { count, error } = await db.from("contabilita_escluse").select("origine_id", { count: "exact", head: true }).eq("company_id", companyId);
      if (error) throw error;
      return count ?? 0;
    },
  });
  const f24 = useQuery({
    queryKey: chiave(companyId, "f24-aperti", giorno()),
    queryFn: async () => {
      const { data, error } = await db.from("f24_entries").select("tributo_code, tributo_descrizione, importo, data_scadenza, anno, mese")
        .eq("company_id", companyId).eq("stato", "da_pagare").not("data_scadenza", "is", null).lte("data_scadenza", giorno(GIORNI_SCADENZE)).order("data_scadenza").limit(200);
      if (error) throw error;
      return (data ?? []) as F24Aperto[];
    },
  });

  // Gli stessi conti del Bilancio, con le stesse funzioni.
  const numeri = useMemo(() => {
    const saldi = saldiPerConto(scritture, conti, `${anno}-12-31`);
    const verifica = bilancioDiVerifica(saldi);
    const cee = bilancioCee(saldi);
    const daVerificare = saldi.find((x) => (x.conto.codice_standard ?? x.conto.codice) === "13.90" && x.saldo !== 0);
    return { verifica, cee, sezioni: bilancioASezioni(saldi, conti), daVerificare, sbilancio: Math.round((cee.totaleAttivo - cee.totalePassivo) * 100) / 100 };
  }, [scritture, conti, anno]);

  const euro = (n: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" } as Intl.NumberFormatOptions).format(n);
  const voci: VoceSituazione[] = [];
  const esito = esercizio.data?.generato_esito;
  const daFare = puoScrivere ? t("Sistema") : t("Apri");

  // --- Da registrare
  if (scritture.length === 0) voci.push({
    chiave: "vuoto", gruppo: "registrare", titolo: t("Nel {anno} non c'è ancora nessuna scrittura", { anno }),
    spiega: t("Fatture, incassi e pagamenti si registrano da soli ogni quarto d'ora; il resto si scrive a mano."),
    azione: { etichetta: t("Vai alle scritture"), vai: { vista: "scritture" } },
  });
  if (esito?.errore) voci.push({
    chiave: "aggiornamento", gruppo: "registrare", urgente: true, titolo: t("L'aggiornamento automatico si è fermato"),
    spiega: t("I documenti nuovi non diventano scritture finché non riparte."), elenco: [String(esito.errore)],
    azione: { etichetta: t("Vai alle scritture"), vai: { vista: "scritture" } },
  });
  if (esito?.errori?.length) voci.push({
    chiave: "non-registrati", gruppo: "registrare", titolo: t("{n} documenti non registrati", { n: esito.errori.length }),
    spiega: t("L'aggiornamento li ha saltati: il motivo è nell'elenco."), elenco: esito.errori,
  });
  if (esito?.saltate_solo_testata) voci.push({
    chiave: "incompleti", gruppo: "registrare", titolo: t("{n} documenti incompleti", { n: esito.saltate_solo_testata }),
    spiega: t("Manca l'imponibile o l'IVA, oppure la loro fattura non è ancora registrata."),
    azione: { etichetta: t("Vai ai registri IVA"), vai: { vista: "iva", iva: "registri" } },
  });
  if (saldiMancanti) voci.push({
    chiave: "saldi", gruppo: "registrare", titolo: t("Mancano i saldi iniziali al 01/01/{anno}", { anno }), spiega: testoSaldiMancanti(saldiMancanti, anno, t),
    ...(saldiMancanti === "anno_prima_aperto" ? { azione: { etichetta: t("Chiudi il {anno}", { anno: anno - 1 }), vai: { vista: "fine", anno: String(anno - 1), fine_passo: "5" } } } : { comando: "saldi" as const }),
  });
  if ((costi.data?.fornitori.length ?? 0) > 0) voci.push({
    chiave: "costi", gruppo: "registrare", titolo: t("{n} fatture di costo senza un conto scelto", { n: costi.data!.fatture }),
    spiega: t("{importo} finiti su «Acquisto materiali» perché nessuno ha detto che costo sono.", { importo: euro(costi.data!.importo) }), comando: "costi",
  });
  const scoperti = paghe.data?.scoperti ?? [];
  if (scoperti.length) voci.push({
    chiave: "paghe", gruppo: "registrare", titolo: t("Paghe da registrare: {mesi}", { mesi: scoperti.map((s) => `${String(s.mese).padStart(2, "0")}/${s.anno}`).join(", ") }),
    spiega: t("Ci sono i cedolini ma non la loro prima nota: il costo del personale è incompleto."),
    azione: { etichetta: t("Vai ai cedolini"), to: `/azienda/personale?tab=cedolini&anno=${scoperti[0].anno}&mese=${scoperti[0].mese}` },
  });
  const daRiconciliare = (banca.data?.conti ?? []).filter((c) => c.da_riconciliare > 0);
  if (daRiconciliare.length) voci.push({
    chiave: "riconciliare", gruppo: "registrare", titolo: t("{n} movimenti di banca da riconciliare", { n: daRiconciliare.reduce((n, c) => n + c.da_riconciliare, 0) }),
    spiega: t("Sono nell'estratto conto ma non sono abbinati a una fattura o a una registrazione."),
    azione: { etichetta: t("Vai alla Tesoreria"), to: "/azienda/tesoreria" },
  });
  const fermi = (banca.data?.conti ?? []).filter((c) => c.movimenti > 0 ? (c.giorni_fermo ?? 0) > GIORNI_FERMO : c.manuale);
  if (fermi.length) voci.push({
    chiave: "estratti", gruppo: "registrare", titolo: t("Estratto conto da aggiornare: {conti}", { conti: fermi.map((c) => c.nome).join(", ") }),
    spiega: fermi[0].ultimo_movimento ? t("L'ultimo movimento importato è del {data}.", { data: formatDateIt(fermi[0].ultimo_movimento) }) : t("Nessun movimento importato."),
    azione: { etichetta: t("Vai alla Tesoreria"), to: "/azienda/tesoreria" },
  });
  if ((escluse.data ?? 0) > 0) voci.push({
    chiave: "escluse", gruppo: "registrare", titolo: t("{n} documenti tenuti fuori dal giornale", { n: escluse.data! }),
    spiega: t("La loro scrittura è stata eliminata: non si registrano finché non li riprendi."),
    azione: { etichetta: t("Vai alle scritture"), vai: { vista: "scritture" } },
  });

  // --- Non quadra
  const { verifica, cee, sbilancio, daVerificare } = numeri;
  if (!verifica.quadra) voci.push({
    chiave: "verifica", gruppo: "quadrare", urgente: true, titolo: t("Dare e avere non sono uguali"),
    spiega: t("Dare {dare}, avere {avere}.", { dare: euro(verifica.totaleDare), avere: euro(verifica.totaleAvere) }),
    azione: { etichetta: t("Apri la verifica"), vai: { vista: "bilancio", bi_vista: "verifica" } },
  });
  if (sbilancio !== 0) voci.push({
    chiave: "sbilancio", gruppo: "quadrare", urgente: true, titolo: t("Il bilancio non pareggia di {importo}", { importo: euro(Math.abs(sbilancio)) }),
    spiega: t("Un conto ha la natura sbagliata nel piano dei conti."), azione: { etichetta: daFare, vai: { vista: "conti" } },
  });
  if (banca.data && banca.data.differenza === null && (banca.data.conti.length || banca.data.contabile !== 0)) voci.push({
    chiave: "banca", gruppo:"quadrare", titolo:t("Saldo alla data da verificare"),
    spiega:t("Controlla la copertura degli estratti e la valuta dei conti."),
    azione:{etichetta:t("Vai alla Tesoreria"),to:"/azienda/tesoreria"},
  });
  if (banca.data && banca.data.conti.length > 0 && Math.abs(banca.data.differenza) >= 0.01) voci.push({
    chiave: "banca", gruppo: "quadrare", titolo: t("La banca non torna di {importo}", { importo: euro(Math.abs(banca.data.differenza)) }),
    spiega: t("In contabilità {contabile}, sui conti correnti {banca}.", { contabile: euro(banca.data.contabile), banca: euro(banca.data.banca) }),
    azione: { etichetta: t("Vai alla Tesoreria"), to: "/azienda/tesoreria" },
  });
  if (daVerificare) voci.push({
    chiave: "partite", gruppo: "quadrare", titolo: t("{importo} su «{conto}»", { importo: euro(Math.abs(daVerificare.saldo)), conto: daVerificare.conto.descrizione }),
    spiega: t("Movimenti di cui non si sa ancora il conto giusto."),
    azione: { etichetta: t("Vedi i movimenti"), vai: { vista: "mastrini", conto: daVerificare.conto.id, da: "situazione", ma_sogg: "", ma_cerca: "" } },
  });
  const daConfermare = conti.filter((c) => c.nota).length;
  if (daConfermare > 0) voci.push({
    chiave: "conti", gruppo: "quadrare", titolo: t("{n} conti da confermare nel piano dei conti", { n: daConfermare }),
    spiega: t("La loro posizione in bilancio è stata proposta e nessuno l'ha ancora controllata."), azione: { etichetta: daFare, vai: { vista: "conti", pc_daconf: "1" } },
  });
  if (cee.vociNonIndicate.length > 0) voci.push({
    chiave: "cee", gruppo: "quadrare", titolo: t("{n} conti senza una riga del bilancio CEE", { n: cee.vociNonIndicate.length }), elenco: cee.vociNonIndicate,
    azione: { etichetta: daFare, vai: { vista: "conti" } },
  });
  if (esito?.avvisi?.length) voci.push({
    chiave: "avvisi", gruppo: "quadrare", titolo: t("{n} scritture da guardare", { n: esito.avvisi.length }),
    spiega: t("Registrate, ma con qualcosa che non torna nel documento."), elenco: esito.avvisi,
  });

  // --- Scade: F24 e passi dell'IVA. I titoli dei passi sono quelli della vista IVA.
  const oggi = giorno();
  for (const [quale, righe] of [["scaduti", (f24.data ?? []).filter((x) => x.data_scadenza < oggi)], ["prossimi", (f24.data ?? []).filter((x) => x.data_scadenza >= oggi)]] as const) {
    if (!righe.length) continue;
    const totale = euro(righe.reduce((n, x) => n + Math.round(Number(x.importo) * 100), 0) / 100);
    voci.push({
      chiave: `f24-${quale}`, gruppo: "scadere", urgente: quale === "scaduti",
      titolo: quale === "scaduti" ? t("{n} tributi F24 scaduti e non pagati", { n: righe.length }) : t("{n} tributi F24 da pagare entro 30 giorni", { n: righe.length }),
      spiega: t("{importo} in tutto, il primo il {data}.", { importo: totale, data: formatDateIt(righe[0].data_scadenza) }),
      elenco: righe.map((x) => `${formatDateIt(x.data_scadenza)} · ${x.tributo_code} ${x.tributo_descrizione} · ${euro(Number(x.importo))}`),
      azione: { etichetta: t("Apri F24"), vai: { vista: "iva", iva: "liquidazione", iva_vista: "f24", anno: String(righe[0].anno), ...(righe[0].mese ? { mese: String(righe[0].mese) } : {}) } },
    });
  }
  if (iva.data) for (const p of percorsoIva(iva.data, anno, oggi)) {
    // L'F24 già creato è nelle righe qui sopra; i documenti incompleti in quella dell'aggiornamento.
    if ((p.stato !== "da_fare" && p.stato !== "avviso") || !p.azione || p.azione.vai === "f24") continue;
    if (p.chiave === "documenti" && esito?.saltate_solo_testata) continue;
    voci.push({ chiave: `iva-${p.chiave}`, gruppo: p.chiave === "ricezione" || p.chiave === "documenti" ? "registrare" : "scadere",
      titolo: p.titolo, spiega: p.dettaglio, azione: { etichetta: p.azione.etichetta, vai: versoPassoIva(p) } });
  }
  if (anno < Number(oggi.slice(0, 4)) && scritture.length > 0 && esercizio.data !== undefined && !esercizio.data?.chiuso_il) voci.push({
    chiave: "chiusura", gruppo: "scadere", titolo: t("L'esercizio {anno} è ancora da chiudere", { anno }),
    spiega: t("Ammortamenti, rimanenze, ratei, imposte e chiusura: un passo alla volta."), azione: { etichetta: t("Vai alle chiusure"), vai: { vista: "fine" } },
  });

  const letture = [[t("Ultimo aggiornamento"), esercizio], [t("Banca"), banca], [t("Costi senza conto"), costi], [t("Paghe"), paghe], [t("Documenti esclusi"), escluse], ["F24", f24], [t("IVA"), iva]] as const;
  const negato = (e: unknown) => (e as { code?: string } | null)?.code === "42501";
  return {
    voci, numeri, esercizio: esercizio.data,
    inLettura: permessi.isLoading || letture.some(([, q]) => q.isLoading),
    // Un controllo che non spetta a chi guarda non è un guasto.
    nonLetti: letture.filter(([, q]) => q.isError && !negato(q.error)).map(([nome]) => nome),
    riprova: () => letture.forEach(([, q]) => { if (q.isError) void q.refetch(); }),
    conApertura: haApertura(scritture, anno),
  };
}
