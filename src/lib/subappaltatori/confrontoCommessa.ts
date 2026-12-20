import {
  riepilogoContratto,
  type ContrattoPerRiepilogo,
  type SalPerRiepilogo,
  type FatturaPerRiepilogo,
  type RitenutaPerRiepilogo,
} from "./riconciliazioneContratto";
import {
  riepilogoVoceSub,
  vociDaAllegato,
  type MisuraSub,
  type QuadroSub,
} from "./lavoriMisure";

export interface BaseSub {
  budget: number | null;
  offerta: number | null;
  versione: number;
  motivo: string;
  inserito_il: string;
}
export interface DatiConfronto {
  contratto: ContrattoPerRiepilogo & { elenco_lavori: unknown };
  sal: (SalPerRiepilogo & { data_emissione?: string })[];
  fatture: (FatturaPerRiepilogo & { numero_fattura?: string })[];
  ritenute: RitenutaPerRiepilogo[];
  varianti: {
    id: string;
    importo_prima: number;
    oneri_prima: number;
    importo_dopo: number;
    oneri_dopo: number;
    motivo: string;
    created_at: string;
  }[];
  quadri: QuadroSub[];
  misure: MisuraSub[];
  storico: BaseSub[];
}

const euro = (n: number) => Math.round(n * 100) / 100;
export function confrontoCommessa(d: DatiConfronto) {
  const conto = riepilogoContratto(d.contratto, d.sal, d.fatture, d.ritenute);
  const imponibiliCompleti = d.fatture.every(
    (f) => f.stato === "rifiutata" || f.imponibile_totale != null,
  );
  const base = d.storico[0];
  const prima = d.varianti[0];
  const iniziale = prima
    ? euro(Number(prima.importo_prima) + Number(prima.oneri_prima ?? 0))
    : conto.valore;
  const quadro = d.quadri[0];
  let indice = 0;
  const voci =
    quadro?.voci ??
    vociDaAllegato(
      d.contratto.elenco_lavori,
      d.contratto.importo_contrattuale,
      () => "allegato-" + ++indice,
    ) ??
    [];
  const perVoce = new Map<string, MisuraSub[]>();
  const fuoriQuadro: MisuraSub[] = [];
  const ids = new Set(voci.map((v) => v.id));
  for (const m of d.misure) {
    if (m.stato === "annullata") continue;
    if (!quadro || m.quadro_id !== quadro.id || !ids.has(m.voce_id)) {
      fuoriQuadro.push(m);
      continue;
    }
    const gruppo = perVoce.get(m.voce_id) ?? [];
    gruppo.push(m);
    perVoce.set(m.voce_id, gruppo);
  }
  const righe = voci.map((voce) => {
    const misure = perVoce.get(voce.id) ?? [];
    const esito = quadro ? riepilogoVoceSub(voce, misure) : null;
    return {
      voce,
      misure,
      esito,
      previsto: euro(voce.quantita * voce.prezzo),
      dichiarata: quadro
        ? misure.reduce((s, m) => s + Number(m.quantita_dichiarata), 0)
        : null,
      eccedenza: esito ? Math.max(0, esito.riconosciuta - voce.quantita) : null,
    };
  });
  return {
    conto,
    iniziale,
    righe,
    fuoriQuadro,
    imponibiliCompleti,
    varianti: euro(conto.valore - iniziale),
    deltaBudget: base?.budget == null ? null : euro(conto.valore - base.budget),
    deltaOfferta:
      base?.offerta == null ? null : euro(conto.valore - base.offerta),
    daVerificare: euro(conto.eseguito - conto.approvato),
    extra: Math.max(0, euro(conto.approvato - conto.valore)),
  };
}

export function importoFacoltativo(raw: string): number | null {
  const testo = raw.trim();
  if (!testo) return null;
  if (!/^\d{1,12}([,.]\d{1,2})?$/.test(testo))
    throw new Error(
      "Usa solo cifre e al massimo due decimali, senza separatori delle migliaia.",
    );
  return Number(testo.replace(",", "."));
}
