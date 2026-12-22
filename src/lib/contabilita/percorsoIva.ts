/**
 * Il percorso guidato dell'IVA nella Contabilità generale (23/11/2026).
 *
 * Un solo calcolo vuol dire un solo ordine: impostazioni → date di ricezione degli acquisti →
 * documenti completi → LIPE confermata periodo per periodo → registrazione in contabilità → F24.
 * Prima ogni pezzo stava in una pagina diversa e nessuno diceva quale mancava; qui ogni passo
 * dice se è fatto, che cosa manca e dove si fa.
 */
import { mesiInLettere, type DocumentoSenzaImporti } from "./controlloIva";

export type StatoPasso = "fatto" | "da_fare" | "avviso" | "in_attesa";
export type DestinazionePasso = "impostazioni" | "ricezione" | "lipe" | "giroconto" | "f24";

export interface PassoIva {
  chiave: "impostazioni" | "ricezione" | "documenti" | "lipe" | "contabilita" | "f24";
  titolo: string;
  stato: StatoPasso;
  dettaglio: string;
  /** `periodo`: quale liquidazione aprire (1-12 o 1-4); per il registro F24, il mese da mostrare. */
  azione?: { etichetta: string; vai: DestinazionePasso; periodo?: number };
}

export interface LipeConfermata {
  dal: string;
  al: string;
  daVersare: boolean;
  /** Nessuna IVA a debito né a credito: non ha una scrittura da fare. */
  senzaIva?: boolean;
}

/** I codici tributo dei versamenti periodici: 6001-6012 per i mesi, 6031-6034 per i trimestri. */
export const TRIBUTI_IVA_PERIODICI: string[] = [
  ...Array.from({ length: 12 }, (_, i) => String(6001 + i)),
  ...[1, 2, 3, 4].map((q) => String(6030 + q)),
];

export interface DatiPercorsoIva {
  impostazioniCompilate: boolean;
  periodicita: "mensile" | "trimestrale" | null;
  acquistiSenzaRicezione: number;
  senzaImporti: readonly DocumentoSenzaImporti[];
  /** null: la lista delle LIPE non si può leggere (permessi): il passo resta senza conteggio. */
  lipe: readonly LipeConfermata[] | null;
  /** Quante delle LIPE confermate hanno già il giroconto in contabilità. */
  lipeRegistrate: number;
  /** I versamenti periodici nel registro F24, senza gli annullati. */
  f24Iva: ReadonlyArray<{ codice: string; pagato: boolean }> | null;
}

const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

/** I periodi dell'anno già finiti a `oggi` (ISO), come li conta la LIPE. */
export function periodiFiniti(anno: number, periodicita: "mensile" | "trimestrale", oggi: string) {
  const fine = (m: number) => new Date(Date.UTC(anno, m, 0)).toISOString().slice(0, 10);
  const mm = (m: number) => String(m).padStart(2, "0");
  const tutti = periodicita === "mensile"
    ? MESI.map((nome, i) => ({ dal: `${anno}-${mm(i + 1)}-01`, al: fine(i + 1), nome: `${nome} ${anno}` }))
    : [1, 2, 3, 4].map((t) => ({ dal: `${anno}-${mm(t * 3 - 2)}-01`, al: fine(t * 3), nome: `${t}° trimestre ${anno}` }));
  return tutti.filter((p) => p.al < oggi);
}

/** Il periodo di una LIPE: mese 1-12 o trimestre 1-4, col suo codice tributo e il suo nome. */
function periodoLipe(l: { dal: string; al: string }) {
  const mese = Number(l.al.slice(5, 7)), mensile = l.dal.slice(0, 7) === l.al.slice(0, 7);
  const numero = mensile ? mese : mese / 3;
  return { numero, codice: String((mensile ? 6000 : 6030) + numero), nome: mensile ? MESI[mese - 1] : `${numero}° trimestre` };
}
/** Il mese in cui il registro F24 tiene quel tributo: per i trimestri è l'ultimo. */
const meseDelTributo = (codice: string) => (Number(codice) > 6030 ? (Number(codice) - 6030) * 3 : Number(codice) - 6000);
/** «di febbraio», «del 1° trimestre». */
const diPeriodo = (nome: string) => `${/^\d/.test(nome) ? "del" : "di"} ${nome}`;

const plurale = (n: number, uno: string, molti: string) => `${n} ${n === 1 ? uno : molti}`;

export function percorsoIva(d: DatiPercorsoIva, anno: number, oggi: string): PassoIva[] {
  const passi: PassoIva[] = [];
  passi.push(d.impostazioniCompilate
    ? { chiave: "impostazioni", titolo: `Impostazioni IVA ${anno}`, stato: "fatto", dettaglio: `Liquidazione ${d.periodicita ?? ""}`.trim() }
    : { chiave: "impostazioni", titolo: `Impostazioni IVA ${anno}`, stato: "da_fare",
        dettaglio: "Mensile o trimestrale, regime e credito dell'anno prima: senza, la liquidazione non si calcola.",
        azione: { etichetta: "Compila", vai: "impostazioni" } });

  passi.push(d.acquistiSenzaRicezione === 0
    ? { chiave: "ricezione", titolo: "Date di ricezione degli acquisti", stato: "fatto", dettaglio: "Ogni fattura ricevuta ha la sua data" }
    : { chiave: "ricezione", titolo: "Date di ricezione degli acquisti", stato: "da_fare",
        dettaglio: `${plurale(d.acquistiSenzaRicezione, "fattura ricevuta è", "fatture ricevute sono")} senza data di ricezione SDI: la LIPE non sa in che mese detrarle. Dichiarala nel registro acquisti, oppure conferma quei mesi coi totali dei registri.`,
        azione: { etichetta: "Registro acquisti", vai: "ricezione" } });

  const emesse = d.senzaImporti.filter((x) => x.lato === "emesse").length;
  const ricevute = d.senzaImporti.length - emesse;
  passi.push(d.senzaImporti.length === 0
    ? { chiave: "documenti", titolo: "Documenti completi", stato: "fatto", dettaglio: "Imponibile e IVA su ogni fattura" }
    : { chiave: "documenti", titolo: "Documenti completi", stato: "avviso",
        dettaglio: `${[emesse ? plurale(emesse, "emessa", "emesse") : "", ricevute ? plurale(ricevute, "ricevuta", "ricevute") : ""].filter(Boolean).join(" e ")} col solo totale (${mesiInLettere(d.senzaImporti.map((x) => x.data))}): la loro IVA non è nelle scritture. Completale con l'XML, o conferma quei mesi coi totali dei registri.` });

  const finiti = d.periodicita ? periodiFiniti(anno, d.periodicita, oggi) : [];
  const confermate = new Set((d.lipe ?? []).map((l) => l.dal));
  const prossimo = finiti.find((p) => !confermate.has(p.dal));
  if (!d.impostazioniCompilate) {
    passi.push({ chiave: "lipe", titolo: "Liquidazioni periodiche (LIPE)", stato: "in_attesa", dettaglio: "Dopo le impostazioni" });
  } else if (d.lipe === null) {
    passi.push({ chiave: "lipe", titolo: "Liquidazioni periodiche (LIPE)", stato: "da_fare", dettaglio: "Conferma ogni periodo nella liquidazione periodica.",
      azione: { etichetta: "Apri", vai: "lipe" } });
  } else {
    const fatte = finiti.filter((p) => confermate.has(p.dal)).length;
    passi.push(prossimo
      ? { chiave: "lipe", titolo: "Liquidazioni periodiche (LIPE)", stato: "da_fare",
          dettaglio: `${fatte} di ${finiti.length} periodi già finiti confermati. Prossimo: ${prossimo.nome}.`,
          azione: { etichetta: `Conferma ${prossimo.nome.replace(` ${anno}`, "")}`, vai: "lipe", periodo: periodoLipe(prossimo).numero } }
      : { chiave: "lipe", titolo: "Liquidazioni periodiche (LIPE)", stato: "fatto",
          dettaglio: finiti.length ? `${finiti.length} di ${finiti.length} periodi già finiti confermati` : "Nessun periodo ancora finito" });
  }

  const nLipe = d.lipe?.length ?? 0;
  const daRegistrare = Math.max(0, (d.lipe ?? []).filter((l) => !l.senzaIva).length - d.lipeRegistrate);
  passi.push(nLipe === 0
    ? { chiave: "contabilita", titolo: "Registrazione in contabilità", stato: "in_attesa", dettaglio: "Si registra la LIPE confermata" }
    : daRegistrare > 0
      ? { chiave: "contabilita", titolo: "Registrazione in contabilità", stato: "da_fare",
          dettaglio: `${plurale(daRegistrare, "LIPE confermata da registrare", "LIPE confermate da registrare")}: il giroconto porta l'IVA su Erario c/IVA.`,
          azione: { etichetta: "Registra", vai: "giroconto" } }
      : { chiave: "contabilita", titolo: "Registrazione in contabilità", stato: "fatto", dettaglio: `${plurale(nLipe, "liquidazione registrata", "liquidazioni registrate")}` });

  const daVersare = (d.lipe ?? []).filter((l) => l.daVersare).map(periodoLipe);
  const f24 = d.f24Iva;
  // Quali periodi, non solo quanti: il pulsante apre la liquidazione da cui l'F24 si crea, o il mese dov'è da pagare.
  const senzaF24 = f24 ? daVersare.filter((l) => !f24.some((x) => x.codice === l.codice)) : [];
  const daPagare = (f24 ?? []).filter((x) => !x.pagato);
  passi.push(!f24 || (daVersare.length === 0 && daPagare.length === 0)
    ? { chiave: "f24", titolo: "Versamenti F24", stato: nLipe === 0 ? "in_attesa" : "fatto", dettaglio: nLipe === 0 ? "Dopo la LIPE" : "Nessun F24 IVA da pagare" }
    : daPagare.length + senzaF24.length > 0
      ? { chiave: "f24", titolo: "Versamenti F24", stato: "da_fare",
          dettaglio: [daPagare.length ? `${daPagare.length} F24 IVA da pagare` : "", senzaF24.length ? `${plurale(senzaF24.length, "liquidazione da versare senza F24", "liquidazioni da versare senza F24")}` : ""].filter(Boolean).join(" · "),
          azione: senzaF24.length
            ? { etichetta: `Crea l'F24 ${diPeriodo(senzaF24[0].nome)}`, vai: "lipe", periodo: senzaF24[0].numero }
            : { etichetta: "Apri F24", vai: "f24", periodo: Math.min(...daPagare.map((x) => meseDelTributo(x.codice))) } }
      : { chiave: "f24", titolo: "Versamenti F24", stato: "fatto", dettaglio: `${plurale(f24.length, "F24 IVA pagato", "F24 IVA pagati")}` });
  return passi;
}

/** Il primo passo da fare (gli avvisi non fermano il percorso). */
export function passoAttuale(passi: readonly PassoIva[]): PassoIva | undefined {
  return passi.find((p) => p.stato === "da_fare");
}
