import {
  bozzaVuota,
  calcolaVoce,
  leggiBozzaComputo,
  misuraVuota,
  voceVuota,
} from "./editorNativo";
import { riepilogoElencoComputo } from "./totaleComputo";

type Articolo = {
  id: string;
  nome: string;
  unit_of_measure: string | null;
  prezzo_base_vendita: number | null;
};
type Richiesta = {
  cliente_nome: string;
  cliente_id?: string;
  contatto_id?: string;
  cliente_email?: string;
  cliente_telefono?: string;
  titolo?: string;
  descrizione?: string;
  tipo_lavoro?: string;
  indirizzo_lavori?: string;
  validita_giorni?: number;
  iva_predefinita?: number;
  sconto_percentuale?: number;
  voci: Array<
    {
      nome: string;
      descrizione?: string;
      famiglia_id?: string;
      unita?: string;
      quantita: number;
      prezzo_unitario: number;
      iva?: number;
      tipo?: string;
      capitolo?: string;
      sicurezza?: boolean;
      detrazione?: boolean;
      misure?: {
        descrizione?: string;
        parti?: number;
        lunghezza?: number;
        larghezza?: number;
        altezza?: number;
        sottrai?: boolean;
      }[];
    }
  >;
};

// I riferimenti di listino arrivano dalla sessione personale, mai direttamente dalla chat.
export function preparaComputoMcp(d: Richiesta, articoli: Articolo[]) {
  const b = bozzaVuota();
  b.committente = d.cliente_nome.trim();
  if (!b.committente || !d.voci.length) {
    throw Error("Intestazione o voci mancanti");
  }
  b.clienteAnagraficaId = d.cliente_id ?? "";
  b.clienteId = d.contatto_id ?? "";
  b.clienteEmail = d.cliente_email ?? "";
  b.clienteTelefono = d.cliente_telefono ?? "";
  b.titolo = d.titolo?.trim() || d.tipo_lavoro?.trim() || "Preventivo";
  b.oggetto = [...new Set([d.tipo_lavoro, d.descrizione].filter(Boolean))].join(
    " — ",
  );
  b.indirizzo = b.cantiere_indirizzo = d.indirizzo_lavori ?? "";
  if (d.validita_giorni) {
    b.condizioni = "Validità dell’offerta in giorni " + d.validita_giorni;
  }
  b.ivaModalita = "applicata";
  // Se non è indicata resta quella con cui nasce ogni computo (`bozzaVuota`).
  if (d.iva_predefinita != null) b.ivaAliquota = String(d.iva_predefinita);
  if (d.sconto_percentuale) {
    b.sconto = {
      tipo: "percentuale",
      valore: String(d.sconto_percentuale),
      descrizione: "",
    };
  }
  b.voci = d.voci.map((r) => {
    const a = articoli.find((x) => x.id === r.famiglia_id);
    const unita = r.unita?.trim() || a?.unit_of_measure || "pz";
    const corpo = /^(a\s+)?corpo$/i.test(unita);
    if (
      !r.nome.trim() || r.quantita <= 0 || r.prezzo_unitario < 0 ||
      (corpo && r.quantita !== 1) ||
      (r.famiglia_id && !a) || (r.iva != null && !(r.iva >= 0 && r.iva <= 100))
    ) throw Error("Voce non valida");
    if (r.misure && (corpo || unita === "%")) {
      throw Error("Unità incompatibile con misure");
    }
    const misure = (r.misure ?? []).map((m) => {
      if (
        [m.parti, m.lunghezza, m.larghezza, m.altezza].every((x) => x == null)
      ) throw Error("Misura vuota");
      return {
        ...misuraVuota(),
        descrizione: m.descrizione ?? "",
        parti: String((m.parti ?? 1) * (m.sottrai ? -1 : 1)),
        lunghezza: String(m.lunghezza ?? ""),
        larghezza: String(m.larghezza ?? ""),
        altezza: String(m.altezza ?? ""),
      };
    });
    const voce = {
      ...voceVuota(),
      misure,
      sicurezza: !!r.sicurezza,
      detrazione: !!r.detrazione,
      capitolo: r.capitolo?.trim() || "Opere edili",
      categoria: r.tipo ?? "",
      descrizione: [r.nome.trim(), r.descrizione?.trim()].filter(Boolean).join(
        " — ",
      ),
      quantita: String(r.quantita),
      prezzo: String(r.prezzo_unitario),
      unita,
      corpo,
      iva: r.iva == null ? undefined : String(r.iva),
      ...(a
        ? {
          provenienza_prezzo: {
            version: 1 as const,
            origin: "company" as const,
            reference: {
              sourceId: "article_families",
              sourceName: "Listino aziendale",
              edition: null,
              id: a.id,
              code: a.id,
              description: a.nome,
              unit: a.unit_of_measure ?? "",
              price: a.prezzo_base_vendita,
            },
            acquiredAt: new Date().toISOString(),
            manualOverride: r.prezzo_unitario !== a.prezzo_base_vendita ||
              unita !== a.unit_of_measure,
            basis: null,
          },
        }
        : {}),
    };
    const calcolo = calcolaVoce(voce);
    if (
      calcolo.errori.length ||
      calcolo.quantita !== (r.detrazione ? -r.quantita : r.quantita)
    ) {
      throw Error("Controlla la quantità netta delle misure");
    }
    return voce;
  });
  b.mostraMisurePdf = b.voci.some((v) => v.misure.length > 0);
  const raw = JSON.stringify(b);
  if (new TextEncoder().encode(raw).length > 6 * 1024 * 1024) {
    throw Error("Bozza troppo grande");
  }
  const payload = leggiBozzaComputo(raw);
  const riepilogo = riepilogoElencoComputo(payload);
  if (
    riepilogo?.iva == null ||
    !Number.isSafeInteger(Math.round(riepilogo.totale * 100))
  ) throw Error("Totale non valido");
  return { payload, ...riepilogo };
}
