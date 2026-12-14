import { specialita, type IdIntervento } from "./settori";
import type { TetEditorialContent, TetEditorialPair } from "./fullTettiFactory";
import type { RstComputoVoce } from "@/types/ristrutturazione";

const common = (id: string) => "/pdf-stock/comune/" + id + ".jpg";
const photos = [
  "tavola-controlli",
  "protezione-ambienti",
  "controllo-finale",
  "consegna-documenti",
  "tavola-prima-durante-dopo",
  "tavola-cosa-comprende",
  "giro-consegna",
];
const [, protection, control, documents, record, scope, closing] =
  photos.map(common);
type Model = (typeof specialita)[number];
type Row = [string, string, RstComputoVoce["unita_misura"], number, number];

/** Illustrative quantities are confined to the preview. */
export function esempioSettore(s: Model): Row[] {
  const scale = s.price * s.quantity;
  return [
    ["Avvio", s.area.start, "corpo", 1, Math.max(30, Math.round(scale * 0.03))],
    ["Intervento", s.title + " · " + s.focus, s.unit, s.quantity, s.price],
    [
      "Verifiche",
      s.area.end,
      "corpo",
      1,
      Math.max(25, Math.round(scale * 0.012)),
    ],
    [
      "Consegna",
      "Riepilogo delle attività e delle quantità effettive",
      "corpo",
      1,
      35,
    ],
  ];
}

function content(s: Model): TetEditorialContent {
  const a = s.area;
  const detail = s.focus + ".";
  const checks: TetEditorialPair[] = [
    ["Prima di iniziare", a.survey + "."],
    ["Punto di controllo", detail],
    ["Alla consegna", a.end + "."],
  ];
  const limit = a.extra + ".";
  const schedule: TetEditorialPair[] = [
    ["Avvio", a.start + "."],
    ["Conferma delle scelte", detail],
    ["Esecuzione", s.title + " secondo le voci approvate."],
    ["Chiusura", a.end + "."],
  ];
  const unit = {
    mq: "metri quadrati",
    mc: "metri cubi",
    ml: "metri lineari",
    cad: "unità",
    kg: "chilogrammi",
    corpo: "importo a corpo",
    h: "ore",
  }[s.unit];
  return {
    title: s.title,
    eyebrow: a.title,
    subtitle: a.summary,
    cover: s.cover,
    closingPhoto: closing,
    images: photos.map((name, i) => ({
      url: i === 0 ? s.cover : common(name),
      name: [
        "Metodo",
        "Organizzazione",
        "Controlli",
        "Documenti",
        "Fasi",
        "Ambito",
        "Consegna",
      ][i],
    })),
    needs: [
      ["Dati di partenza", a.survey + "."],
      ["Scelte da confermare", detail],
    ],
    solution: [
      ["Intervento", s.title + " nelle quantità riportate nel piano."],
      ["Riscontro finale", a.end + "."],
    ],
    usp: checks,
    schedule,
    journey: [
      [
        "Raccolta dei dati",
        "Individuiamo insieme priorità, referenti e vincoli di calendario.",
      ],
      ["Proposta", a.summary],
      [
        "Programmazione",
        "Confermiamo la sequenza e le date dopo avere verificato le disponibilità.",
      ],
      [
        "Consegna",
        "Riesaminiamo il risultato con il referente e annotiamo eventuali punti aperti.",
      ],
    ],
    guarantees: [
      ["Ambito", "Conserva la proposta approvata con le varianti concordate."],
      [
        "Documenti",
        "Le condizioni specifiche sono riportate negli allegati applicabili.",
      ],
      [
        "Assistenza",
        "Per una segnalazione indica il riferimento della proposta e la voce interessata.",
      ],
    ],
    faq: [
      ["Quali dati servono per partire?", a.survey + "."],
      [
        "Quale scelta incide sul preventivo?",
        detail + " Una modifica può cambiare quantità e importi.",
      ],
      [
        "Come si legge il prezzo?",
        "La voce principale è proposta in questa forma — " +
          unit +
          ". Il dettaglio economico indica il criterio per ciascuna voce.",
      ],
      [
        "Cosa va richiesto a parte?",
        limit + " Verifica se è presente una voce dedicata.",
      ],
      [
        "Come si approva una modifica?",
        "Prima di procedere riepiloghiamo la differenza di costo e gli effetti sul calendario.",
      ],
      [
        "Qual è l’ultimo passaggio?",
        a.end + ". Segnaliamo insieme eventuali attività residue.",
      ],
    ],
    blocks: {
      comeFunziona: {
        title: "Come si definisce *l’intervento*",
        intro: a.summary,
        photo: s.cover,
        items: [
          ["Oggetto", s.title + "."],
          ["Parametro da verificare", detail],
          [
            "Unità di riferimento",
            unit.charAt(0).toUpperCase() + unit.slice(1) + ".",
          ],
        ],
      },
      compreso: {
        title: "Cosa è *compreso*",
        intro:
          "Il prezzo copre le voci e le quantità riportate nel piano economico.",
        photo: scope,
        items: [
          ["Attività principale", s.title + "."],
          ["Dettaglio", detail],
        ],
        excluded: [
          ["Da quotare separatamente", limit],
          [
            "Varianti",
            "Le richieste successive alla conferma richiedono un aggiornamento della proposta.",
          ],
        ],
      },
      protezione: {
        title: "Organizzazione e *accessi*",
        intro:
          "Prima dell’avvio definiamo le condizioni per svolgere le attività.",
        photo: protection,
        items: [
          ["Referente", "Chi coordina accessi e approvazioni?"],
          ["Disponibilità", "Quali date e orari dobbiamo rispettare?"],
          ["Preparazione", a.start + "."],
        ],
      },
      controlli: {
        title: "Punti di *controllo*",
        intro:
          "Confrontiamo quanto concordato con le attività effettivamente svolte.",
        photo: control,
        items: checks,
      },
      documenti: {
        title: "Documenti e *consegna*",
        intro: "Il piano indica quali elaborati sono previsti nell’incarico.",
        photo: documents,
        items: [
          ["Riferimenti", "Proposta approvata e successive revisioni."],
          ["Allegati", "Schede e relazioni indicate nelle singole voci."],
          ["Chiusura", a.end + "."],
        ],
      },
      diario: {
        title: "Le fasi in *immagini*",
        intro:
          "Le immagini di esempio sono illustrative. Il resoconto fotografico è disponibile se previsto dall’incarico.",
        photo: record,
        items: [
          ["Inizio", "Situazione di partenza e dettagli rilevanti."],
          ["Avanzamento", "Passaggi concordati con il referente."],
          ["Esito", "Confronto con la situazione iniziale."],
        ],
      },
    },
  };
}
export const testiSettori = Object.fromEntries(
  specialita.map((s) => [s.id, content(s)]),
) as Record<IdIntervento, TetEditorialContent>;
