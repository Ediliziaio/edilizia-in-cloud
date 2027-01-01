import type { DiscountRule } from "@/hooks/useDiscountRules";
import type { WizardData } from "@/pages/azienda/fotovoltaico/FotovoltaicoWizard/types";
import { analisiConsumiIniziale, profiloOrarioDaCodice } from "../../../supabase/functions/_shared/fvBollette";
import { type DisegnoCommercialeFv } from "../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { resaMappaFv } from "../../../supabase/functions/_shared/fvMappa";
import { consigliaModuliFv, simulaEnergiaFv, potenzaBatterieFv } from "../../../supabase/functions/_shared/fvSimulazioneEnergetica";
import { anteprimaFotovoltaico, stimaProduzioneFv } from "./anteprima";
import { type ArticoloFv, completaArticoloFv, capacitaBatterieFv, type ListinoComponentiFv, righeComponentiFv } from "./componentiConfigurazione";
import { datiDalDisegno } from "./disegnoPreventivo";

export type IdPropostaImpiantoFv = "contenuta" | "consigliata" | "accumulo";
export type PropostaImpiantoFv = {
  id: IdPropostaImpiantoFv;
  configurazione: WizardData;
  flussi: ReturnType<typeof simulaEnergiaFv>;
  prezzo: number | null;
  beneficio: number | null;
  posaValorizzata: boolean;
  rientro: number | null;
  saldo10: number | null;
  prezzoCorpoDaRivedere: boolean;
  incrementoAccumulo?: { costo: number; beneficio: number; saldo10: number };
};

export function analisiPropostaFv(data: WizardData) {
  if (data.analisi_consumi) return data.analisi_consumi;
  const a = analisiConsumiIniziale(data.cliente_tipo === "azienda");
  if (data.profilo_consumo) a.profilo = profiloOrarioDaCodice(data.profilo_consumo);
  return a;
}

export function potenzaPropostaFv(data: WizardData, listino: ListinoComponentiFv) {
  const articolo = listino.pannelli.find(p => p.id === data.pannello_id);
  return articolo ? Number(completaArticoloFv(articolo, data.dettagli_componenti).potenza_w) : 0;
}

/** Confronto finito di taglie con lo stesso motore di energia e prezzo del preventivo. */
export function proposteImpiantoFv(data: WizardData, listino: ListinoComponentiFv, regoleSconto: DiscountRule[], piano?: DisegnoCommercialeFv | null) {
  const a = analisiPropostaFv(data);
  const watt = potenzaPropostaFv(data, listino);
  const consumo = Number(data.consumo_annuo_kwh), resa = stimaProduzioneFv({ ...data, potenza_kwp: 1 });
  if (data.kit_bundle_id || data.tetto_mock || !Number.isFinite(watt) || watt <= 0 || !Number.isFinite(consumo) || consumo <= 0 || !Number.isFinite(resa) || resa <= 0) return null;
  const riferimento = Math.ceil(consumo * (1 + a.profilo.aumentoConsumiPct / 100) / resa * 1000 / watt);
  const massimo = piano ? piano.pannelli.length : Math.min(2000, Math.max(1, riferimento));
  if (!Number.isInteger(massimo) || massimo < 1 || massimo > 2000) return null;
  const oreFalda = new Map((piano?.mappa?.solare ?? piano?.soleFalde)?.map(f => [f.faldaId, f.ore]) ?? []);
  const posa = piano ? [...piano.pannelli].sort((x, y) => (oreFalda.get(y.faldaId) ?? 0) - (oreFalda.get(x.faldaId) ?? 0)) : [];
  const sole = resaMappaFv(piano ?? data.layout_overlay);
  const energetica = consigliaModuliFv({ massimo, watt, consumoAnnuo: consumo, resaKwhKwp: resa, profilo: a.profilo, obiettivo: a.obiettivo, copertura: a.coperturaObiettivo, profiloSolare: sole?.profiloSolare, pesiProduzioneMensili: sole?.pesiMensili });
  if (!energetica) return null;
  const costoConfermato = data.costo_kwh_attuale != null && Number.isFinite(data.costo_kwh_attuale) && data.costo_kwh_attuale >= 0;
  // Stessa posa e stessa capacità danno lo stesso bilancio anche se il prezzo cambia.
  const bilanci = new Map<string, ReturnType<typeof simulaEnergiaFv>>();
  const disegni = new Map<number, ReturnType<typeof datiDalDisegno>>();
  function disegno(n: number) {
    if (!piano) return { layout_overlay: { modalita: "senza_mappa" as const }, numero_pannelli_scelti: n, potenza_kwp: n * watt / 1000 };
    const trovato = disegni.get(n);
    if (trovato) return trovato;
    const disegno = datiDalDisegno({ ...piano, pannelli: posa.slice(0, n) }, watt, data.prodotti_extra);
    disegni.set(n, disegno);
    return disegno;
  }
  const costruisci = (n: number, batteria?: ArticoloFv): Omit<PropostaImpiantoFv, "id"> => {
    const conAccumulo = !!batteria, capacita = conAccumulo ? capacitaBatterieFv(batteria, data.dettagli_componenti) : 0;
    const prezzoCorpoDaRivedere = (data.prezzo_vendita_manuale ?? 0) > 0 &&
      (n !== data.numero_pannelli_scelti || conAccumulo !== data.con_accumulo || (conAccumulo && String(batteria.id) !== data.accumulo_id));
    const configurazione: WizardData = {
      ...data,
      ...disegno(n),
      con_accumulo: conAccumulo, capacita_accumulo_kwh: capacita, accumulo_id: batteria ? String(batteria.id) : null,
      ...(prezzoCorpoDaRivedere ? { prezzo_vendita_manuale: null } : {}),
    };
    const mappa = resaMappaFv(configurazione.layout_overlay);
    const righe = righeComponentiFv(configurazione, listino);
    const potenzaAccumuloKw = potenzaBatterieFv(righe);
    const chiave = [n, capacita, potenzaAccumuloKw].join("/");
    const flussi = bilanci.get(chiave) ?? simulaEnergiaFv({ consumoAnnuo: consumo, produzioneAnnua: stimaProduzioneFv(configurazione), batteriaKwh: capacita, potenzaAccumuloKw,
      costoEvitabileKwh: costoConfermato ? data.costo_kwh_attuale! : 0, prezzoImmissione: a.prezzoImmissione, profilo: a.profilo,
      profiloSolare: mappa?.profiloSolare, pesiProduzioneMensili: mappa?.pesiMensili });
    bilanci.set(chiave, flussi);

    const prezziConfermati = !!data.inverter_id && righe.some(r => r.categoria === "inverter") && righe.some(r => r.categoria === "pannello") &&
      righe.every(r => Number.isFinite(r.prezzo_unitario_vendita) && r.prezzo_unitario_vendita > 0) && (!conAccumulo || righe.some(r => r.categoria === "accumulo"));
    const totale = prezziConfermati && !prezzoCorpoDaRivedere ? anteprimaFotovoltaico(configurazione, { listino, regoleSconto, impiantoConfigurato: true }).totaleDocumento : null;
    const prezzo = totale != null && Number.isFinite(totale) && totale > 0 ? totale : null;
    const posaValorizzata = (configurazione.prezzo_vendita_manuale ?? 0) > 0 || data.manodopera_righe.some(r => r.ore > 0 && r.tariffa_oraria_vendita > 0);
    const beneficio = costoConfermato ? flussi.risparmioAcquisti + flussi.ricaviImmissione : null;
    const rientro = posaValorizzata && prezzo != null && beneficio != null && beneficio > 0 ? prezzo / beneficio : null;
    const saldo10 = posaValorizzata && prezzo != null && beneficio != null ? beneficio * 10 - prezzo : null;
    return { configurazione, flussi, prezzo, beneficio, posaValorizzata, rientro, saldo10, prezzoCorpoDaRivedere };
  };
  // Tutte le taglie fino a 40; oltre, un campione esplicito più la taglia energetica.
  const quantita = new Set<number>([1, massimo, energetica.consigliati, Math.max(1, Math.min(massimo, Math.round(data.numero_pannelli_scelti || 1)))]);
  for (let i = 1; i <= Math.min(massimo, 40); i++) quantita.add(Math.max(1, Math.round(i * massimo / Math.min(massimo, 40))));
  let valutate: Omit<PropostaImpiantoFv, "id">[];
  try { valutate = [...quantita].sort((a, b) => a - b).map(n => costruisci(n)); }
  catch { return null; }
  // Sugli impianti grandi rifinisce l'intervallo attorno alla migliore
  // taglia campionata, senza simulare ogni numero da 1 a 2.000.
  if (massimo > 40) {
    const iniziali = valutate.filter(s => s.saldo10 != null);
    const centro = a.obiettivo === "spesa" && iniziali.length
      ? iniziali.reduce((best, s) => s.saldo10! > best.saldo10! ? s : best)
      : a.obiettivo === "copertura"
        ? valutate.find(s => s.flussi.coperturaConsumi >= a.coperturaObiettivo)
        : a.obiettivo === "autoconsumo" ? valutate.filter(s => s.flussi.quotaProduzioneUsata >= .7).at(-1) : undefined;
    if (centro) {
      const n = centro.configurazione.numero_pannelli_scelti;
      const raggio = Math.ceil(massimo / 40);
      for (let i = Math.max(1, n - raggio); i <= Math.min(massimo, n + raggio); i++) {
        if (!quantita.has(i)) {
          try { valutate.push(costruisci(i)); } catch { return null; }
        }
      }
      valutate.sort((x, y) => x.configurazione.numero_pannelli_scelti - y.configurazione.numero_pannelli_scelti);
    }
  }
  const conPrezzi = valutate.filter(s => s.saldo10 != null);
  const massimaCopertura = Math.max(...valutate.map(s => s.flussi.coperturaConsumi));
  const massimoAutoconsumo = Math.max(...valutate.map(s => s.flussi.autoconsumo));
  const energetiche = a.obiettivo === "autoconsumo"
    ? valutate.filter(s => s.flussi.quotaProduzioneUsata >= .7).at(-1) ?? valutate[0]
    : a.obiettivo === "copertura"
    ? valutate.find(s => s.flussi.coperturaConsumi >= a.coperturaObiettivo) ?? valutate.reduce((best, s) => s.flussi.coperturaConsumi > best.flussi.coperturaConsumi ? s : best)
    : valutate.find(s => s.flussi.autoconsumo >= massimoAutoconsumo * .98) ?? valutate.at(-1)!;
  const migliore = conPrezzi.length && a.obiettivo === "spesa"
    ? conPrezzi.reduce((best, s) => s.saldo10! > best.saldo10! ? s : best)
    : energetiche;
  const contenuta = valutate.find(s => s.configurazione.numero_pannelli_scelti <= migliore.configurazione.numero_pannelli_scelti &&
    (s.beneficio != null && migliore.beneficio != null ? s.beneficio >= migliore.beneficio * .6 : s.flussi.autoconsumo >= migliore.flussi.autoconsumo * .6)) ?? migliore;
  const target = consumo / 365 * .5;
  const confrontate = listino.accumuli
    .map(b => ({ b, kwh: capacitaBatterieFv(b, data.dettagli_componenti) }))
    .filter(x => x.kwh > 0 && x.kwh <= 100000)
    .sort((x, y) => Number(y.b.id === data.accumulo_id) - Number(x.b.id === data.accumulo_id)
      || Math.abs(x.kwh - target) - Math.abs(y.kwh - target))
    .map(x => x.b);
  const conAccumulo = confrontate.flatMap(b => { try { return [costruisci(migliore.configurazione.numero_pannelli_scelti, b)]; } catch { return []; } });
  const prezzate = conAccumulo.filter(s => s.saldo10 != null);
  const accumulo = prezzate.length ? prezzate.reduce((best, s) => s.saldo10! > best.saldo10! ? s : best) : conAccumulo[0];
  const proposte: PropostaImpiantoFv[] = [{ ...contenuta, id: "contenuta" }, { ...migliore, id: "consigliata" }];
  if (accumulo) proposte.push({ ...accumulo, id: "accumulo", ...(accumulo.saldo10 != null && migliore.saldo10 != null && accumulo.prezzo != null && migliore.prezzo != null && accumulo.beneficio != null && migliore.beneficio != null ? {
    incrementoAccumulo: { costo: accumulo.prezzo - migliore.prezzo, beneficio: accumulo.beneficio - migliore.beneficio,
      saldo10: (accumulo.beneficio - migliore.beneficio) * 10 - (accumulo.prezzo - migliore.prezzo) },
  } : {}) });
  return { proposte, batterieConfrontate: prezzate.length, confronti: valutate.length, massimo, senzaMappa: !piano,
    obiettivoRaggiunto: a.obiettivo === "copertura" ? massimaCopertura >= a.coperturaObiettivo : a.obiettivo === "autoconsumo" ? migliore.flussi.quotaProduzioneUsata >= .7 : true,
    criterio: conPrezzi.length && a.obiettivo === "spesa"
    ? "Saldo semplice a 10 anni più alto tra le taglie confrontate, con prezzi delle voci inserite e posa valorizzata. Tariffe costanti; incentivi, manutenzione e costo del denaro esclusi."
    : energetica.criterio, prezziDisponibili: conPrezzi.length > 0 };
}
