/** Interventi legati alle porzioni reali della pianta. Coordinate e quote in cm.
 * Nessun prezzo, prestazione o diagnosi viene dedotto dal catalogo.
 * Le conferme sono legate all'impronta corrente della scheda e della geometria.
 */
import type { Origine, Punto, StatoPianta } from "./modello.ts";
import { ritagliaRegioniFinitura } from "./superficiFiniture.ts";

export type FamigliaInterventoEdilizio = "risanamento" | "balconi_cls" | "coperture" | "reti_esterne" | "strutture_locali" | "accessibilita" | "acustica" | "elettrico" | "gas" | "antincendio" | "dati_sicurezza" | "manutenzione";
export type BaseQuantitaIntervento = "superficie" | "lunghezza" | "volume" | "conteggio" | "manuale";
export type UnitaIntervento = "mq" | "m" | "mc" | "cad" | "corpo" | "kg";
export interface GeometriaIntervento {
  tipo: "area" | "percorso" | "punto";
  punti: Punto[];
  origine: Origine;
  fonte: string;
  quotaCm?: number;
}
export interface OggettoIntervento { tipo: "locale" | "muro" | "elemento" | "apertura"; id: string }
export interface EvidenzaIntervento { id: string; titolo: string; riferimento: string; tipo: "foto" | "documento" | "verbale" | "as_built" }
export interface LavorazioneIntervento {
  id: string;
  scelta: "prevista" | "opzionale" | "esclusa";
  motivazione?: string;
  /** Un eventuale override richiede fonte e origine; non sostituisce la geometria del disegno. */
  misura?: { quantita: number; unita: UnitaIntervento; origine: Origine; fonte: string };
  prezzo?: { valore: number; fonte: string; data: string; codice?: string };
}
export interface NodoIntervento { id: string; nome: string; posizione: Punto; quotaCm?: number; ruolo: string; origine: Origine; fonte: string }
export interface TrattoIntervento {
  id: string; daId: string; aId: string; vertici: Punto[];
  diametroMm?: number; materiale?: string; quotaInizioCm?: number; quotaFineCm?: number;
  larghezzaScavoCm?: number; profonditaScavoCm?: number; larghezzaRipristinoCm?: number;
  origine: Origine; fonte: string;
}
export interface VerificaIntervento { id: string; nome: string; esito: "attesa" | "conforme" | "non_conforme"; fonte: string; data?: string; scadenza?: string; firma?: string }
export interface InterventoEdilizio {
  id: string;
  famiglia: FamigliaInterventoEdilizio;
  titolo: string;
  oggetti: OggettoIntervento[];
  geometrie: GeometriaIntervento[];
  datiTecnici: Record<string, string | number | boolean>;
  lavorazioni: LavorazioneIntervento[];
  evidenze: EvidenzaIntervento[];
  nodi: NodoIntervento[];
  tratti: TrattoIntervento[];
  verifiche: VerificaIntervento[];
  condizioneEsistente: string;
  commessa?: string;
  fase?: string;
  riscontro?: { tecnico: string; riferimento: string; data: string; firma: string };
  installato?: { elementoId: string; versioneModello: string; matricola: string; garanzia: string; verbale: string; asBuilt: string; impiantoId?: string; verbaleId?: string; prossimaManutenzione?: string };
}
export interface CampoTecnicoIntervento { id: string; nome: string; tipo: "testo" | "numero"; unita?: string; richiesto?: boolean }
export interface VoceCatalogoIntervento { id: string; nome: string; base: BaseQuantitaIntervento; unita: UnitaIntervento; facoltativa?: boolean; campoFattore?: string; geometria?: "superficie" | "lunghezza"; rete?: "scavo" | "ripristino" | "nodi" }
export interface SchedaFamigliaIntervento {
  id: FamigliaInterventoEdilizio; nome: string; descrizione: string; richiedeTecnico: boolean;
  campi: CampoTecnicoIntervento[]; voci: VoceCatalogoIntervento[]; verifiche: string[];
}
const testo = (id: string, nome: string, richiesto = true): CampoTecnicoIntervento => ({ id, nome, tipo: "testo", richiesto });
const numero = (id: string, nome: string, unita: string, richiesto = true): CampoTecnicoIntervento => ({ id, nome, tipo: "numero", unita, richiesto });
const voce = (id: string, nome: string, base: BaseQuantitaIntervento, unita: UnitaIntervento, altre: Partial<VoceCatalogoIntervento> = {}): VoceCatalogoIntervento => ({ id, nome, base, unita, ...altre });
export const CATALOGO_INTERVENTI_EDILIZI: readonly SchedaFamigliaIntervento[] = [
  { id: "risanamento", nome: "Umidità, muffa e infiltrazioni", descrizione: "Delimitare la superficie; documentare causa e trattamento prima di confermarli.", richiedeTecnico: true,
    campi: [testo("causaIpotesi", "Causa ipotizzata"), testo("causaConfermata", "Causa riscontrata"), testo("trattamento", "Trattamento scelto e compatibilità"), numero("altezzaCm", "Altezza della porzione su parete", "cm", false)],
    voci: [voce("preparazione", "Preparazione e rimozione delle parti ammalorate", "superficie", "mq"), voce("trattamento", "Trattamento della causa riscontrata", "superficie", "mq"), voce("ripristino", "Ripristino e finitura", "superficie", "mq"), voce("protezione", "Protezione preventiva aggiuntiva", "superficie", "mq", { facoltativa: true })], verifiche: ["Riscontro della causa e compatibilità del trattamento", "Ricontrollo della superficie dopo il trattamento"] },
  { id: "balconi_cls", nome: "Balconi, frontalini e calcestruzzo", descrizione: "Identificare separatamente intradosso, frontalino e aree con armature esposte.", richiedeTecnico: true,
    campi: [testo("porzione", "Porzione: intradosso / frontalino / soletta"), testo("degrado", "Degrado e ferri esposti documentati"), testo("ciclo", "Ciclo di ripristino prescritto"), numero("spessoreCm", "Spessore di ripristino", "cm"), numero("altezzaCm", "Altezza frontalino", "cm", false)],
    voci: [voce("rimozione", "Rimozione del calcestruzzo degradato", "volume", "mc", { campoFattore: "spessoreCm" }), voce("ferri", "Pulizia e protezione dei ferri esposti", "manuale", "m", { facoltativa: true }), voce("ricostruzione", "Ricostruzione della porzione", "volume", "mc", { campoFattore: "spessoreCm" }), voce("finitura", "Protezione e finitura superficiale", "superficie", "mq")], verifiche: ["Valutazione del supporto e delle armature", "Controllo di ripristino e finitura"] },
  { id: "coperture", nome: "Riparazioni tetto, terrazzo e lattoneria", descrizione: "Tracciare zone e raccordi trattati e dichiarare le porzioni conservate.", richiedeTecnico: true,
    campi: [testo("difetto", "Difetto riscontrato"), testo("sistema", "Sistema di riparazione"), testo("conservato", "Porzioni conservate"), testo("raccordi", "Giunti, scarichi, raccordi e risvolti")],
    voci: [voce("rimozione", "Rimozione della porzione da riparare", "superficie", "mq"), voce("tenuta", "Ripristino della tenuta", "superficie", "mq"), voce("raccordi", "Raccordi, giunti e risvolti", "lunghezza", "m"), voce("lattoneria", "Riparazione della lattoneria", "lunghezza", "m", { facoltativa: true }), voce("scarichi", "Riparazione scarichi", "manuale", "cad", { facoltativa: true })], verifiche: ["Compatibilità dei materiali e dei raccordi", "Verifica di tenuta della porzione riparata"] },
  { id: "reti_esterne", nome: "Fognatura, meteoriche e drenaggi", descrizione: "Disegnare nodi e tratti con quote, diametri e sezioni di scavo documentati.", richiedeTecnico: true,
    campi: [testo("servizio", "Servizio della rete e recapito"), testo("recapito", "Riscontro del recapito e collegamenti"), testo("ripristino", "Pacchetto di ripristino della superficie")],
    voci: [voce("scavo", "Scavo dei tratti di rete", "volume", "mc", { rete: "scavo" }), voce("tubi", "Posa delle tubazioni", "lunghezza", "m"), voce("nodi", "Pozzetti e nodi", "conteggio", "cad", { rete: "nodi" }), voce("reinterro", "Reinterro dei tratti", "volume", "mc", { rete: "scavo" }), voce("ripristino", "Ripristino della pavimentazione", "superficie", "mq", { rete: "ripristino" })], verifiche: ["Quote, pendenze, diametri e recapito verificati dal tecnico", "Prova della rete e rilievo dei tratti posati"] },
  { id: "strutture_locali", nome: "Strutture locali, aperture e soppalchi", descrizione: "Le quantità e le prestazioni provengono dal progetto del tecnico incaricato.", richiedeTecnico: true,
    campi: [testo("intervento", "Tipo di intervento strutturale"), testo("progetto", "Progetto del tecnico e revisione"), testo("appoggi", "Elementi coinvolti, appoggi e quote"), testo("carichi", "Carichi e verifiche: riferimento al progetto")],
    voci: [voce("provvisionali", "Opere provvisionali previste dal progetto", "manuale", "corpo"), voce("aperture", "Realizzazione delle aperture prescritte", "manuale", "mq"), voce("struttura", "Fornitura e posa strutture dal progetto", "manuale", "kg"), voce("ripristino", "Ripristini connessi", "manuale", "mq")], verifiche: ["Conferma del progetto, degli appoggi e delle verifiche del tecnico", "Controlli e documenti finali previsti dal progetto"] },
  { id: "accessibilita", nome: "Accessibilità di bagno e percorsi", descrizione: "Collegare il percorso agli ingombri e documentare soglie, passaggi e dislivelli reali.", richiedeTecnico: true,
    campi: [numero("luceNettaCm", "Luce netta minima rilevata", "cm"), numero("sogliaCm", "Soglia da trattare", "cm"), numero("dislivelloCm", "Dislivello da superare", "cm"), testo("manovra", "Spazi di manovra e ingombri"), testo("soluzione", "Soluzione di accessibilità e riscontro del tecnico")],
    voci: [voce("percorso", "Adeguamento del percorso", "lunghezza", "m"), voce("soglie", "Adeguamento soglie e passaggi", "manuale", "cad"), voce("bagno", "Adeguamento del bagno e degli ingombri", "superficie", "mq", { facoltativa: true }), voce("ausili", "Installazione ausili prescritti", "manuale", "cad", { facoltativa: true })], verifiche: ["Riscontro di percorso, manovra, soglie e dislivelli", "Verifica degli ingombri e del percorso realizzato"] },
  { id: "acustica", nome: "Isolamento acustico", descrizione: "Pacchetti assegnati alle superfici effettive e dati del progetto acustico.", richiedeTecnico: true,
    campi: [testo("superficie", "Parete / pavimento / soffitto"), testo("pacchetto", "Materiali e stratigrafia del pacchetto"), numero("spessoreCm", "Spessore complessivo", "cm"), testo("raccordi", "Raccordi, disaccoppiamenti e attraversamenti"), testo("progetto", "Progetto acustico e prestazioni richieste"), numero("altezzaCm", "Altezza trattata su parete", "cm", false)],
    voci: [voce("preparazione", "Preparazione del supporto", "superficie", "mq"), voce("pacchetto", "Fornitura e posa del pacchetto acustico", "superficie", "mq"), voce("raccordi", "Raccordi e disaccoppiamenti", "lunghezza", "m"), voce("finitura", "Finitura del pacchetto", "superficie", "mq")], verifiche: ["Riscontro del progetto acustico e dei raccordi", "Verifica del pacchetto realizzato e prove previste"] },
  { id: "elettrico", nome: "Terra, equipotenziali e protezioni", descrizione: "Collegamenti e protezioni riferiti agli elementi e ai circuiti effettivi.", richiedeTecnico: true,
    campi: [testo("circuiti", "Circuiti ed elementi collegati"), testo("terra", "Nodo di terra e collegamenti equipotenziali"), testo("protezioni", "Protezioni e coordinamento dal progetto"), testo("sezioni", "Sezioni e materiali dei conduttori")],
    voci: [voce("terra", "Conduttori di terra ed equipotenziali", "lunghezza", "m"), voce("nodi", "Collegamenti a nodi e utenze", "conteggio", "cad", { rete: "nodi" }), voce("protezioni", "Installazione delle protezioni previste", "manuale", "cad"), voce("prove", "Prove e documentazione dell'impianto", "manuale", "corpo")], verifiche: ["Riscontro del progetto e del coordinamento delle protezioni", "Prove di terra, continuità e protezioni pertinenti"] },
  { id: "gas", nome: "Alimentazione gas", descrizione: "Tracciare contatore, intercettazioni e apparecchi con dati del progetto.", richiedeTecnico: true,
    campi: [testo("contatore", "Contatore e origine alimentazione"), testo("intercettazioni", "Intercettazioni e apparecchi collegati"), testo("materiali", "Materiale e posa delle tubazioni"), testo("progetto", "Progetto e riscontri tecnici")],
    voci: [voce("tubi", "Posa tubazioni gas", "lunghezza", "m"), voce("intercettazioni", "Intercettazioni e collegamenti", "conteggio", "cad", { rete: "nodi" }), voce("ripristini", "Ripristini dei tratti interessati", "lunghezza", "m"), voce("prove", "Prove e documentazione della rete gas", "manuale", "corpo")], verifiche: ["Riscontro del progetto e degli apparecchi collegati", "Prova di tenuta e documentazione pertinente"] },
  { id: "antincendio", nome: "Compartimentazioni e attraversamenti", descrizione: "Registrare le prestazioni richieste dal tecnico senza attribuirle automaticamente ai materiali.", richiedeTecnico: true,
    campi: [testo("compartimento", "Compartimento ed elementi interessati"), testo("prestazione", "Prestazione richiesta dal tecnico"), testo("sistema", "Sistema e documentazione del prodotto"), testo("attraversamenti", "Aperture e attraversamenti da proteggere"), numero("altezzaCm", "Altezza della superficie", "cm", false)],
    voci: [voce("pareti", "Realizzazione o adeguamento delle compartimentazioni", "superficie", "mq"), voce("aperture", "Protezione delle aperture", "manuale", "cad"), voce("attraversamenti", "Sigillatura degli attraversamenti", "manuale", "cad"), voce("documenti", "Verifiche e documentazione di posa", "manuale", "corpo")], verifiche: ["Conferma delle prestazioni e del sistema da parte del tecnico", "Verifica posa e documentazione di aperture e attraversamenti"] },
  { id: "dati_sicurezza", nome: "Dati, citofonia, allarmi e automazioni", descrizione: "Centrali e punti con collegamenti funzionali tracciati.", richiedeTecnico: false,
    campi: [testo("sistema", "Sistema e funzione"), testo("centrale", "Centrale, alimentazione e collegamenti"), testo("punti", "Punti e dispositivi collegati"), testo("cavi", "Cavi, canalizzazioni e configurazione")],
    voci: [voce("rete", "Cavi e canalizzazioni dedicate", "lunghezza", "m"), voce("punti", "Punti, centrali e dispositivi", "conteggio", "cad", { rete: "nodi" }), voce("configurazione", "Configurazione e prova funzionale", "manuale", "corpo")], verifiche: ["Verifica collegamenti funzionali e alimentazioni", "Prova funzionale e consegna configurazione"] },
  { id: "manutenzione", nome: "Riparazioni, consegna e manutenzione", descrizione: "La porzione riparata e l'elemento installato conservano versione, matricola, garanzia e verbali.", richiedeTecnico: false,
    campi: [testo("difetto", "Difetto o esigenza di manutenzione"), testo("azione", "Riparazione e ricambi previsti"), testo("piano", "Piano di manutenzione dell'installato")],
    voci: [voce("riparazione", "Riparazione della porzione o dell'elemento", "manuale", "corpo"), voce("ricambi", "Ricambi documentati", "manuale", "cad", { facoltativa: true }), voce("verifica", "Verifica e consegna dell'installato", "manuale", "corpo")], verifiche: ["Verifica della riparazione sull'elemento installato", "Verbale di consegna, as built e piano di manutenzione"] },
];

export function schedaIntervento(famiglia: FamigliaInterventoEdilizio): SchedaFamigliaIntervento {
  return CATALOGO_INTERVENTI_EDILIZI.find(f => f.id === famiglia)!;
}
export function creaInterventoEdilizio(famiglia: FamigliaInterventoEdilizio, id: string): InterventoEdilizio {
  const scheda = schedaIntervento(famiglia);
  return { id, famiglia, titolo: scheda.nome, oggetti: [], geometrie: [], datiTecnici: {},
    lavorazioni: scheda.voci.map(v => ({ id: v.id, scelta: v.facoltativa ? "opzionale" : "prevista" })),
    evidenze: [], nodi: [], tratti: [], condizioneEsistente: "",
    verifiche: scheda.verifiche.map((nome, n) => ({ id: `verifica-${n + 1}`, nome, esito: "attesa", fonte: "" })) };
}
const numeroFinito = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const positivo = (v: unknown): v is number => numeroFinito(v) && v > 0;
const testoValido = (v: unknown, max = 6000): v is string => typeof v === "string" && v.length <= max;
const pieno = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const dataValida = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const puntoValido = (v: unknown): v is Punto => !!v && typeof v === "object" && numeroFinito((v as Punto).x) && numeroFinito((v as Punto).y) && Math.abs((v as Punto).x) <= 1e7 && Math.abs((v as Punto).y) <= 1e7;
const origineValida = (v: unknown): v is Origine => ["rilevata", "da_documento", "stimata"].includes(String(v));
const oggetto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const area = (p: Punto[]) => Math.abs(p.reduce((s, a, k) => { const b = p[(k + 1) % p.length]; return s + a.x * b.y - b.x * a.y; }, 0)) / 2;
const lunghezza = (p: Punto[]) => p.slice(1).reduce((s, a, k) => s + Math.hypot(a.x - p[k].x, a.y - p[k].y), 0);
function poligonoSemplice(p: Punto[]): boolean {
  if (p.length < 3 || area(p) <= 1e-8) return false;
  const verso = (a: Punto, b: Punto, c: Punto) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const suSegmento = (a: Punto, b: Punto, c: Punto) => Math.abs(verso(a, b, c)) < 1e-8 && c.x >= Math.min(a.x, b.x) && c.x <= Math.max(a.x, b.x) && c.y >= Math.min(a.y, b.y) && c.y <= Math.max(a.y, b.y);
  for (let a = 0; a < p.length; a++) for (let b = a + 1; b < p.length; b++) {
    if (b === a + 1 || (a === 0 && b === p.length - 1)) continue;
    const q = p[(a + 1) % p.length], r = p[(b + 1) % p.length];
    if ((verso(p[a], q, p[b]) * verso(p[a], q, r) < 0 && verso(p[b], r, p[a]) * verso(p[b], r, q) < 0) ||
      suSegmento(p[a], q, p[b]) || suSegmento(p[a], q, r) || suSegmento(p[b], r, p[a]) || suSegmento(p[b], r, q)) return false;
  }
  return true;
}
/** Consente HTTPS o ID gestiti dall'archivio; mai HTML, javascript, file o data URL. */
export function riferimentoEvidenzaSicuro(v: string): boolean {
  if (!pieno(v) || v.length > 2000 || ([...v].some(c => c.charCodeAt(0) < 32) || /[<>]/.test(v))) return false;
  if (/^(documento|foto|verbale|as-built|impianto):[\w./-]+$/u.test(v)) return !v.includes("..");
  try { const u = new URL(v); return u.protocol === "https:" && !u.username && !u.password; } catch { return false; }
}
/** Valida il contenitore persistito. I dati incompleti sono bozze valide; i valori corrotti no. */
export function validaInterventiEdilizi(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 200) return ["Interventi edilizi: elenco non valido (massimo 200)."];
  const errori: string[] = [], ids = new Set<string>();
  const stringaControllo = (v: unknown): string => typeof v === "string" ? v : "";
  const lista = (v: unknown, max: number): v is unknown[] => Array.isArray(v) && v.length <= max;
  const idValido = (v: unknown) => testoValido(v, 150) && /^[\w:.-]+$/u.test(v);
  const geometriaValida = (g: unknown) => {
    if (!oggetto(g) || !["area", "percorso", "punto"].includes(stringaControllo(g.tipo)) || !lista(g.punti, 1000) || !g.punti.every(puntoValido) || !origineValida(g.origine) || !testoValido(g.fonte) || (g.quotaCm !== undefined && !numeroFinito(g.quotaCm))) return false;
    const p = g.punti as Punto[];
    return g.tipo === "area" ? poligonoSemplice(p) : g.tipo === "percorso" ? p.length >= 2 && lunghezza(p) > 0 : p.length === 1;
  };
  for (const raw of value) {
    if (!oggetto(raw)) { errori.push("Intervento edilizio: scheda non valida."); continue; }
    const e = `Intervento ${stringaControllo(raw.id).slice(0, 150)}`;
    const segnala = (ok: boolean, nome: string) => { if (!ok) errori.push(`${e}: ${nome} non valido.`); };
    segnala(idValido(raw.id) && !ids.has(stringaControllo(raw.id)), "identificativo"); ids.add(stringaControllo(raw.id));
    const scheda = CATALOGO_INTERVENTI_EDILIZI.find(s => s.id === raw.famiglia);
    segnala(!!scheda, "famiglia");
    segnala(testoValido(raw.titolo, 300) && testoValido(raw.condizioneEsistente), "titolo o condizione esistente");
    for (const k of ["commessa", "fase"]) segnala(raw[k] === undefined || testoValido(raw[k], 500), k);
    segnala(lista(raw.oggetti, 500) && raw.oggetti.every(o => oggetto(o) && ["locale", "muro", "elemento", "apertura"].includes(stringaControllo(o.tipo)) && idValido(o.id)), "riferimenti agli oggetti");
    segnala(lista(raw.geometrie, 100) && raw.geometrie.reduce<number>((n, g) => n + (oggetto(g) && Array.isArray(g.punti) ? g.punti.length : 0), 0) <= 4000 && raw.geometrie.every(geometriaValida), "geometria (massimo 4000 punti complessivi)");
    segnala(oggetto(raw.datiTecnici) && Object.keys(raw.datiTecnici).length <= 80 && Object.entries(raw.datiTecnici).every(([k, v]) => !!scheda?.campi.some(c => c.id === k) && (scheda?.campi.find(c => c.id === k)?.tipo === "numero" ? numeroFinito(v) && v >= 0 : testoValido(v))), "dati tecnici");
    const vociIds = new Set<string>();
    segnala(lista(raw.lavorazioni, 100) && raw.lavorazioni.every(l => {
      if (!oggetto(l) || !scheda?.voci.some(v => v.id === l.id) || vociIds.has(stringaControllo(l.id)) || !["prevista", "opzionale", "esclusa"].includes(stringaControllo(l.scelta)) || (l.motivazione !== undefined && !testoValido(l.motivazione))) return false;
      vociIds.add(stringaControllo(l.id));
      if (l.misura !== undefined && (!oggetto(l.misura) || !positivo(l.misura.quantita) || !["mq", "m", "mc", "cad", "corpo", "kg"].includes(stringaControllo(l.misura.unita)) || !origineValida(l.misura.origine) || !testoValido(l.misura.fonte))) return false;
      if (l.prezzo !== undefined && (!oggetto(l.prezzo) || !numeroFinito(l.prezzo.valore) || l.prezzo.valore < 0 || !testoValido(l.prezzo.fonte) || !dataValida(l.prezzo.data) || (l.prezzo.codice !== undefined && !testoValido(l.prezzo.codice, 200)))) return false;
      return true;
    }), "lavorazioni o prezzi");
    const nodiIds = new Set<string>();
    segnala(lista(raw.nodi, 500) && raw.nodi.every(n => {
      if (!oggetto(n) || !idValido(n.id) || nodiIds.has(stringaControllo(n.id)) || !testoValido(n.nome, 300) || !testoValido(n.ruolo, 300) || !origineValida(n.origine) || !testoValido(n.fonte) || !puntoValido(n.posizione) || (n.quotaCm !== undefined && !numeroFinito(n.quotaCm))) return false;
      nodiIds.add(stringaControllo(n.id)); return true;
    }), "nodi");
    const trattiIds = new Set<string>();
    segnala(lista(raw.tratti, 500) && raw.tratti.every(tr => {
      if (!oggetto(tr) || !idValido(tr.id) || trattiIds.has(stringaControllo(tr.id)) || !nodiIds.has(stringaControllo(tr.daId)) || !nodiIds.has(stringaControllo(tr.aId)) || tr.daId === tr.aId || !lista(tr.vertici, 1000) || !tr.vertici.every(puntoValido) || !origineValida(tr.origine) || !testoValido(tr.fonte) || (tr.materiale !== undefined && !testoValido(tr.materiale, 500))) return false;
      trattiIds.add(stringaControllo(tr.id));
      return ["diametroMm", "larghezzaScavoCm", "profonditaScavoCm", "larghezzaRipristinoCm"].every(k => tr[k] === undefined || positivo(tr[k])) && ["quotaInizioCm", "quotaFineCm"].every(k => tr[k] === undefined || numeroFinito(tr[k]));
    }), "tratti della rete");
    segnala(!Array.isArray(raw.tratti) || raw.tratti.reduce((n: number, tr) => n + (oggetto(tr) && Array.isArray(tr.vertici) ? tr.vertici.length + 2 : 0), 0) <= 8000, "rete (massimo 8000 punti complessivi)");
    const evidenzeIds = new Set<string>();
    segnala(lista(raw.evidenze, 300) && raw.evidenze.every(ev => {
      if (!oggetto(ev) || !idValido(ev.id) || evidenzeIds.has(stringaControllo(ev.id)) || !testoValido(ev.titolo, 500) || !["foto", "documento", "verbale", "as_built"].includes(stringaControllo(ev.tipo)) || typeof ev.riferimento !== "string" || !riferimentoEvidenzaSicuro(ev.riferimento)) return false;
      evidenzeIds.add(stringaControllo(ev.id)); return true;
    }), "evidenze");
    const verificheIds = new Set<string>();
    segnala(lista(raw.verifiche, 100) && raw.verifiche.every(v => {
      if (!oggetto(v) || !idValido(v.id) || verificheIds.has(stringaControllo(v.id)) || !testoValido(v.nome, 500) || !["attesa", "conforme", "non_conforme"].includes(stringaControllo(v.esito)) || !testoValido(v.fonte)) return false;
      verificheIds.add(stringaControllo(v.id));
      return ["data", "scadenza"].every(k => v[k] === undefined || dataValida(v[k])) && (v.firma === undefined || testoValido(v.firma, 150));
    }), "verifiche");
    if (raw.riscontro !== undefined) segnala(oggetto(raw.riscontro) && testoValido(raw.riscontro.tecnico, 500) && testoValido(raw.riscontro.riferimento) && dataValida(raw.riscontro.data) && testoValido(raw.riscontro.firma, 150), "riscontro tecnico");
    if (raw.installato !== undefined) { const a = raw.installato; segnala(oggetto(a) && ["elementoId", "versioneModello", "matricola", "garanzia", "verbale", "asBuilt"].every(k => testoValido(a[k])) && ["impiantoId", "verbaleId"].every(k => a[k] === undefined || testoValido(a[k], 200)) && (a.prossimaManutenzione === undefined || dataValida(a.prossimaManutenzione)), "dati dell'installato"); }
  }
  return errori;
}

export interface PrimitivaIntervento { interventoId: string; famiglia: FamigliaInterventoEdilizio; etichetta: string; tipo: GeometriaIntervento["tipo"]; punti: Punto[]; quotaCm?: number; quoteCm?: number[]; origine: Origine; fonte: string; altezzaCm?: number }
function geometriaOggetto(i: InterventoEdilizio, r: OggettoIntervento, pianta?: StatoPianta): GeometriaIntervento | undefined {
  if (!pianta) return undefined;
  if (r.tipo === "locale") { const o = pianta.locali.find(o => o.id === r.id); if (o) return { tipo: "area", punti: o.contorno, origine: o.origineMisure?.contorno ?? o.origine, fonte: `Locale ${o.nome} (${o.id})` }; }
  if (r.tipo === "muro") { const o = pianta.muri.find(o => o.id === r.id); if (o) return { tipo: "percorso", punti: [o.p1, o.p2], origine: o.origineMisure?.lunghezza ?? o.origine, fonte: `Muro ${o.id}` }; }
  if (r.tipo === "elemento") { const o = pianta.elementi.find(o => o.id === r.id); if (o) return { tipo: "punto", punti: [o.posizione], origine: o.origineMisure?.posizione ?? o.origine, fonte: `Elemento ${o.etichetta || o.tipo} (${o.id})` }; }
  if (r.tipo === "apertura") {
    const o = pianta.aperture.find(o => o.id === r.id), m = pianta.muri.find(m => m.id === o?.muroId);
    if (o && m) { const l = Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y); if (l > 0) return { tipo: "percorso", punti: [o.offset, o.offset + o.larghezza].map(k => ({ x: m.p1.x + k * (m.p2.x - m.p1.x) / l, y: m.p1.y + k * (m.p2.y - m.p1.y) / l })), origine: o.origineMisure?.larghezza ?? o.origine, fonte: `Apertura ${o.id}` }; }
  }
}
export function puntiTrattoIntervento(i: InterventoEdilizio, tr: TrattoIntervento): Punto[] {
  const a = i.nodi.find(n => n.id === tr.daId), b = i.nodi.find(n => n.id === tr.aId);
  return a && b ? [a.posizione, ...tr.vertici, b.posizione] : [];
}
/** Le quote intermedie sono interpolate lungo il percorso con pendenza costante.
 * Senza entrambi gli estremi la sola lunghezza in pianta resta indicativa.
 */
export function misuraTrattoIntervento(i: InterventoEdilizio, tr: TrattoIntervento): { lunghezzaM: number; quoteCm?: number[]; indicativa: boolean } {
  const punti = puntiTrattoIntervento(i, tr), inPianta = lunghezza(punti);
  if (!punti.length || (inPianta === 0 && tr.vertici.length > 0) || !numeroFinito(tr.quotaInizioCm) || !numeroFinito(tr.quotaFineCm)) return { lunghezzaM: inPianta / 100, indicativa: true };
  const delta = tr.quotaFineCm - tr.quotaInizioCm;
  let percorsa = 0;
  const quoteCm = punti.map((p, n) => {
    if (n) percorsa += Math.hypot(p.x - punti[n - 1].x, p.y - punti[n - 1].y);
    return tr.quotaInizioCm! + delta * (inPianta > 0 ? percorsa / inPianta : n / Math.max(1, punti.length - 1));
  });
  return { lunghezzaM: Math.hypot(inPianta, delta) / 100, quoteCm, indicativa: false };
}
export function primitiveInterventiEdilizi(interventi: InterventoEdilizio[], pianta?: StatoPianta): PrimitivaIntervento[] {
  return interventi.flatMap(i => {
    const geometrie = [...(i.geometrie.length ? i.geometrie : i.oggetti.flatMap(r => { const g = geometriaOggetto(i, r, pianta); return g ? [g] : []; })),
      ...i.tratti.map(tr => { const m = misuraTrattoIntervento(i, tr); return { tipo: "percorso" as const, punti: puntiTrattoIntervento(i, tr), origine: tr.origine, fonte: tr.fonte, quotaCm: m.quoteCm?.[0], quoteCm: m.quoteCm }; }),
      ...i.nodi.map(n => ({ tipo: "punto" as const, punti: [n.posizione], quotaCm: n.quotaCm, origine: n.origine, fonte: n.fonte }))];
    return geometrie.filter(g => g.punti.length).map(g => ({ ...g, interventoId: i.id, famiglia: i.famiglia, etichetta: i.titolo, altezzaCm: typeof i.datiTecnici.altezzaCm === "number" ? i.datiTecnici.altezzaCm : undefined }));
  });
}
function impronta(v: unknown): string {
  const ordina = (v: unknown): unknown => Array.isArray(v) ? v.map(ordina) : oggetto(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, ordina(v[k])])) : v;
  const s = JSON.stringify(ordina(v)); let hash = 2166136261;
  for (let n = 0; n < s.length; n++) { hash ^= s.charCodeAt(n); hash = Math.imul(hash, 16777619); }
  return `ie-${(hash >>> 0).toString(16)}`;
}
/** Non include i verbali di prova: le prove successive non invalidano il riscontro del progetto. */
export function firmaInterventoEdilizio(i: InterventoEdilizio, pianta?: StatoPianta): string {
  const riferimenti = i.oggetti.map(r => r.tipo === "locale" ? pianta?.locali.find(o => o.id === r.id) : r.tipo === "muro" ? pianta?.muri.find(o => o.id === r.id) : r.tipo === "elemento" ? pianta?.elementi.find(o => o.id === r.id) : { apertura: pianta?.aperture.find(o => o.id === r.id), muro: pianta?.muri.find(m => m.id === pianta.aperture.find(o => o.id === r.id)?.muroId) });
  return impronta({ elementoInstallato: pianta?.elementi.find(e => e.id === i.installato?.elementoId), famiglia: i.famiglia, oggetti: i.oggetti, riferimenti, geometrie: primitiveInterventiEdilizi([i], pianta), dati: i.datiTecnici,
    lavorazioni: i.lavorazioni.map(({ prezzo: _prezzo, ...l }) => l), nodi: i.nodi, tratti: i.tratti,
    condizione: i.condizioneEsistente, installato: i.installato });
}
/** Riscontro volatile ottenuto dai permessi e dalle query correnti, mai persistito nel modello. */
export interface RiscontroArchivioInstallato { impiantoId: string; verbaleId: string; stato: "verificato" | "non_verificato" | "non_disponibile" }
export interface ContestoInterventiEdilizi { installati?: Readonly<Record<string, RiscontroArchivioInstallato>> }
function archivioInstallatoVerificato(i: InterventoEdilizio, contesto?: ContestoInterventiEdilizi): boolean {
  const a = i.installato, r = contesto?.installati?.[i.id];
  return !!a && !!r && r.stato === "verificato" && r.impiantoId === a.impiantoId && r.verbaleId === a.verbaleId;
}
export interface RigaComputoIntervento {
  id: string; interventoId: string; famiglia: FamigliaInterventoEdilizio; descrizione: string; fase: string;
  unita: UnitaIntervento; quantita: number | null; quantitaIndicativa: boolean; origine: Origine; stimata: boolean;
  criterio: string; formula: string; fonti: string[]; controlli: string[];
  prezzo?: number; prezzoFonte?: { fonte: string; data: string; codice?: string }; importo: number | null;
}
function dentroArea(p: Punto, punti: Punto[]): boolean {
  let interno = false;
  for (let a = 0, b = punti.length - 1; a < punti.length; b = a++) {
    const x = punti[a], y = punti[b];
    if ((x.y > p.y) !== (y.y > p.y) && p.x < (y.x - x.x) * (p.y - x.y) / (y.y - x.y) + x.x) interno = !interno;
  }
  return interno;
}
/** Le porzioni sullo stesso piano si misurano una sola volta. Piani diversi restano distinti. */
export function areaNettaInterventoMq(geometrie: Pick<GeometriaIntervento, "tipo" | "punti" | "quotaCm">[]): number {
  if (geometrie.filter(g => g.tipo === "area").reduce((n, g) => n + g.punti.length, 0) > 4000) return 0;
  const gruppi = new Map<number, Punto[][]>();
  for (const g of geometrie.filter(g => g.tipo === "area")) {
    if (!g.punti.every(puntoValido) || !poligonoSemplice(g.punti) || (g.quotaCm !== undefined && !numeroFinito(g.quotaCm))) return 0;
    const q = g.quotaCm ?? 0; gruppi.set(q, [...(gruppi.get(q) ?? []), g.punti]);
  }
  let superficie = 0;
  for (const poligoni of gruppi.values()) superficie += poligoni.length === 1 ? area(poligoni[0]) : ritagliaRegioniFinitura(poligoni, p => poligoni.some(g => dentroArea(p, g))).reduce((somma, r) => somma + area(r), 0);
  return superficie / 10000;
}
function misuraVoce(i: InterventoEdilizio, voce: VoceCatalogoIntervento, scelta: LavorazioneIntervento, pianta?: StatoPianta): Pick<RigaComputoIntervento, "quantita" | "origine" | "formula" | "fonti" | "controlli"> {
  if (scelta.misura) {
    const m = scelta.misura;
    return { quantita: m.unita === voce.unita && positivo(m.quantita) ? m.quantita : null, origine: m.origine, formula: `${m.quantita} ${m.unita} da misura esplicita`, fonti: [m.fonte], controlli: [...(!pieno(m.fonte) ? ["Fonte della quantità mancante"] : []), ...(m.unita !== voce.unita ? ["Unità della misura diversa dalla lavorazione"] : [])] };
  }
  const base = { quantita: null as number | null, origine: "stimata" as Origine, formula: "Quantità da documentare", fonti: [] as string[], controlli: [] as string[] };
  if (voce.base === "manuale") return { ...base, controlli: ["Quantità e fonte da progetto, rilievo o documento"] };
  if (voce.rete === "nodi") return { ...base, quantita: i.nodi.length || null, formula: `${i.nodi.length} nodi censiti`, fonti: i.nodi.map(n => n.fonte), origine: i.nodi.some(n => n.origine === "stimata") ? "stimata" : i.nodi.some(n => n.origine === "da_documento") ? "da_documento" : "rilevata", controlli: !i.nodi.length ? ["Nodi da disegnare"] : i.nodi.some(n => !pieno(n.fonte)) ? ["Fonte dei nodi mancante"] : [] };
  const tratti = i.tratti.map(t => ({ t, ...misuraTrattoIntervento(i, t), l: misuraTrattoIntervento(i, t).lunghezzaM }));
  const controlliQuote = tratti.some(t => t.indicativa) ? ["Quote iniziale e finale mancanti: lunghezza 2D indicativa, da riscontrare"] : [];
  if (voce.rete === "scavo" || voce.rete === "ripristino") {
    if (!tratti.length) return { ...base, controlli: ["Tracciato di rete da disegnare"] };
    const validi = tratti.every(({ t, l }) => l > 0 && (voce.rete === "scavo" ? positivo(t.larghezzaScavoCm) && positivo(t.profonditaScavoCm) : positivo(t.larghezzaRipristinoCm)));
    return { quantita: validi ? tratti.reduce((s, { t, l }) => s + (voce.rete === "scavo" ? l * t.larghezzaScavoCm! / 100 * t.profonditaScavoCm! / 100 : l * t.larghezzaRipristinoCm! / 100), 0) : null,
      origine: tratti.some(({ t }) => t.origine === "stimata") ? "stimata" : tratti.some(({ t }) => t.origine === "da_documento") ? "da_documento" : "rilevata",
      formula: voce.rete === "scavo" ? `Σ lunghezza ${controlliQuote.length ? "2D indicativa dove mancano le quote" : "3D"} tratto (m) × larghezza scavo (cm)/100 × profondità (cm)/100; quote intermedie a pendenza costante` : `Σ lunghezza ${controlliQuote.length ? "2D indicativa dove mancano le quote" : "3D"} tratto (m) × larghezza ripristino (cm)/100; quote intermedie a pendenza costante`,
      fonti: tratti.map(({ t }) => t.fonte), controlli: [...controlliQuote, ...(validi ? [] : ["Sezioni di scavo o larghezza di ripristino mancanti"])] };
  }
  const primitive = primitiveInterventiEdilizi([i], pianta).filter(g => g.tipo !== "punto");
  const aree = primitive.filter(g => g.tipo === "area"), percorsi = primitive.filter(g => g.tipo === "percorso");
  const percorsiMisura = i.tratti.length ? i.tratti.map(t => ({ tipo: "percorso" as const, punti: puntiTrattoIntervento(i, t), origine: t.origine, fonte: t.fonte })) : percorsi;
  const selezionate = voce.base === "lunghezza" ? percorsiMisura : aree.length ? aree : percorsi;
  if (!selezionate.length) return { ...base, controlli: [voce.base === "lunghezza" ? "Percorso da disegnare o misurare" : "Superficie da delimitare o misurare"] };
  let q: number, formula: string;
  if (voce.base === "lunghezza") { q = tratti.length ? tratti.reduce((s, t) => s + t.lunghezzaM, 0) : selezionate.reduce((s, g) => s + lunghezza(g.punti) / 100, 0); formula = tratti.length ? (controlliQuote.length ? "Σ lunghezza in pianta (cm)/100: quote mancanti, valore 2D indicativo" : "Σ √(lunghezza in pianta² + differenza quote²)/100; quote intermedie interpolate a pendenza costante") : "Σ lunghezza percorsi (cm)/100"; }
  else {
    const h = i.datiTecnici.altezzaCm;
    if (!aree.length && !positivo(h)) return { ...base, controlli: ["Altezza della superficie lungo il percorso mancante"] };
    q = aree.length ? areaNettaInterventoMq(aree) : percorsi.reduce((s, g) => s + lunghezza(g.punti) / 100 * (h as number) / 100, 0);
    formula = aree.length ? "Σ area netta dell’unione dei poligoni coplanari (cm²)/10000" : `Σ lunghezza percorsi (cm)/100 × altezza ${h} cm/100`;
    if (voce.base === "volume") { const spessore = i.datiTecnici[voce.campoFattore || "spessoreCm"]; if (!positivo(spessore)) return { ...base, controlli: ["Spessore da documentare per il volume"] }; q *= spessore / 100; formula += ` × spessore ${spessore} cm/100`; }
  }
  const origine: Origine = selezionate.some(g => g.origine === "stimata") ? "stimata" : selezionate.some(g => g.origine === "da_documento") ? "da_documento" : "rilevata";
  return { quantita: q > 0 ? q : null, origine, formula, fonti: selezionate.map(g => g.fonte), controlli: [...(voce.base === "lunghezza" ? controlliQuote : []), ...(selezionate.some(g => !pieno(g.fonte)) ? ["Fonte della geometria mancante"] : [])] };
}
/** Controlli di progetto indipendenti dal computo: evita ricorsioni con la completezza. */
export function controlliTecniciInterventoEdilizio(i: InterventoEdilizio, pianta?: StatoPianta, contesto?: ContestoInterventiEdilizi): string[] {
  const errori = validaInterventiEdilizi([i]);
  const s = schedaIntervento(i.famiglia); if (!s || errori.length) return errori.length ? errori : ["Famiglia non riconosciuta"];
  const controlli: string[] = [];
  const richiedi = (ok: unknown, messaggio: string) => { if (!ok) controlli.push(messaggio); };
  richiedi(pieno(i.condizioneEsistente), "Condizione esistente da documentare");
  richiedi(i.evidenze.some(e => e.tipo === "foto" || e.tipo === "documento"), "Evidenza della condizione esistente mancante");
  richiedi(i.geometrie.length || i.oggetti.length || i.tratti.length, "Porzione reale da individuare");
  richiedi(pieno(i.commessa) && pieno(i.fase), "Commessa e fase da collegare");
  for (const r of i.oggetti) richiedi(geometriaOggetto(i, r, pianta), `Oggetto ${r.id} non trovato nella pianta corrente`);
  for (const c of s.campi.filter(c => c.richiesto)) richiedi(c.tipo === "numero" ? numeroFinito(i.datiTecnici[c.id]) && Number(i.datiTecnici[c.id]) >= 0 : pieno(i.datiTecnici[c.id]), `Dato tecnico da confermare: ${c.nome}`);
  for (const voce of s.voci) {
    const l = i.lavorazioni.find(l => l.id === voce.id);
    richiedi(l, `Decisione mancante sulla lavorazione: ${voce.nome}`);
    if (l && l.scelta !== "prevista") richiedi(pieno(l.motivazione), `Motivazione mancante per la scelta ${l.scelta}: ${voce.nome}`);
  }
  if (s.richiedeTecnico) richiedi(i.riscontro && pieno(i.riscontro.tecnico) && pieno(i.riscontro.riferimento) && dataValida(i.riscontro.data) && i.riscontro.firma === firmaInterventoEdilizio(i, pianta), "Riscontro del tecnico sulla versione corrente mancante o da aggiornare");
  if (["reti_esterne", "gas", "elettrico", "dati_sicurezza"].includes(i.famiglia)) {
    const raggiunti = new Set<string>(i.nodi[0] ? [i.nodi[0].id] : []);
    for (let n = 0; n < i.nodi.length; n++) for (const tr of i.tratti) { if (raggiunti.has(tr.daId)) raggiunti.add(tr.aId); if (raggiunti.has(tr.aId)) raggiunti.add(tr.daId); }
    richiedi(i.nodi.length >= 2 && i.tratti.length && i.nodi.every(n => raggiunti.has(n.id) && pieno(n.ruolo) && pieno(n.fonte) && n.origine !== "stimata"), "Rete funzionale: nodi, ruoli, fonti e collegamenti da confermare");
    for (const t of i.tratti) {
      richiedi(positivo(misuraTrattoIntervento(i, t).lunghezzaM) && pieno(t.fonte) && t.origine !== "stimata", `Tratto ${t.id}: geometria e fonte da confermare`);
      if (["reti_esterne", "gas"].includes(i.famiglia)) richiedi(positivo(t.diametroMm) && pieno(t.materiale) && numeroFinito(t.quotaInizioCm) && numeroFinito(t.quotaFineCm), `Tratto ${t.id}: diametro, materiale e quote da documentare`);
    }
  }
  if (i.famiglia === "manutenzione") {
    const a = i.installato;
    richiedi(a && [a.elementoId, a.versioneModello, a.matricola, a.garanzia, a.impiantoId, a.verbaleId].every(pieno), "Installato: elemento, versione, matricola, garanzia e collegamenti archivio da documentare");
    richiedi(a && pianta?.elementi.some(e => e.id === a.elementoId && e.stato !== "da_demolire"), "Elemento installato non trovato nella pianta corrente");
    richiedi(archivioInstallatoVerificato(i, contesto), "Collegamento installato e verbale da verificare all’apertura in archivio nell’azienda corrente");
  }
  for (let n = 0; n < s.verifiche.length; n++) richiedi(i.verifiche.find(v => v.id === `verifica-${n + 1}`)?.scadenza, `Scadenza della verifica da pianificare: ${s.verifiche[n]}`);
  if (i.verifiche.some(v => v.esito === "non_conforme")) controlli.push("Verifiche non conformi: risolvere prima dell'esecuzione");
  return controlli;
}

export function computaInterventiEdilizi(interventi: InterventoEdilizio[] = [], pianta?: StatoPianta, contesto?: ContestoInterventiEdilizi): RigaComputoIntervento[] {
  return interventi.flatMap(i => {
    const scheda = schedaIntervento(i.famiglia); if (!scheda) return [];
    const controlliProgetto = controlliTecniciInterventoEdilizio(i, pianta, contesto);
    return i.lavorazioni.filter(l => l.scelta === "prevista").flatMap(l => {
      const voce = scheda.voci.find(v => v.id === l.id); if (!voce) return [];
      const m = misuraVoce(i, voce, l, pianta);
      if (m.quantita !== null && (!Number.isFinite(m.quantita) || m.quantita <= 0)) { m.quantita = null; m.controlli.push("Quantità non valida"); }
      const controlli = [...controlliProgetto, ...m.controlli, ...(m.origine === "stimata" ? ["Quantità stimata: richiede riscontro"] : []), ...(l.prezzo && !pieno(l.prezzo.fonte) ? ["Fonte del prezzo mancante"] : [])];
      return [{ id: `${i.id}:${l.id}`, interventoId: i.id, famiglia: i.famiglia, descrizione: `${i.titolo} · ${voce.nome}`, fase: i.fase || "Interventi edilizi", unita: voce.unita, ...m, controlli,
        quantitaIndicativa: m.origine === "stimata" || controlli.length > 0, stimata: m.origine === "stimata", criterio: m.formula,
        prezzo: l.prezzo?.valore, prezzoFonte: l.prezzo ? { fonte: l.prezzo.fonte, data: l.prezzo.data, codice: l.prezzo.codice } : undefined,
        importo: m.quantita !== null && !controlli.length && m.origine !== "stimata" && l.prezzo && pieno(l.prezzo.fonte) ? m.quantita * l.prezzo.valore : null }];
    });
  });
}
export interface CompletezzaInterventoEdilizio { stato: "bozza" | "eseguibile" | "chiuso"; mancanti: string[]; chiusuraMancante: string[] }
export function completezzaInterventoEdilizio(i: InterventoEdilizio, pianta?: StatoPianta, contesto?: ContestoInterventiEdilizi): CompletezzaInterventoEdilizio {
  const mancanti = validaInterventiEdilizi([i]), chiusuraMancante: string[] = [];
  const scheda = schedaIntervento(i.famiglia);
  if (!scheda || mancanti.length) return { stato: "bozza", mancanti, chiusuraMancante: [] };
  const richiedi = (ok: unknown, testo: string) => { if (!ok) mancanti.push(testo); };
  richiedi(pieno(i.titolo), "Titolo dell'intervento");
  richiedi(pieno(i.condizioneEsistente), "Condizione esistente documentata");
  richiedi(i.geometrie.length || i.oggetti.length || i.tratti.length, "Porzione reale: selezionare oggetti o disegnare area/percorso");
  for (const r of i.oggetti) richiedi(geometriaOggetto(i, r, pianta), `Oggetto ${r.id} non trovato nella pianta corrente`);
  for (const c of scheda.campi.filter(c => c.richiesto)) richiedi(c.tipo === "numero" ? numeroFinito(i.datiTecnici[c.id]) && Number(i.datiTecnici[c.id]) >= 0 : pieno(i.datiTecnici[c.id]), `Dato tecnico: ${c.nome}`);
  richiedi(pieno(i.commessa) && pieno(i.fase), "Collegamento a commessa e fase");
  richiedi(i.evidenze.some(e => e.tipo === "foto" || e.tipo === "documento"), "Fotografia o documento della condizione esistente");
  for (const v of scheda.voci) { const l = i.lavorazioni.find(l => l.id === v.id); richiedi(l, `Decisione sulla lavorazione: ${v.nome}`); if (l && l.scelta !== "prevista") richiedi(pieno(l.motivazione), `Motivare la scelta ${l.scelta}: ${v.nome}`); }
  richiedi(i.lavorazioni.some(l => l.scelta === "prevista"), "Almeno una lavorazione prevista");
  for (const r of computaInterventiEdilizi([i], pianta, contesto)) {
    richiedi(r.quantita !== null && !r.stimata && r.fonti.length > 0 && r.fonti.every(pieno), `Quantità con riscontro e fonte: ${r.descrizione}`);
    richiedi(r.prezzo !== undefined && r.prezzoFonte && pieno(r.prezzoFonte.fonte), `Prezzo con fonte e data: ${r.descrizione}`);
  }
  if (["reti_esterne", "gas", "elettrico", "dati_sicurezza"].includes(i.famiglia)) {
    richiedi(i.nodi.length >= 2 && i.tratti.length > 0, "Rete funzionale: almeno due nodi e un collegamento");
    const connessi = new Set(i.tratti.flatMap(t => [t.daId, t.aId]));
    const raggiunti = new Set<string>(i.nodi[0] ? [i.nodi[0].id] : []);
    for (let n = 0; n < i.nodi.length; n++) for (const tr of i.tratti) { if (raggiunti.has(tr.daId)) raggiunti.add(tr.aId); if (raggiunti.has(tr.aId)) raggiunti.add(tr.daId); }
    richiedi(i.nodi.every(n => raggiunti.has(n.id)), "Nodi della rete collegati in un unico sistema funzionale");
    richiedi(i.nodi.every(n => connessi.has(n.id) && pieno(n.ruolo) && pieno(n.fonte) && n.origine !== "stimata"), "Ruolo e collegamento di tutti i nodi");
    for (const t of i.tratti) {
      richiedi(positivo(misuraTrattoIntervento(i, t).lunghezzaM) && pieno(t.fonte) && t.origine !== "stimata", `Tratto ${t.id}: percorso e fonte confermati`);
      if (["reti_esterne", "gas"].includes(i.famiglia)) richiedi(positivo(t.diametroMm) && pieno(t.materiale) && numeroFinito(t.quotaInizioCm) && numeroFinito(t.quotaFineCm), `Tratto ${t.id}: diametro, materiale e quote documentate`);
    }
  }
  const firma = firmaInterventoEdilizio(i, pianta);
  if (scheda.richiedeTecnico) richiedi(i.riscontro && pieno(i.riscontro.tecnico) && pieno(i.riscontro.riferimento) && dataValida(i.riscontro.data) && i.riscontro.firma === firma, "Riscontro del tecnico sulla versione corrente di geometria e dati");
  if (i.famiglia === "manutenzione") {
    const a = i.installato;
    richiedi(a && [a.elementoId, a.versioneModello, a.matricola, a.garanzia].every(pieno), "Elemento installato, versione, matricola e garanzia (indicare non applicabile se documentato)");
    richiedi(a && pianta?.elementi.some(e => e.id === a.elementoId && e.stato !== "da_demolire"), "Elemento installato presente nella pianta corrente");
    richiedi(a?.impiantoId && a?.verbaleId, "Collegamenti archivio: anagrafica impianto e verbale");
    richiedi(archivioInstallatoVerificato(i, contesto), "Collegamento installato e verbale da verificare all’apertura in archivio nell’azienda corrente");
    if (!a || !pieno(a.verbale) || !pieno(a.asBuilt) || !a.prossimaManutenzione) chiusuraMancante.push("Verbale, as built e prossima manutenzione dell'installato");
  }
  for (let n = 0; n < scheda.verifiche.length; n++) {
    const v = i.verifiche.find(v => v.id === `verifica-${n + 1}`);
    if (!v?.scadenza) mancanti.push(`Scadenza della verifica: ${scheda.verifiche[n]}`);
    if (!v || v.esito !== "conforme" || !pieno(v.fonte) || !v.data || v.firma !== firma) chiusuraMancante.push(`Esito documentato sulla versione corrente: ${scheda.verifiche[n]}`);
  }
  if (i.verifiche.some(v => v.esito === "non_conforme")) mancanti.push("Risolvere le verifiche non conformi");
  if (!i.evidenze.some(e => e.tipo === "verbale")) chiusuraMancante.push("Verbale finale allegato");
  if (!i.evidenze.some(e => e.tipo === "as_built")) chiusuraMancante.push("Documento as built allegato");
  return { stato: mancanti.length ? "bozza" : chiusuraMancante.length ? "eseguibile" : "chiuso", mancanti: [...new Set(mancanti)], chiusuraMancante };
}
