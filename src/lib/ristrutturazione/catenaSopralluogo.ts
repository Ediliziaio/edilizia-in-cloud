/**
 * Dal sopralluogo al preventivo Ristrutturazione (22/12/2026), come già fa il preventivo bagno.
 * Qui solo calcoli: i dati del passo «Immobile» e le lavorazioni stanza per stanza, senza prezzi.
 *
 * Una misura che nel rilievo manca resta vuota: meglio un campo da scrivere che un numero inventato.
 */
import type { SurveyDetail } from "@/lib/api/surveys";
import { righeDalRilievo } from "@/lib/surveys/righeDalRilievo";
import type { TemplateSchema } from "@/types/surveys";
import type { RstProgetto, RstUnitaMisura } from "@/types/ristrutturazione";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** L'id del sopralluogo dall'indirizzo (`?sopralluogo=`) o dalla riga del progetto (`survey_id`). */
export function leggiSopralluogoRst(fonte: URLSearchParams | Record<string, unknown> | null | undefined): string | null {
  const v = fonte instanceof URLSearchParams ? fonte.get("sopralluogo") : fonte?.survey_id;
  return typeof v === "string" && UUID.test(v) ? v : null;
}

export function percorsoNuovaRistrutturazione(s: { id: string; contact_id?: string | null; opportunity_id?: string | null }): string {
  const p = new URLSearchParams({ sopralluogo: s.id });
  if (s.contact_id) p.set("contact_id", s.contact_id);
  if (s.opportunity_id) p.set("opportunity_id", s.opportunity_id);
  return `/azienda/ristrutturazione/nuovo?${p.toString()}`;
}

export type DatiRstDalRilievo = Pick<RstProgetto,
  "tipo_intervento" | "immobile_tipo" | "immobile_superficie_mq" | "immobile_anno" | "immobile_piani" | "numero_vani" | "altezza_media_m" |
  "note" | "cantiere_indirizzo" | "cantiere_citta" | "cantiere_provincia" | "cantiere_cap" | "cliente_id" | "opportunita_id">;

export type RilievoRst = Pick<SurveyDetail, "survey" | "areas" | "elements" | "template">;

const numero = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};
const intero = (v: unknown) => { const n = numero(v); return n === null ? null : Math.trunc(n) || null; };
const due = (n: number) => Math.round(n * 100) / 100;
/** I modelli scrivono l'altezza in centimetri; chi scrive «2,7» intende metri. */
const inMetri = (v: unknown) => { const n = numero(v); return n === null ? null : due(n > 10 ? n / 100 : n); };
const testo = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

const TIPO_INTERVENTO: Record<string, string> = {
  completa: "ristrutturazione_completa", parziale: "ristrutturazione_parziale",
  manutenzione_straordinaria: "manutenzione_straordinaria", demolizione_ricostruzione: "altro",
};
const TIPO_IMMOBILE: Record<string, string> = {
  appartamento: "appartamento", loft: "appartamento", villa: "villa", villetta: "villa", ufficio: "ufficio", negozio: "negozio",
};
const VINCOLI: Record<string, string> = {
  storico: "storico / Soprintendenza", paesaggistico: "paesaggistico", condominiale: "condominiale (serve la delibera)", sismico: "zona sismica",
};
/** Si contano nei metri del rilievo, ma non sono vani né superficie calpestabile interna. */
const ESTERNO = /balcon|terrazz|giardin|cortil|garage|cantina/i;

const mqStanza = (a: { area_data?: unknown }) => {
  const d = (a.area_data ?? {}) as Record<string, unknown>;
  return numero(d.mq) ?? numero(d.superficie);
};
const daAbbattere = (a: { area_data?: unknown }) => ((a.area_data ?? {}) as Record<string, unknown>).tipo_intervento_stanza === "abbattere";

/** I dati del passo «Cliente» e «Immobile» che il rilievo conosce. */
export function datiRstDalRilievo({ survey, areas }: Pick<RilievoRst, "survey" | "areas">): DatiRstDalRilievo {
  const h = (survey.header_data ?? {}) as Record<string, unknown>;
  const stanze = areas.filter((a) => !daAbbattere(a) && !ESTERNO.test(a.name));
  const misurate = stanze.flatMap((a) => { const mq = mqStanza(a); return mq ? [{ mq, altezza: inMetri(((a.area_data ?? {}) as Record<string, unknown>).altezza) }] : []; });
  // Una stanza senza metri: la somma sarebbe più piccola della casa, quindi non si scrive.
  const somma = misurate.length > 0 && misurate.length === stanze.length ? due(misurate.reduce((t, s) => t + s.mq, 0)) : null;
  const conAltezza = misurate.filter((s) => s.altezza !== null);
  const media = conAltezza.length
    ? due(conAltezza.reduce((t, s) => t + s.mq * s.altezza!, 0) / conAltezza.reduce((t, s) => t + s.mq, 0)) : null;
  const vincoli = (Array.isArray(h.vincoli) ? h.vincoli : []).map((v) => VINCOLI[String(v)]).filter(Boolean);
  const note = [vincoli.length ? `Vincoli: ${vincoli.join(", ")}` : null, testo(survey.notes)].filter(Boolean).join("\n");
  return {
    tipo_intervento: TIPO_INTERVENTO[String(h.tipo_intervento)] ?? null,
    immobile_tipo: TIPO_IMMOBILE[String(h.tipo_immobile)] ?? null,
    immobile_superficie_mq: numero(h.mq_calpestabili) ?? somma,
    immobile_anno: intero(h.anno_costruzione),
    immobile_piani: intero(h.n_piani),
    numero_vani: stanze.length || null,
    altezza_media_m: inMetri(h.altezza_media_soffitti) ?? media,
    note: note ? note.slice(0, 4000) : null,
    cantiere_indirizzo: [survey.address, survey.address_number].map(testo).filter(Boolean).join(" ") || null,
    cantiere_citta: testo(survey.city),
    cantiere_provincia: testo(survey.province),
    cantiere_cap: testo(survey.zip),
    cliente_id: survey.contact_id ?? null,
    opportunita_id: survey.opportunity_id ?? null,
  };
}

export const CAMPI_MISURA_RST = ["immobile_superficie_mq", "numero_vani", "altezza_media_m"] as const;

/** Le misure del preventivo diverse da quelle del rilievo (per «Riallinea»). Quello che il rilievo non sa non conta. */
export function differenzeRst(form: Partial<RstProgetto>, dati: DatiRstDalRilievo) {
  return CAMPI_MISURA_RST.flatMap((campo) => {
    const nelRilievo = dati[campo], nelPreventivo = form[campo] ?? null;
    return nelRilievo !== null && (nelPreventivo === null || Math.abs(Number(nelPreventivo) - nelRilievo) > 0.005) ? [{ campo, nelPreventivo, nelRilievo }] : [];
  });
}

// ─── Lavorazioni ─────────────────────────────────────────────────────────────

export interface LavorazioneRilevata {
  /** Elemento del rilievo + lavoro: la stessa lavorazione non si propone due volte. */
  id: string;
  ambiente: string;
  capitolo_nome: string;
  descrizione: string;
  unita_misura: RstUnitaMisura;
  /** Null = nel rilievo la misura non c'è. */
  quantita: number | null;
}

const UNITA: Record<string, RstUnitaMisura> = { mq: "mq", ml: "ml", mc: "mc", kg: "kg", h: "h", corpo: "a corpo" };
const SOFFITTO: Record<string, [string, string]> = {
  tinteggio: ["Tinteggiature", "Tinteggiatura soffitto"], rasatura: ["Intonaci", "Rasatura soffitto"],
  controsoffitto_nuovo: ["Opere murarie", "Controsoffitto nuovo"], abbassamento: ["Opere murarie", "Abbassamento soffitto"],
};
const PARETI: Record<string, [string, string]> = {
  tinteggio: ["Tinteggiature", "Tinteggiatura pareti"], rasatura: ["Intonaci", "Rasatura pareti"],
  rifacimento_intonaco: ["Intonaci", "Rifacimento intonaco pareti"], carta_parati: ["Tinteggiature", "Posa carta da parati"],
  boiserie: ["Pavimenti e rivestimenti", "Posa boiserie"],
};
const ELETTRICO: Array<[string, string]> = [
  ["punti_luce_nuovi", "Nuovo punto luce"], ["prese_nuove", "Nuova presa"], ["interruttori_nuovi", "Nuovo interruttore"],
  ["punti_dati", "Punto dati"], ["punti_tv", "Punto TV"],
];
const IDRAULICO: Array<[string, string]> = [["punti_acqua_nuovi", "Nuovo punto acqua"], ["scarichi_nuovi", "Nuovo scarico"]];

const elenco = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === "string" && v ? [v] : []);
/** «Sì/No con sotto-campi»: i sotto-campi stanno accanto al Sì, oppure dentro. */
const sottoCampi = (values: Record<string, unknown>, chiave: string): Record<string, unknown> | null => {
  const v = values[chiave];
  if (v === true) return values;
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  return o.value === false || o.enabled === false || !Object.keys(o).length ? null : { ...values, ...o };
};

/** Le lavorazioni da mettere nel computo, nell'ordine delle stanze. Quello che si tiene com'è non è una lavorazione. */
export function lavorazioniDalRilievo({ survey, template, areas, elements }: RilievoRst): LavorazioneRilevata[] {
  const schema = (survey as { template_schema_snapshot?: TemplateSchema | null }).template_schema_snapshot ?? template.schema;
  const generiche = new Map(righeDalRilievo({ schema, ambienti: areas, elementi: elements }).map((r) => [r.elementoId, r]));
  const mappati = schema?.output_mapping?.estimate_lines ?? {};
  const ordinate = [...areas].sort((a, b) => a.position - b.position);
  return ordinate.flatMap((area) => {
    if (daAbbattere(area)) return [];
    const mqArea = mqStanza(area);
    return elements.filter((e) => e.area_id === area.id).sort((a, b) => a.position - b.position).flatMap((e): LavorazioneRilevata[] => {
      const v = (e.values ?? {}) as Record<string, unknown>;
      const voce = (lavoro: string, capitolo_nome: string, descrizione: string, unita_misura: RstUnitaMisura, quantita: number | null): LavorazioneRilevata =>
        ({ id: `${e.id}:${lavoro}`, ambiente: area.name, capitolo_nome, descrizione, unita_misura, quantita });
      const contati = (campi: Array<[string, string]>, capitolo: string) =>
        campi.flatMap(([k, nome]) => { const n = numero(v[k]); return n ? [voce(k, capitolo, nome, "cad", n)] : []; });
      const generica = generiche.get(e.id);
      switch (e.element_type) {
        case "pavimento": {
          if (v.azione === "mantenere") return [];
          const mq = numero(v.mq) ?? mqArea;
          if (v.azione === "lucidare") return [voce("lucidare", "Pavimenti e rivestimenti", "Lucidatura pavimento", "mq", mq)];
          const nuovo = generica && mappati.pavimento && testo(v.tipo_nuovo) ? generica.descrizione.replace(/^.*?·\s*/, "") : "Nuovo pavimento";
          return [
            ...(v.azione === "sostituire" ? [voce("rimozione", "Demolizioni e rimozioni", "Rimozione pavimento esistente", "mq", mq)] : []),
            voce("posa", "Pavimenti e rivestimenti", v.azione === "sovrapporre" ? `${nuovo} in sovrapposizione` : nuovo, "mq", mq),
            ...(v.battiscopa_nuovo === true ? [voce("battiscopa", "Pavimenti e rivestimenti", "Battiscopa", "ml", null)] : []),
          ];
        }
        case "pareti": {
          const demolizione = sottoCampi(v, "demolizione_richiesta");
          const nuova = sottoCampi(v, "nuova_parete");
          return [
            ...(demolizione ? [voce("demolizione", "Demolizioni e rimozioni", ["Demolizione pareti", testo(demolizione.demolizione_descrizione)].filter(Boolean).join(": ").slice(0, 250), "mq", null)] : []),
            ...(nuova ? [voce("nuova_parete", "Opere murarie", ["Nuova parete", testo(nuova.nuova_parete_tipo)].filter(Boolean).join(" in "), "mq", numero(nuova.nuova_parete_mq))] : []),
            ...elenco(v.azione).flatMap((a) => (PARETI[a] ? [voce(a, PARETI[a][0], PARETI[a][1], "mq", numero(v.mq_pareti))] : [])),
          ];
        }
        case "soffitto": {
          const contro = sottoCampi(v, "controsoffitto");
          const azioni = elenco(v.azione).filter((a) => !(contro && a === "controsoffitto_nuovo"));
          return [
            ...(contro ? [voce("controsoffitto_nuovo", ...SOFFITTO.controsoffitto_nuovo, "mq", numero(contro.controsoffitto_mq) ?? mqArea)] : []),
            ...azioni.flatMap((a) => (SOFFITTO[a] ? [voce(a, ...SOFFITTO[a], "mq", mqArea)] : [])),
          ];
        }
        case "impianto_elettrico_stanza": return contati(ELETTRICO, "Impianto elettrico");
        case "impianto_idraulico_stanza": return [
          ...contati(IDRAULICO, "Impianto idro-sanitario"),
          ...(v.rifare_tubazioni === true ? [voce("tubazioni", "Impianto idro-sanitario", "Rifacimento tubazioni", "a corpo", 1)] : []),
        ];
        case "impianto_termico_stanza": return [
          ...(v.tipo_riscaldamento === "radiatori_nuovi" ? [voce("radiatori", "Impianto termico", "Nuovo radiatore", "cad", numero(v.n_radiatori))] : []),
          ...(v.tipo_riscaldamento === "pavimento_radiante" ? [voce("radiante", "Impianto termico", "Riscaldamento a pavimento", "mq", mqArea)] : []),
          ...(v.tipo_riscaldamento === "soffitto_radiante" ? [voce("radiante", "Impianto termico", "Riscaldamento a soffitto", "mq", mqArea)] : []),
          ...contati([["n_split", "Unità interna climatizzatore"]], "Impianto termico"),
        ];
        case "infisso_riferimento": return v.azione === "sostituire"
          ? [voce("infisso", "Serramenti interni", "Sostituzione infisso", "cad", Math.max(1, Number(e.quantity) || 1))] : [];
        default: {
          // Gli altri elementi solo se il modello dice come diventano una riga di preventivo.
          if (!generica || !mappati[e.element_type]) return [];
          const capitolo = e.element_type === "porta_interna" ? "Serramenti interni" : "Lavorazioni";
          return [voce("riga", capitolo, generica.descrizione, UNITA[generica.unita] ?? "cad", generica.daVerificare ? null : generica.quantita)];
        }
      }
    });
  });
}

/** Le lavorazioni ancora da proporre: né già viste, né già scritte nel computo per la stessa stanza. */
export function lavorazioniDaProporre(
  tutte: readonly LavorazioneRilevata[], voci: ReadonlyArray<{ descrizione?: string | null; ambiente?: string | null }>, viste: ReadonlySet<string>,
): LavorazioneRilevata[] {
  const chiave = (v: { descrizione?: string | null; ambiente?: string | null }) => `${v.ambiente ?? ""}|${v.descrizione ?? ""}`.trim().toLowerCase();
  const presenti = new Set(voci.map(chiave));
  return tutte.filter((l) => !viste.has(l.id) && !presenti.has(chiave(l)));
}
