import type { Finiture, Planimetria, StatoPianta } from "./modello.ts";
import type { ConfigPavimentoStanza } from "../render-room/floorSelection.ts";
import { campioneFinitura, PAVIMENTI_STANZA } from "./finiture.ts";

export const PROFILI_PROGETTO = { pvc: "PVC", alluminio: "Alluminio", minimal: "Alluminio minimale", legno: "Legno", legno_alluminio: "Legno e alluminio" } as const;
export const COLORI_INFISSI_PROGETTO = { bianco: { nome: "Bianco RAL 9010", hex: "#F1F1EE" }, antracite: { nome: "Antracite RAL 7016", hex: "#3B4046" }, legno: { nome: "Rovere naturale", hex: "#8A6A4B" }, verde: { nome: "Verde", hex: "#3F5B49" }, grigio: { nome: "Grigio", hex: "#8D949A" } } as const;
export interface InfissiProgetto { profilo: keyof typeof PROFILI_PROGETTO; colore: keyof typeof COLORI_INFISSI_PROGETTO }
export interface MaterialiProgetto { pavimento?: ConfigPavimentoStanza; infissi?: InfissiProgetto }
export interface EccezioniMateriali { pavimento?: boolean; infissi?: boolean }

/** Scelte del progetto, condivise tra piani. Mai preferenze globali del browser. */
export function materialiDelProgetto(doc: Planimetria, ambito: string): MaterialiProgetto {
  return doc.materialiProgetto?.[ambito] ?? {};
}

export function materialiDellaStanza(doc: Planimetria, ambito: string, finiture?: Finiture): MaterialiProgetto {
  const comuni=materialiDelProgetto(doc,ambito);
  if (!finiture?.pavimentoSpecifico) return comuni;
  const campione=campioneFinitura(finiture.pavimento,"pavimento");
  return {...comuni,pavimento:campione ? pavimentoDaCampione(campione.id) : undefined};
}

/** Un piano senza opere nuove conserva il disegno esistente e i materiali del progetto. */
export function ambitoGeometriaDelPiano(doc: Planimetria, livelloId: string, ambito: string): string {
  return ambito === "fatto" || doc.livelli.find((l) => l.id === livelloId)?.proposte.some((p) => `progetto:${p.id}` === ambito) ? ambito : "fatto";
}

export function materialiProgettoValidi(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.entries(value).every(([ambito, raw]) => {
    if (!(ambito === "fatto" || ambito.startsWith("progetto:")) || !raw || typeof raw !== "object" || Array.isArray(raw)) return false;
    const m = raw as MaterialiProgetto;
    if (m.infissi && (!(m.infissi.profilo in PROFILI_PROGETTO) || !(m.infissi.colore in COLORI_INFISSI_PROGETTO))) return false;
    return m.pavimento === undefined || (typeof m.pavimento === "object" && !Array.isArray(m.pavimento) && m.pavimento !== null && typeof m.pavimento.attivo === "boolean" && typeof m.pavimento.tipo === "string");
  });
}

/** Gli stili pronti non possono cambiare i materiali comuni senza un'eccezione esplicita. */
export function applicaMaterialiProgetto<T extends { pavimento?: ConfigPavimentoStanza; eccezioni_materiali_progetto?: EccezioniMateriali }>(config: T, materiali: MaterialiProgetto): T & { infissi_progetto?: InfissiProgetto } {
  const eccezioni = config.eccezioni_materiali_progetto;
  return { ...config,
    ...(materiali.pavimento && !eccezioni?.pavimento ? { pavimento: { ...materiali.pavimento, attivo: true } } : {}),
    ...(materiali.infissi ? { infissi_progetto: { ...materiali.infissi } } : { infissi_progetto: undefined }),
  };
}

export function descrizionePavimento(p: ConfigPavimentoStanza): string {
  const clean = (s: string | undefined) => (s ?? "").replace(/_/g, " ");
  const nome = p.colore_nome || clean(p.tipo);
  const essenza = clean(p.essenza_legno);
  return [nome, essenza && !nome.toLowerCase().includes(essenza) ? essenza : "", (p.formato_piastrella ?? p.dimensione) ? `${p.formato_piastrella ?? p.dimensione} cm` : "", clean(p.pattern), clean(p.finitura)].filter(Boolean).join(" · ");
}

/** Un formato in centimetri aggiorna anche le misure dei listoni in millimetri. */
export function cambiaFormatoPavimento(p: ConfigPavimentoStanza, formato: string): ConfigPavimentoStanza {
  const parsed = formato.trim().replace(/,/g, ".").match(/^(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)$/i);
  const parquet = p.tipo?.startsWith("parquet_") || p.effetto_visivo === "legno";
  return { ...p, formato_piastrella: formato, ...(parquet && parsed && Number(parsed[1]) > 0 && Number(parsed[2]) > 0 ? { larghezza_listello_mm: Number(parsed[1]) * 10, lunghezza_listello_mm: Number(parsed[2]) * 10 } : {}) };
}

/** Ripara le vecchie copie dei listoni mantenendo il formato scelto dall'utente. */
export function materialiCoerentiDaSalvare(m: MaterialiProgetto): MaterialiProgetto {
  const formato = m.pavimento?.formato_piastrella;
  return formato ? { ...m, pavimento: cambiaFormatoPavimento(m.pavimento!, formato) } : m;
}

/** Dove il pavimento del resto della casa di solito non va: locali umidi, di servizio ed esterni. */
const DESTINAZIONI_A_PARTE: readonly string[] = ["bagno", "lavanderia", "balcone", "terrazzo", "garage", "cantina", "giardino"];
const statiDellAmbito = (doc: Planimetria, ambito: string): StatoPianta[] => doc.livelli.flatMap((l) =>
  ambito === "fatto" ? [l.fatto] : l.proposte.filter((p) => `progetto:${p.id}` === ambito));

/** Le stanze per cui chiedere «anche qui il pavimento comune?»: quelle che non hanno già un pavimento loro. */
export function stanzeConPavimentoAParte(doc: Planimetria, ambito: string): { id: string; nome: string }[] {
  return statiDellAmbito(doc, ambito).flatMap((s) => s.locali)
    .filter((l) => DESTINAZIONI_A_PARTE.includes(l.destinazione) && !l.finiture?.pavimentoSpecifico)
    .map((l) => ({ id: l.id, nome: l.nome }));
}

/** Risposta «no»: quelle stanze tengono il loro pavimento e il comune non le tocca più. */
export function escludiDalPavimentoComune(doc: Planimetria, ambito: string, ids: readonly string[]): Planimetria {
  const fuori = new Set(ids);
  const stato = <T extends StatoPianta>(s: T): T => ({ ...s, locali: s.locali.map((l) => fuori.has(l.id) ? { ...l, finiture: { ...l.finiture, pavimentoSpecifico: true } } : l) });
  return { ...doc, livelli: doc.livelli.map((l) => ambito === "fatto" ? { ...l, fatto: stato(l.fatto) }
    : { ...l, proposte: l.proposte.map((p) => `progetto:${p.id}` === ambito ? stato(p) : p) }) };
}

export function statoConMateriali(s: StatoPianta, materiali: MaterialiProgetto): StatoPianta {
  if (!materiali.pavimento) return s;
  const pavimento = descrizionePavimento(materiali.pavimento);
  return { ...s, locali: s.locali.map(l => l.finiture?.pavimentoSpecifico ? l : { ...l, finiture:{...l.finiture,pavimento} }) };
}

export function vincoloInfissiProgetto(infissi: InfissiProgetto | undefined): string {
  if (!infissi) return "";
  return `PROJECT WINDOW MATERIAL SCHEDULE — apply identically in every room and every exterior view: ${PROFILI_PROGETTO[infissi.profilo]}, ${COLORI_INFISSI_PROGETTO[infissi.colore].nome} (${COLORI_INFISSI_PROGETTO[infissi.colore].hex}). Change only frame material/finish. Preserve EACH opening's original dimensions, sill height, location, shape, sash count and opening mechanism. A common profile never means common window dimensions. Never copy the geometry of a reference product photo. Keep shutters and entrance/internal doors unchanged unless explicitly selected elsewhere.`;
}

export function pavimentoDaCampione(id: string): ConfigPavimentoStanza {
  const c = PAVIMENTI_STANZA.find((x) => x.id === id) ?? PAVIMENTI_STANZA[0];
  const legno = c.trama.startsWith("rovere"), parquet = legno && c.id !== "gres_legno";
  const marmo = c.trama.startsWith("marmo"), pietra = c.trama === "pietra" || c.trama === "travertino";
  const spina = c.id === "rovere_spina";
  const resina = c.trama === "resina", mosaico = c.trama === "mosaico";
  const tipo = parquet ? "parquet_legno" : marmo ? "marmo" : pietra ? "pietra_naturale" : c.id === "cotto" ? "cotto" : resina ? "resina_continua" : mosaico ? "ceramica" : "gres_porcellanato";
  // il formato vero del campione, se è dichiarato (lato corto × lato lungo in cm)
  const formatoCampione = c.formatoCm ? `${String(c.formatoCm[0]).replace(".", ",")}x${String(c.formatoCm[1]).replace(".", ",")}` : undefined;
  const tonoCampione: Record<string, string> = { noce:"#876548", pietra:"#d9cdb9", rovere:"#c49a63", marmo_marquinia: "#242327", rovere_miele: "#B88B51", travertino: "#C8B393" };
  return {
    attivo: true, tipo, effetto_visivo: legno ? "legno" : marmo ? "marmo" : c.id === "cemento" || c.id === "gres_antracite" ? "cemento" : c.id === "cotto" ? "cotto" : resina ? "resina" : "pietra",
    ...(legno ? {
      essenza_legno: c.id === "noce" ? "noce" : c.id === "rovere_miele" ? "rovere_miele" : "rovere_naturale",
      larghezza_listello_mm: spina ? 100 : 180, lunghezza_listello_mm: spina ? 600 : 1200,
    } : {}),
    colore_nome: c.nome, colore_hex: c.colore === "#ffffff" ? tonoCampione[c.id] ?? (legno ? "#C4A882" : "#F2F0EA") : c.colore,
    pattern: spina ? "spina_pesce" : c.id==="gres_antracite"||c.id==="rovere_miele" ? "cassero_regolare" : "dritto",
    formato_piastrella: resina ? undefined : marmo ? "120x120" : spina ? "10x60" : parquet ? "18x120" : legno ? "20x120" : c.id === "cotto" ? "30x30" : formatoCampione ?? "60x60",
    finitura: mosaico ? "lucido" : resina || c.id==="gres_grande" ? "satinato" : marmo || c.id === "travertino" ? "levigato" : "opaco", fuga_larghezza_mm: resina || parquet ? 0 : 2,
    fuga_colore: mosaico ? "grigio_chiaro" : "tono_su_tono", battiscopa_azione: "mantieni",
  };
}
