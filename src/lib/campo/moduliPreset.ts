/**
 * I modelli di partenza: l'azienda ne sceglie uno e lo adatta, così arriva a un modulo pronto in un minuto.
 * Sono promemoria di lavoro, non documenti a norma.
 *
 * Dall'08/12/2026 i modelli veri stanno nel database (`moduli_cantiere_libreria`, migrazione
 * 20290826160000): sono testo che cambia col mestiere, e chi cura la piattaforma li corregge dall'area
 * superadmin senza un rilascio. Quello che resta qui è la **copia di scorta**, con gli stessi codici:
 * vale quando la tabella non si legge, perché senza modelli di partenza l'editor torna a essere un
 * foglio bianco — ed è quel foglio bianco la ragione dei 3 moduli su 58 aziende.
 *
 * Chi aggiunge un modello: prima nella libreria (migrazione), poi qui con lo stesso `id` del `codice`.
 */
import { SCHEMA_COME_OGGI, type CampoModulo, type ModuloSchema } from "../../../supabase/functions/_shared/moduliCantiere";

/** `settori`: i valori di `companies.sector` a cui proporlo. Vuoto = in libreria, non proposto. */
export interface PresetModulo { id: string; nome: string; descrizione?: string; settori?: string[]; schema: ModuloSchema }

/** I settori dichiarabili in anagrafica (enum `company_sector`). */
export const SETTORI_AZIENDA = ["serramenti", "infissi", "bagni", "tetti", "fotovoltaico", "pittura", "ristrutturazioni", "altro"] as const;
export type SettoreAzienda = (typeof SETTORI_AZIENDA)[number];

const campo = (chiave: string, etichetta: string, tipo: CampoModulo["tipo"], extra: Partial<CampoModulo> = {}): CampoModulo => ({
  chiave, etichetta, tipo, obbligatorio: false, chi: "tutti", ditte: "tutti", quando: "sempre", livello: "rapportino", stampa: "interno", ...extra,
});
const rapportino = (campi: CampoModulo[]): ModuloSchema => ({ ...SCHEMA_COME_OGGI, campi });
const verbale = (voci: string[]): ModuloSchema => ({ ...SCHEMA_COME_OGGI, voci, dal_cantiere: true });
const DOCUMENTI = "Documenti e istruzioni consegnati";
const PULIZIA = "Pulizia e ripristino degli ambienti";

const statoLavoro = () => [
  campo("stato_lavoro", "Stato del lavoro", "select", {opzioni:["In corso","Fermo","Completato"]}),
  campo("impedimento", "Motivo del fermo", "textarea"),
  campo("responsabile_ripresa", "Chi segue la ripresa", "text"),
  campo("verifica_ripresa", "Prossima verifica", "date"),
];

export const PROFILI_OPERATIVI: PresetModulo[] = [
  {id:"artigiano_rapido", nome:"Artigiano · giornata rapida", descrizione:"Ore, descrizione e foto. Attiva le altre sezioni solo se servono.",
    schema:{...rapportino([]),blocchi:{fasi:false,materiali:false,mezzi:false,foto:true,straordinario:false,avanzamento:false}}},
  {id:"squadra_economia",nome:"Squadra in economia",descrizione:"Per chi registra i presenti. Imposta chi compila nelle regole delle presenze.",
    schema:{...rapportino([campo("referente_turno","Referente del turno","text"),campo("extra_autorizzati","Lavori extra autorizzati","textarea")]),blocchi:{...SCHEMA_COME_OGGI.blocchi,avanzamento:false}}},
  {id:"posa_misura",nome:"Posa a misura",descrizione:"Quantità sulle voci misurabili, zona di posa e lavori fuori contratto.",
    schema:{...rapportino([campo("zona_posa","Zona di posa","text",{livello:"fase"}),campo("extra_posa","Extra da autorizzare","textarea")]),avanzamento:{quantita_obbligatoria:true}}},
  {id:"scavi_macchine",nome:"Scavi e ore macchina",descrizione:"Ore, rifornimenti e consumi per macchina, viaggi e materiali.",
    schema:{...rapportino([campo("viaggi_scavo","Viaggi effettuati","number"),campo("mc_trasportati","Volume trasportato","number",{unita:"m³"})]),rilevazioni_mezzi:{ore:true,litri:true,consumo:true}}},
  {id:"appalto_corpo",nome:"Appalto a corpo",descrizione:"Fasi, avanzamento, fotografie e controlli in caso di fermo.",schema:rapportino(statoLavoro())},
  {id:"coordinamento_ditte",nome:"Coordinamento subappalti",descrizione:"Referente, attività affidate e responsabilità di ripresa per le squadre esterne.",
    schema:rapportino([campo("referente_ditta","Referente della ditta","text"),campo("attivita_affidate","Attività affidate","textarea",{livello:"fase"}),...statoLavoro()])},
];

export const PRESET_RAPPORTINO: PresetModulo[] = [
  { id: "edile", nome: "Edile e ristrutturazioni", settori: ["ristrutturazioni", "altro"],
    descrizione: "Sicurezza del cantiere e problemi del giorno: il minimo che serve a chi legge il rapportino domani.",
    schema: rapportino([
      campo("sicurezza_verificata", "Sicurezza verificata", "boolean"),
      campo("problemi_riscontrati", "Problemi riscontrati", "textarea"),
    ]) },
  { id: "serramenti", nome: "Serramenti e infissi", settori: ["serramenti", "infissi"],
    descrizione: "Pezzi posati per fase, misure da ricontrollare e sigillatura: quello che il cliente chiede al collaudo.",
    schema: rapportino([
      campo("pezzi_posati", "Pezzi posati", "number", { unita: "pz", livello: "fase" }),
      campo("misure_da_ricontrollare", "Misure da ricontrollare", "textarea"),
      campo("sigillatura_eseguita", "Sigillatura eseguita", "boolean"),
    ]) },
  { id: "impianti", nome: "Impianti",
    descrizione: "Prova, esito e codice dell'impianto: il rapportino diventa la traccia delle verifiche.",
    schema: rapportino([
      campo("prova_eseguita", "Prova eseguita", "boolean"),
      campo("esito_prova", "Esito prova", "select", { opzioni: ["Positivo", "Negativo", "Da ripetere"] }),
      campo("codice_impianto", "Codice impianto", "text"),
    ]) },
  { id: "fotovoltaico", nome: "Fotovoltaico", settori: ["fotovoltaico"],
    descrizione: "Moduli posati, stringhe collegate, messa a terra e prova dell'inverter: i numeri che vanno nel collaudo.",
    schema: rapportino([
      campo("moduli_posati", "Moduli posati", "number", { unita: "pz", livello: "fase", stampa: "cliente" }),
      campo("stringhe_collegate", "Stringhe collegate", "number", { chi: "capo" }),
      campo("messa_a_terra_verificata", "Messa a terra verificata", "boolean", { chi: "capo" }),
      campo("prova_inverter", "Prova inverter", "select", { opzioni: ["Positiva", "Negativa", "Da ripetere"], chi: "capo", quando: "fine_lavori", stampa: "cliente" }),
    ]) },
  { id: "bagni", nome: "Bagni e interni", settori: ["bagni"],
    descrizione: "Demolizione, impianti sotto traccia, sanitari posati e protezione degli ambienti del cliente.",
    schema: rapportino([
      campo("demolizione_completata", "Demolizione completata", "boolean"),
      campo("impianti_sotto_traccia", "Impianti sotto traccia", "multiselect", { opzioni: ["Idraulico", "Elettrico", "Nessuno"] }),
      campo("sanitari_posati", "Sanitari posati", "number", { unita: "pz" }),
      campo("protezione_ambienti", "Protezione degli ambienti", "boolean", { stampa: "cliente" }),
    ]) },
  { id: "tetti", nome: "Tetti e coperture", settori: ["tetti"],
    descrizione: "Metri quadri coperti per fase, ponteggio e linea vita: la sicurezza in quota scritta ogni giorno.",
    schema: rapportino([
      campo("mq_coperti", "Metri quadri coperti", "number", { unita: "m²", livello: "fase" }),
      campo("ponteggio_verificato", "Ponteggio verificato", "boolean", { chi: "capo", quando: "giornaliero" }),
      campo("linea_vita_agganciata", "Linea vita agganciata", "boolean", { quando: "giornaliero" }),
    ]) },
  { id: "pittura", nome: "Pittura e finiture", settori: ["pittura"],
    descrizione: "Metri quadri trattati, mani applicate e prodotto usato: il consuntivo di una tinteggiatura.",
    schema: rapportino([
      campo("mq_trattati", "Metri quadri trattati", "number", { unita: "m²", livello: "fase" }),
      campo("mani_applicate", "Mani applicate", "number"),
      campo("prodotto_usato", "Prodotto usato", "text"),
    ]) },
  { id: "movimento_terra", nome: "Movimento terra e scavi",
    descrizione: "Metri cubi scavati per fase, materiale portato via e viaggi: il rapportino che regge il computo.",
    schema: rapportino([
      campo("mc_scavati", "Metri cubi scavati", "number", { unita: "m³", livello: "fase" }),
      campo("materiale_trasportato", "Materiale trasportato", "text"),
      campo("viaggi", "Viaggi", "number", { unita: "nr" }),
    ]) },
  { id: "trasporti", nome: "Trasporti e consegne",
    descrizione: "Registra il riferimento della consegna e chi ha ricevuto la merce. Mezzo e chilometri restano nel registro viaggi.",
    schema: rapportino([
      campo("riferimento_consegna", "Riferimento consegna", "text"),
      campo("consegna_ricevuta_da", "Merce ricevuta da", "text"),
    ]) },
  { id: "manutenzioni", nome: "Manutenzione e assistenza",
    descrizione: "Descrivi il guasto, il lavoro svolto e se serve un secondo intervento.",
    schema: rapportino([
      campo("guasto_rilevato", "Guasto rilevato", "textarea"),
      campo("intervento_risolutivo", "Problema risolto", "boolean"),
      campo("note_ritorno", "Note per il prossimo intervento", "textarea"),
    ]) },
  ...PROFILI_OPERATIVI,
];

export const PRESET_VERBALE: PresetModulo[] = [
  { id: "verbale_generico", nome: "Collaudo generico", settori: ["altro", "ristrutturazioni"],
    descrizione: "Quattro voci che valgono su qualunque lavoro.",
    schema: verbale(["Lavorazioni previste e finiture", "Funzionamento delle parti installate", PULIZIA, DOCUMENTI]) },
  { id: "verbale_serramenti", nome: "Collaudo serramenti", settori: ["serramenti", "infissi"],
    descrizione: "Ante, guarnizioni, sigillature, vetri e ferramenta.",
    schema: verbale(["Apertura e chiusura ante", "Tenuta e guarnizioni", "Sigillature e finiture", "Vetri integri", "Ferramenta e maniglie", DOCUMENTI]) },
  { id: "verbale_fotovoltaico", nome: "Collaudo fotovoltaico", settori: ["fotovoltaico"],
    descrizione: "Moduli, quadri, inverter, terra e monitoraggio.",
    schema: verbale(["Moduli e fissaggi", "Quadri e protezioni", "Inverter in funzione", "Messa a terra", "Monitoraggio attivo", DOCUMENTI]) },
  { id: "verbale_impianti", nome: "Collaudo impianti",
    descrizione: "Funzionamento, tenuta, regolazioni e consegna.",
    schema: verbale(["Prova di funzionamento", "Prova di tenuta", "Regolazioni e parametri", PULIZIA, DOCUMENTI]) },
];

/**
 * I modelli da proporre a un'azienda, quelli del suo settore in testa. Nessun settore (o un settore che
 * nessun modello copre) non lascia a mani vuote: l'ordine della libreria mette per primo l'edile.
 */
export function presetPerSettore(preset: PresetModulo[], settore: string | null | undefined): PresetModulo[] {
  const del = (p: PresetModulo) => !!settore && (p.settori ?? []).includes(settore);
  return [...preset].sort((a, b) => Number(del(b)) - Number(del(a)));
}

/** Il modello che si propone per primo a questo settore. */
export function presetDelSettore(preset: PresetModulo[], settore: string | null | undefined): PresetModulo | undefined {
  return settore ? preset.find(p => (p.settori ?? []).includes(settore)) : undefined;
}
