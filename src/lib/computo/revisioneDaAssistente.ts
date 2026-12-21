import { preparaComputoMcp } from "./bozzaDaAssistente";
import {
  arrotondaDecimale,
  type BozzaComputo,
  calcolaVoce,
  leggiBozzaComputo,
  rettificaQuantitaMisurata,
  type VoceEditor,
} from "./editorNativo";
import {
  fotografaRevisione,
  MAX_REVISIONI,
  prossimaRevisione,
} from "./revisioniComputo";
import { riepilogoElencoComputo } from "./totaleComputo";

type Intervento = {
  sconto_percentuale?: number;
  aggiungi?: {
    nome: string;
    capitolo: string;
    unita: string;
    quantita: number;
    prezzo_unitario: number;
    iva?: number;
  }[];
  modifiche?: {
    descrizione?: string;
    voce_id: string;
    quantita?: number;
    prezzo_unitario?: number;
    iva?: number;
  }[];
};

function importiComputo(b: BozzaComputo) {
  const totale = riepilogoElencoComputo(b);
  if (
    !totale || totale.iva == null ||
    !Number.isSafeInteger(Math.round(totale.totale * 100)) ||
    b.voci.some((v) => calcolaVoce(v).errori.length)
  ) throw Error("Computo incompleto");
  return totale;
}

// Solo campi commerciali. Non serializzare mai la voce completa, neanche nello storico.
function rigaPubblica(v: VoceEditor) {
  const { quantita, prezzo, importo } = calcolaVoce(v);
  return {
    voce_id: v.id,
    capitolo: v.capitolo,
    descrizione: v.descrizione.slice(0, 500),
    unita: v.unita,
    quantita,
    prezzo_unitario: prezzo,
    importo,
    iva: v.iva || null,
    opzionale: v.opzionale,
    detrazione: v.detrazione,
    misure: v.misure.length,
  };
}

export function dettaglioComputoMcp(raw: unknown, offset: number) {
  const b = leggiBozzaComputo(JSON.stringify(raw));
  return {
    titolo: b.titolo,
    committente: b.committente,
    numero: b.numero,
    iva_predefinita: b.ivaAliquota,
    modalita_iva: b.ivaModalita,
    importi: riepilogoElencoComputo(b),
    capitoli_esclusi: b.capitoliEsclusiPdf,
    storico: b.revisioni.map((r) => ({
      nome: r.nome,
      data: r.data,
      lavori: r.totale,
    })),
    numero_voci: b.voci.length,
    voci: b.voci.slice(offset, offset + 25).map(rigaPubblica),
    prossimo_cursore: offset + 25 < b.voci.length ? offset + 25 : null,
  };
}

export function revisioneComputoMcp(raw: unknown, richiesta: Intervento) {
  const b = leggiBozzaComputo(JSON.stringify(raw));
  const prima = importiComputo(b);
  if (
    b.revisioni.length >= MAX_REVISIONI || b.commessaOrigine ||
    b.fontePlanimetria || b.piantaOrigine
  ) {
    throw Error("Aprire in editor");
  }
  const revisione = fotografaRevisione(b, prossimaRevisione(b.revisioni));
  const viste = new Set<string>();
  const differenze = [];
  for (const r of richiesta.modifiche ?? []) {
    const v = b.voci.find((x) => x.id === r.voce_id);
    if (
      !v || viste.has(v.id) || v.progressione_dati || v.daQuantificare ||
      v.opzionale || v.chiavePlanimetria ||
      b.capitoliEsclusiPdf.includes(v.capitolo.trim() || "Opere edili")
    ) throw Error("Voce non modificabile");
    viste.add(v.id);
    const iniziale = rigaPubblica(v);
    if (r.descrizione != null) {
      if (!r.descrizione.trim() || v.descrizione.length > 500) {
        throw Error("Descrizione non valida");
      }
      v.descrizione = r.descrizione.trim();
      delete v.verifica;
      v.fonte = "";
      if (v.provenienza_prezzo) v.provenienza_prezzo.manualOverride = true;
    }
    if (r.quantita != null) {
      if (r.quantita <= 0 || v.corpo || v.misure.some((m) => m.dallaPianta)) {
        throw Error("Quantità vincolata");
      }
      if (v.misure.length) {
        v.misure = rettificaQuantitaMisurata(
          v,
          v.detrazione ? -r.quantita : r.quantita,
        );
      } else v.quantita = String(r.quantita);
      if (Math.abs(calcolaVoce(v).quantita ?? 0) !== r.quantita) {
        throw Error("Precisione non supportata");
      }
    }
    if (
      r.prezzo_unitario != null &&
      r.prezzo_unitario !== iniziale.prezzo_unitario
    ) {
      v.prezzo = String(r.prezzo_unitario);
      delete v.verifica;
      v.fonte = "";
      if (v.provenienza_prezzo) v.provenienza_prezzo.manualOverride = true;
    }
    if (r.iva != null) {
      if (b.ivaModalita !== "applicata") throw Error("IVA non applicata");
      v.iva = String(r.iva);
    }
    const finale = rigaPubblica(v);
    if (JSON.stringify(iniziale) === JSON.stringify(finale)) {
      throw Error("Riga invariata");
    }
    differenze.push({ prima: iniziale, dopo: finale });
  }
  const aggiunte = [];
  if (richiesta.aggiungi?.length) {
    if (b.ivaModalita !== "applicata") throw Error("IVA da verificare");
    const nuove = preparaComputoMcp({
      cliente_nome: b.committente,
      voci: richiesta.aggiungi,
    }, []).payload.voci;
    for (const voce of nuove) {
      if (b.capitoliEsclusiPdf.includes(voce.capitolo)) {
        throw Error("Capitolo escluso");
      }
      b.voci.push(voce);
      // L'identificativo definitivo è assegnato alla conferma.
      const { voce_id: _id, ...pubblica } = rigaPubblica(voce);
      aggiunte.push(pubblica);
    }
  }
  if (richiesta.sconto_percentuale != null) {
    b.sconto = richiesta.sconto_percentuale === 0
      ? { tipo: "nessuno", valore: "", descrizione: "" }
      : {
        tipo: "percentuale",
        valore: String(richiesta.sconto_percentuale),
        descrizione: "",
      };
  }
  const dopo = importiComputo(b);
  if (!aggiunte.length && !differenze.length && prima.sconto === dopo.sconto) {
    throw Error("Nessuna variazione");
  }
  b.revisioni.push(revisione);
  const payload = leggiBozzaComputo(JSON.stringify(b));
  return {
    payload,
    confronto: {
      prima,
      dopo,
      differenze,
      aggiunte,
      delta: arrotondaDecimale(dopo.totale - prima.totale),
      fotografia: revisione.nome,
    },
  };
}
