/**
 * Regole dei corsi aziendali, senza schermo e senza rete.
 *
 * «Crea corsi» (22/12/2026) è un elenco e una finestra per corso: qui sta tutto quello che decide se un corso si può
 * pubblicare, chi lo vede e a che punto sono le persone. La stessa regola di «chi lo vede» vale per «La mia formazione».
 */
import type {
  PortalArea,
  PortalAssetType,
  PortalAudience,
  PortalLearningAsset,
  PortalLearningCourse,
  PortalLearningEnrollment,
  PortalLearningModule,
} from "@/lib/portalLearningApi";

export type Corso = PortalLearningCourse;
export type Modulo = PortalLearningModule;
export type Contenuto = PortalLearningAsset;

export const AREE: Record<PortalArea, string> = {
  sicurezza: "Sicurezza",
  procedure: "Procedure",
  commerciale: "Commerciale",
  onboarding: "Nuovi assunti",
  tecnica: "Tecnica",
};

export const PER_CHI: Record<PortalAudience, string> = {
  tutti: "Tutti",
  operai: "Operai",
  capicantiere: "Capicantiere",
  ufficio: "Ufficio",
  commerciali: "Commerciali",
};

export const TIPI_CONTENUTO: Record<PortalAssetType, string> = {
  video: "Video",
  pdf: "PDF",
  procedura: "Procedura",
  quiz: "Domande di verifica",
  link: "Link",
  testo: "Testo",
  immagine: "Immagine",
  documento: "Documento",
};

export function idNuovo(prefisso: string): string {
  return `${prefisso}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

// ─── Contenuti ──────────────────────────────────────────────────────────────

/** C'è un file caricato o un link. `locale/…` è un file rimasto sul computer di chi l'ha scelto: non lo apre nessuno. */
export function haFile(contenuto: Pick<Contenuto, "source" | "downloadUrl">): boolean {
  const dove = contenuto.downloadUrl || contenuto.source || "";
  return !!dove && !dove.startsWith("locale/");
}

/** Il dipendente lo apre: un file, un link, oppure un testo scritto qui (di qualunque tipo). */
export function siApre(contenuto: Contenuto): boolean {
  return haFile(contenuto) || !!contenuto.content?.trim();
}

/** Che cosa si trova chi lo apre: un «PDF» o un «Video» senza file dentro è solo un testo, e così va chiamato. */
export function tipoVero(contenuto: Contenuto): PortalAssetType {
  return haFile(contenuto) || contenuto.type === "procedura" || contenuto.type === "quiz" ? contenuto.type : "testo";
}

/** I contenuti fuori dai moduli, compresi quelli di un modulo che non c'è più. */
export function contenutiGenerali(corso: Pick<Corso, "modules" | "assets">): Contenuto[] {
  const moduli = new Set(corso.modules.map((m) => m.id));
  return corso.assets.filter((c) => !c.moduleId || !moduli.has(c.moduleId));
}

export function contenutiDelModulo(corso: Pick<Corso, "assets">, moduloId: string): Contenuto[] {
  return corso.assets.filter((c) => c.moduleId === moduloId);
}

/** I segni «[completa: …]» lasciati dai modelli: finché ci sono, il testo non è ancora dell'azienda. */
const DA_COMPLETARE = /\[completa:[^\]]*\]/gi;
export function daCompletare(contenuto: Pick<Contenuto, "content">): number {
  return contenuto.content?.match(DA_COMPLETARE)?.length ?? 0;
}

// ─── Pubblicazione ──────────────────────────────────────────────────────────

/** Per chi guarda ci sono solo due stati: il corso si vede o non si vede. «Revisione» è uno stato vecchio, non si vede. */
export const pubblicato = (corso: Pick<Corso, "status">): boolean => corso.status === "pubblicato";

export type Mancanza =
  | { cosa: "titolo" }
  | { cosa: "contenuti" }
  | { cosa: "non_si_aprono"; quanti: number }
  | { cosa: "da_completare"; quanti: number };

/** Cosa manca davvero per farlo leggere a qualcuno. Vuoto = si può pubblicare. */
export function cosaManca(corso: Corso): Mancanza[] {
  const manca: Mancanza[] = [];
  if (corso.title.trim().length < 2) manca.push({ cosa: "titolo" });
  if (corso.assets.length === 0) manca.push({ cosa: "contenuti" });
  const chiusi = corso.assets.filter((c) => !siApre(c)).length;
  if (chiusi > 0) manca.push({ cosa: "non_si_aprono", quanti: chiusi });
  const buchi = corso.assets.reduce((somma, c) => somma + daCompletare(c), 0);
  if (buchi > 0) manca.push({ cosa: "da_completare", quanti: buchi });
  return manca;
}

// ─── Corsi di esempio ───────────────────────────────────────────────────────

/** I tre corsi che fino al 22/12/2026 la pagina salvava da sola in ogni azienda nuova, due già pubblicati. */
const ESEMPI: Record<string, string> = {
  "sicurezza-base": "Sicurezza base in cantiere",
  "procedure-oda-ddt": "Procedure acquisti, ODA e DDT",
  "vendita-serramenti": "Formazione commerciale serramenti",
};

/** Un esempio mai toccato dall'azienda: stesso titolo e nessun file suo. */
export function eEsempio(corso: Corso): boolean {
  return ESEMPI[corso.id] === corso.title.trim() && !corso.assets.some(haFile);
}

// ─── Scrivere un corso ──────────────────────────────────────────────────────

export interface ModelloCorso {
  id: string;
  title: string;
  description: string;
  area: PortalArea;
  audience: PortalAudience;
  modules: Modulo[];
  assets: Contenuto[];
}

export function moduloNuovo(title = ""): Modulo {
  return { id: idNuovo("module"), title, description: "", lessons: 0, duration: "", completedRate: 0 };
}

/** Copia moduli e contenuti con codici nuovi, tenendo i contenuti nel loro modulo. */
function copia(da: Pick<Corso, "modules" | "assets">): Pick<Corso, "modules" | "assets"> {
  const nuovi = new Map(da.modules.map((m) => [m.id, idNuovo("module")]));
  return {
    modules: da.modules.map((m) => ({ ...m, id: nuovi.get(m.id)!, completedRate: 0 })),
    assets: da.assets.map((c) => ({ ...c, id: idNuovo("asset"), moduleId: c.moduleId ? nuovi.get(c.moduleId) : undefined })),
  };
}

export function corsoNuovo(dati: { title: string; area: PortalArea; audience: PortalAudience; modello?: ModelloCorso }): Corso {
  return {
    id: idNuovo("course"),
    title: dati.title.trim(),
    description: dati.modello?.description ?? "",
    area: dati.area,
    audience: dati.audience,
    status: "bozza",
    owner: "Team",
    updatedAt: "",
    enrolled: 0,
    completion: 0,
    sourceType: "own",
    ...(dati.modello ? copia(dati.modello) : { modules: [moduloNuovo("Modulo 1")], assets: [] }),
  };
}

/** La copia è sempre dell'azienda: così un corso dato da Edilizia in Cloud, che è in sola lettura, si può adattare. */
export function corsoDuplicato(corso: Corso, companyId: string): Corso {
  return {
    ...corso,
    ...copia(corso),
    id: idNuovo("course"),
    title: `${corso.title.trim().slice(0, 170)} (copia)`,
    status: "bozza",
    enrolled: 0,
    completion: 0,
    updatedAt: "",
    sourceType: "own",
    ownerCompanyId: companyId,
  };
}

/** Il database vuole titoli da 2 a 180 caratteri: mentre si scrive il campo può essere vuoto, e il resto si salva lo stesso. */
const titolo = (valore: string, altrimenti: string) => {
  const pulito = valore.trim().slice(0, 180);
  return pulito.length >= 2 ? pulito : altrimenti;
};

export function perSalvataggio(corso: Corso): Corso {
  return {
    ...corso,
    title: titolo(corso.title, "Corso senza titolo"),
    modules: corso.modules.map((m, i) => ({
      ...m,
      title: titolo(m.title, `Modulo ${i + 1}`),
      lessons: contenutiDelModulo(corso, m.id).length,
    })),
    assets: corso.assets.map((c) => ({ ...c, title: titolo(c.title, TIPI_CONTENUTO[c.type]) })),
  };
}

export function spostaModulo(corso: Corso, moduloId: string, passo: -1 | 1): Corso {
  const da = corso.modules.findIndex((m) => m.id === moduloId);
  const a = da + passo;
  if (da < 0 || a < 0 || a >= corso.modules.length) return corso;
  const modules = [...corso.modules];
  [modules[da], modules[a]] = [modules[a], modules[da]];
  return { ...corso, modules };
}

/** Togliere un modulo non butta via i contenuti: restano nel corso, fuori dai moduli. */
export function togliModulo(corso: Corso, moduloId: string): Corso {
  return {
    ...corso,
    modules: corso.modules.filter((m) => m.id !== moduloId),
    assets: corso.assets.map((c) => (c.moduleId === moduloId ? { ...c, moduleId: undefined } : c)),
  };
}

/** Sposta un contenuto prima o dopo il suo vicino nello stesso modulo. */
export function spostaContenuto(corso: Corso, contenutoId: string, passo: -1 | 1): Corso {
  const contenuto = corso.assets.find((c) => c.id === contenutoId);
  if (!contenuto) return corso;
  const vicini = corso.modules.some((m) => m.id === contenuto.moduleId)
    ? contenutiDelModulo(corso, contenuto.moduleId!)
    : contenutiGenerali(corso);
  const altro = vicini[vicini.indexOf(contenuto) + passo];
  if (!altro) return corso;
  return { ...corso, assets: corso.assets.map((c) => (c === contenuto ? altro : c === altro ? contenuto : c)) };
}

/** Aggiunge in fondo, o sostituisce al suo posto quello con lo stesso codice. */
export function mettiContenuto(corso: Corso, contenuto: Contenuto): Corso {
  const esiste = corso.assets.some((c) => c.id === contenuto.id);
  return {
    ...corso,
    assets: esiste ? corso.assets.map((c) => (c.id === contenuto.id ? contenuto : c)) : [...corso.assets, contenuto],
  };
}

// ─── Chi lo vede ────────────────────────────────────────────────────────────

export type Gruppo = Exclude<PortalAudience, "tutti">;

const GRUPPI: ReadonlyArray<[Gruppo, RegExp]> = [
  ["capicantiere", /capo ?-?(cantiere|squadra|mastro)|preposto|direttore (di |dei )?(cantiere|lavori)|assistente (di |al )?cantiere/],
  ["commerciali", /commerc|vendit|sales|agente|preventivist/],
  ["ufficio", /uffic|ammin|contab|segret|impiegat|risorse umane|\bhr\b|paghe|acquist|direttore|responsabil|titolare|progettist|geometr|ingegner|architett/],
  ["operai", /opera(i|tor)|magazz|mura|manov|posat|salda|elettr|idraul|carpent|escavat|gruist|install|serrament|piastrell|cartongess|imbianch|pittor|impiant|squadra|cantier|produzione/],
];

/** In che gruppo sta una persona, dalla mansione e poi dal reparto. `null` = non si capisce: vede tutto, come prima. */
export function gruppoPersona(persona: { mansione?: string | null; reparto?: string | null }): Gruppo | null {
  for (const testo of [persona.mansione, persona.reparto]) {
    const pulito = testo?.trim().toLowerCase();
    if (!pulito) continue;
    const trovato = GRUPPI.find(([, regola]) => regola.test(pulito));
    if (trovato) return trovato[0];
  }
  return null;
}

/** I corsi per operai li vedono anche i capicantiere, che la squadra la guidano. */
export function eDelGruppo(gruppo: Gruppo | null, perChi: PortalAudience): boolean {
  return perChi === "tutti" || gruppo === perChi || (perChi === "operai" && gruppo === "capicantiere");
}

/**
 * Un dipendente vede un corso pubblicato se è per lui, se gli è stato assegnato o se l'ha già cominciato. Chi gestisce i
 * corsi li vede tutti; di chi non si conosce la mansione non si nasconde niente.
 */
export function corsoVisibile(
  corso: Pick<Corso, "audience">,
  persona: { gruppo: Gruppo | null; iscritto: boolean; gestisce: boolean },
): boolean {
  return persona.gestisce || persona.iscritto || persona.gruppo === null || eDelGruppo(persona.gruppo, corso.audience);
}

// ─── A che punto sono le persone ────────────────────────────────────────────

export type PuntoIscrizione = "finito" | "in_ritardo" | "in_corso" | "da_iniziare";

/** La scadenza è un giorno, non un'ora: chi deve finire entro oggi è in ritardo da domani. `oggi` è YYYY-MM-DD. */
export function puntoIscrizione(
  iscrizione: Pick<PortalLearningEnrollment, "status" | "progressPercent" | "dueAt">,
  oggi: string,
): PuntoIscrizione {
  if (iscrizione.status === "completato" || iscrizione.progressPercent >= 100) return "finito";
  if (iscrizione.dueAt && iscrizione.dueAt.slice(0, 10) < oggi) return "in_ritardo";
  return iscrizione.progressPercent > 0 || iscrizione.status === "in_corso" ? "in_corso" : "da_iniziare";
}

// ─── Elenco ─────────────────────────────────────────────────────────────────

export type FiltroStato = "tutti" | "pubblicati" | "bozze";

export function filtraCorsi(corsi: readonly Corso[], filtri: { testo: string; stato: FiltroStato; area: PortalArea | "tutte" }): Corso[] {
  const cerca = filtri.testo.trim().toLowerCase();
  return corsi.filter((corso) => {
    if (filtri.stato !== "tutti" && pubblicato(corso) !== (filtri.stato === "pubblicati")) return false;
    if (filtri.area !== "tutte" && corso.area !== filtri.area) return false;
    if (!cerca) return true;
    return [corso.title, corso.description, ...corso.modules.map((m) => m.title), ...corso.assets.map((c) => c.title)]
      .some((testo) => testo.toLowerCase().includes(cerca));
  });
}
