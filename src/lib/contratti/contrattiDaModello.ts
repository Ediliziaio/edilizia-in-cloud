/** I dati di testata del contratto di manutenzione e di quello di lavoro (22/12/2026), dalle schede che li conoscono già. */
import type { DocumentoDaModello } from "@/components/condizioni/ContrattoDaModelloDialog";
import type { DatiAutomatici } from "@/lib/condizioni/campi";
import { committenteDa } from "@/lib/contratti/contrattoCliente";
import { euroContratto } from "@/lib/subappaltatori/contrattoSubappaltoHtml";

const testo = (v: unknown): string => String(v ?? "").trim();
const giorno = (iso: string | null | undefined): string => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");
const righe = (r: Array<[string, string]>): Array<[string, string]> => r.filter(([, v]) => v);

interface Uscita { documento: DocumentoDaModello; dati: DatiAutomatici; noti: Record<string, unknown>; iniziali: Record<string, string> }

/** Solo quello che c'è: un campo vuoto resta una riga da riempire. */
const scritti = (v: Record<string, string | null | undefined>): Record<string, string> =>
  Object.fromEntries(Object.entries(v).map(([k, x]) => [k, testo(x)] as const).filter(([, x]) => x));

export function datiContrattoManutenzione({ contratto: c, impianto: i, conImporto }: {
  contratto: { nome_contratto: string; data_inizio: string; data_scadenza: string | null; importo_canone: number | null; tipo_fatturazione: string | null; rinnovo_automatico: boolean | null };
  impianto: { tipo_impianto: string; marca: string | null; modello: string | null; matricola: string | null; customer?: Record<string, unknown> | null } | null | undefined;
  /** Il canone esce solo se c'è e se chi stampa può vedere gli importi; altrimenti resta la riga da riempire. */
  conImporto: boolean;
}): Uscita {
  const cliente = committenteDa(i?.customer);
  const canone = conImporto && c.importo_canone != null ? Number(c.importo_canone) : null;
  return {
    documento: {
      titolo: "Contratto di manutenzione", sottotitolo: [c.nome_contratto, giorno(c.data_inizio) && `dal ${giorno(c.data_inizio)}`].filter(Boolean).join("  ·  "),
      etichettaImpresa: "MANUTENTORE", etichettaControparte: "Cliente", committente: cliente,
      cantiere: righe([["Impianto", [i?.tipo_impianto?.replace(/_/g, " "), i?.marca, i?.modello].map(testo).filter(Boolean).join(" ")], ["Matricola", testo(i?.matricola)],
        ["Durata", [giorno(c.data_inizio) && `dal ${giorno(c.data_inizio)}`, giorno(c.data_scadenza) && `al ${giorno(c.data_scadenza)}`].filter(Boolean).join(" ")],
        ["Rinnovo", c.rinnovo_automatico ? "previsto" : ""]]),
      economico: { titolo: "Canone", righe: [{ label: ["Canone", testo(c.tipo_fatturazione)].filter(Boolean).join(" "), valore: canone === null ? "__________" : euroContratto(canone), forte: true }] },
      firme: { sinistra: "Il Manutentore", destra: "Il Cliente" },
    },
    dati: { quote: { client_name: cliente.nome, client_address: cliente.indirizzo, created_at: undefined } },
    noti: { cliente_codice_fiscale: cliente.codiceFiscale },
    iniziali: scritti({
      data_inizio: c.data_inizio?.slice(0, 10), data_scadenza: c.data_scadenza?.slice(0, 10), data_fine: c.data_scadenza?.slice(0, 10),
      matricola: i?.matricola, importo_canone: canone === null ? null : String(canone),
    }),
  };
}

export function datiContrattoLavoro(p: {
  nome: string; cognome: string; codice_fiscale?: string | null; indirizzo?: string | null; cap_residenza?: string | null; citta_residenza?: string | null;
  data_nascita?: string | null; luogo_nascita?: string | null; mansione?: string | null; data_assunzione?: string | null;
}): Uscita {
  const nome = [p.nome, p.cognome].map(testo).filter(Boolean).join(" ");
  const indirizzo = [testo(p.indirizzo), [p.cap_residenza, p.citta_residenza].map(testo).filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return {
    documento: {
      titolo: "Contratto di lavoro", sottotitolo: nome, etichettaImpresa: "DATORE DI LAVORO", etichettaControparte: "Lavoratore",
      committente: { nome, indirizzo, codiceFiscale: testo(p.codice_fiscale) || undefined },
      cantiere: righe([["Nascita", [testo(p.luogo_nascita), giorno(p.data_nascita)].filter(Boolean).join(", ")], ["Mansione", testo(p.mansione)], ["Assunzione", giorno(p.data_assunzione)]]),
      economico: { titolo: "", righe: [] },
      firme: { sinistra: "Il Datore di lavoro", destra: "Il Lavoratore" },
    },
    dati: { quote: { client_name: nome, client_address: indirizzo } },
    noti: { cliente_codice_fiscale: p.codice_fiscale },
    iniziali: scritti({
      codice_fiscale: p.codice_fiscale, codice_fiscale_lavoratore: p.codice_fiscale, mansione: p.mansione, luogo_nascita: p.luogo_nascita,
      data_nascita: p.data_nascita, data_assunzione: p.data_assunzione, data_inizio: p.data_assunzione,
    }),
  };
}
