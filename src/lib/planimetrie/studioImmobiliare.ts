import { lavoriDelLocale } from "./lavoriLocale";
import { nomiAmbienti } from "@/lib/planimetrie/nomiAmbienti";
import { mqConSfrido, posaSpostamento } from "./fornituraPavimento";
import { misuraSuperficiFiniture, copertureFinitureLocali, righeComputoSuperficiFiniture } from "../../../shared/planimetrie/superficiFiniture";
import { computaInterventiEdilizi } from "../../../shared/planimetrie/interventiEdilizi";
import { DISPOSITIVI_SICUREZZA, misuraDotazione } from "../../../shared/planimetrie/accessoriParete.ts";
import { applicaRiscontroStudio, chiaveMisuraStudio, firmaGeometriaComputo } from "./completaVoceStudio";
import { battiscopaEffettivo, MATERIALI_BATTISCOPA } from "../../../shared/planimetrie/battiscopa.ts";
import { facceBattiscopa, misuraPosaBattiscopa, posaResiduaParete } from "../../../shared/planimetrie/misureBattiscopa.ts";
import { materialiDelProgetto, statoConMateriali } from "../../../shared/planimetrie/materialiProgetto.ts";
import { areaPoligono, assiDelMuro, interniSovrapposti, lunghezzaMuro, puntoNelPoligono } from "../../../shared/planimetrie/geometria.ts";
import { eAmbienteInterno, funzionePareteDaVerificare, NOMI_AREA, origineMisura, scalaModelloDaVerificare, type Livello, type Locale, type MisuraLavorazione, type Muro, type Planimetria, type PrezzoVocePlanimetria, type Proposta, type TipoArea } from "../../../shared/planimetrie/modello.ts";
import { calcolaQuantita, NOMI_ACCESSORI, nomeElemento, OPZIONI_QUANTITA_PREDEFINITE, type MappaQuantita } from "../../../shared/planimetrie/quantita.ts";
import { RETI_ENERGETICHE_COMPUTO } from "../../../shared/planimetrie/retiEnergeticheComputo.ts";
import { metriConSfrido, percorsiImpianti, type LineaImpianto } from "../../../shared/planimetrie/impianti.ts";
import { zoneRadianti } from "../../../shared/planimetrie/pavimentoRadiante.ts";
import { circuitiRadianti, nomeCircuito } from "../../../shared/planimetrie/circuitiRadianti.ts";
import { firmaRiscontroTecnico, muriPortantiModificati } from "../../../shared/planimetrie/urbanistica.ts";
import { bozzaVuota, calcolaVoce, misuraVuota, oggettoStudioComputo, voceVuota, type BozzaComputo } from "@/lib/computo/editorNativo";
import { unitaDellEdificio } from "./unita";
import { NOMI_SANITARI, sanitariNelLocale } from "./spostamentoBagno";
import { percorsiPlanimetrie } from "./render/percorsi";
import { capitoloRigaStudio, eNuovaCostruzione, righeNuovaCostruzione } from "./nuovaCostruzione";
import { CAMPI } from "./campiSport";
import { LISTINO_IMPIANTI } from "./listinoImpianti";
import { eVoceDellaSicurezza, RICARICO_PREZZARIO, vociDellaSicurezza } from "./sicurezzaComputo";

const COMUNI = "Parti comuni";
const SCALA_DA_RISCONTRARE = "Scala del modello da riscontrare";
const STRUTTURA_DA_RISCONTRARE = "Quantità sospesa in attesa del riscontro strutturale nel fascicolo";
const FUNZIONE_DA_RISCONTRARE = "Quantità sospesa in attesa del riscontro della funzione della parete";
export const NOTA_QUANTITA_RIPRESA = "Quantità ripresa dalla revisione precedente. Confrontala con le misure aggiornate della variante.";
const nomeGruppo = (l?: Locale) => l?.unita?.trim() && !/comun|condominial|androne/i.test(l.unita) ? l.unita.trim() : COMUNI;
const etichettaGruppo = (g: string) => g === COMUNI ? g : `Unità ${g}`;
const area = (l: Locale) => areaPoligono(l.contorno) / 10_000;
const arrotonda = (n: number) => Math.round(n * 100) / 100;
const italiano = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 3 });

function gruppoParete(m: Muro, locali: Locale[]): string {
  const { normale } = assiDelMuro(m);
  const x = (m.p1.x + m.p2.x) / 2, y = (m.p1.y + m.p2.y) / 2;
  const d = m.spessore / 2 + 2;
  const lati = [1,-1].flatMap(s => {
    const l = locali.find(l => puntoNelPoligono({ x: x + s*d*normale.x, y: y + s*d*normale.y }, l.contorno));
    return l ? [nomeGruppo(l)] : [];
  });
  return lati.length && lati.every(g => g === lati[0]) ? lati[0] : COMUNI;
}

export interface RigaStudio {
  id: string;
  livelloId: string;
  piano: string;
  fase: string;
  descrizione: string;
  gruppo: string;
  /** «m³» solo per le voci della nuova costruzione (scavi, calcestruzzi). */
  unita: "m²" | "m³" | "cad" | "m" | "a corpo" | "kg" | "l";
  quantita: number | null;
  pavimento?: { materiale: string; tipo: "posa" | "fornitura"; sfrido?: number; soloPosa?: boolean; cambiato?: boolean };
  criterio: string;
  chiave?: string;
  stimata: boolean;
  riferimento?: { tipo: "locale" | "muro" | "apertura"; id: string; fatto?: boolean };
  quantificazioneSospesa?: boolean;
  /** Lettura del disegno non calibrato. Non partecipa a quantità contrattuali o importi. */
  quantitaIndicativa?: number;
  prezzo?: PrezzoVocePlanimetria;
  misuraConfermata?: MisuraLavorazione;
  riscontroScaduto?: boolean;
  /** Nel computo va a parte: proposta al cliente, fuori dal totale dei lavori (le opere esterne di una sopraelevazione). */
  aParte?: boolean;
}

const VOCI_IMPIANTI = [
  ...["vmc","bocchetta_vmc_mandata","bocchetta_vmc_estrazione","presa_aria_esterna","espulsione_aria"].map((tipo,i)=>({
    chiave:`elementi:nuovo:${tipo}.numero`,descrizione:["Unità VMC con recupero","Bocchetta aria nuova VMC","Bocchetta estrazione VMC","Terminale presa aria esterna","Terminale espulsione VMC"][i],unita:"cad" as const,fase:"Ventilazione meccanica"})),
  { chiave: "impianti:elettrico.corrugato_ml", descrizione: "Corrugato elettrico", unita: "m", fase: "Impianti elettrici", linea: "elettrica" },
  { chiave: "impianti:elettrico.cavo_ml", descrizione: "Cavo unipolare", unita: "m", fase: "Impianti elettrici", linea: "elettrica" },
  { chiave: "impianti:acqua.tubo_ml", descrizione: "Tubi acqua sanitaria", unita: "m", fase: "Impianti idrico-sanitari", linea: "acqua" },
  { chiave: "impianti:scarico.tubo_ml", descrizione: "Tubi di scarico", unita: "m", fase: "Impianti idrico-sanitari", linea: "scarico" },
  { chiave: "impianti:clima.rame_ml", descrizione: "Tubi linea frigorifera", unita: "m", fase: "Impianti di climatizzazione", linea: "frigorifera" },
  { chiave: "impianti:clima.condensa_ml", descrizione: "Tubi di scarico condensa", unita: "m", fase: "Impianti di climatizzazione", linea: "condensa" },
  { chiave: "impianti:riscaldamento.tubo_ml", descrizione: "Mandata e ritorno riscaldamento", unita: "m", fase: "Impianti di riscaldamento", linea: "riscaldamento" },
  ...RETI_ENERGETICHE_COMPUTO.map(rete => ({
    chiave: "impianti:" + rete.soggetto + "." + rete.misura, descrizione: rete.descrizione, unita: "m" as const, fase: rete.fase, linea: rete.linea,
  })),
  { chiave: "elementi:nuovo:inverter.numero", descrizione: "Inverter fotovoltaico", unita: "cad", fase: "Impianti fotovoltaici" },
  { chiave: "elementi:nuovo:batteria_accumulo.numero", descrizione: "Batteria di accumulo", unita: "cad", fase: "Impianti fotovoltaici" },
  { chiave: "elementi:nuovo:wallbox.numero", descrizione: "Wallbox di ricarica", unita: "cad", fase: "Impianti elettrici" },
  { chiave: "elementi:nuovo:bocchetta_mandata.numero", descrizione: "Bocchetta di mandata", unita: "cad", fase: "Impianti di climatizzazione" },
  { chiave: "elementi:nuovo:bocchetta_ripresa.numero", descrizione: "Bocchetta di ripresa", unita: "cad", fase: "Impianti di climatizzazione" },
  { chiave: "elementi:nuovo:unita_canalizzata.numero", descrizione: "Unità interna canalizzata", unita: "cad", fase: "Impianti di climatizzazione" },
  { chiave: "elementi:nuovo:camino_legna.numero", descrizione: "Camino a legna", unita: "cad", fase: "Impianti fumari" },
  { chiave: "elementi:nuovo:camino_pellet.numero", descrizione: "Camino a pellet", unita: "cad", fase: "Impianti fumari" },
  { chiave: "elementi:nuovo:camino_gas.numero", descrizione: "Camino a gas", unita: "cad", fase: "Impianti fumari" },
  { chiave: "elementi:nuovo:camino_elettrico.numero", descrizione: "Camino elettrico", unita: "cad", fase: "Impianti elettrici" },
  { chiave: "elementi:nuovo:terminale_fumi.numero", descrizione: "Terminale di evacuazione fumi", unita: "cad", fase: "Impianti fumari" },
  ...DISPOSITIVI_SICUREZZA.map(d => ({ chiave: `elementi:nuovo:${d.tipo}.numero`, descrizione: d.nome, unita: "cad" as const, fase: "Impianti di sicurezza" })),
  { chiave: "elementi:nuovo:quadro_elettrico.numero", descrizione: "Quadro elettrico", unita: "cad", fase: "Impianti elettrici" },
  { chiave: "elementi:nuovo:presa.numero", descrizione: "Punto presa", unita: "cad", fase: "Impianti elettrici" },
  { chiave: "elementi:nuovo:punto_luce.numero", descrizione: "Punto luce", unita: "cad", fase: "Impianti elettrici" },
  { chiave: "elementi:nuovo:interruttore.numero", descrizione: "Punto di comando", unita: "cad", fase: "Impianti elettrici" },
  { chiave: "elementi:nuovo:punto_acqua.numero", descrizione: "Punto acqua", unita: "cad", fase: "Impianti idrico-sanitari" },
  { chiave: "elementi:nuovo:scarico.numero", descrizione: "Punto di scarico", unita: "cad", fase: "Impianti idrico-sanitari" },
  { chiave: "elementi:nuovo:collettore.numero", descrizione: "Collettore acqua", unita: "cad", fase: "Impianti idrico-sanitari" },
  { chiave: "elementi:nuovo:wc.numero", descrizione: "WC", unita: "cad", fase: "Sanitari" },
  { chiave: "elementi:nuovo:bidet.numero", descrizione: "Bidet", unita: "cad", fase: "Sanitari" },
  { chiave: "elementi:nuovo:lavabo.numero", descrizione: "Lavabo", unita: "cad", fase: "Sanitari" },
  { chiave: "elementi:nuovo:doccia.numero", descrizione: "Doccia", unita: "cad", fase: "Sanitari" },
  { chiave: "elementi:nuovo:vasca.numero", descrizione: "Vasca", unita: "cad", fase: "Sanitari" },
  { chiave: "elementi:nuovo:scaldasalviette.numero", descrizione: "Scaldasalviette", unita: "cad", fase: "Impianti di riscaldamento" },
  { chiave: "elementi:nuovo:caldaia.numero", descrizione: "Caldaia", unita: "cad", fase: "Impianti di riscaldamento" },
  { chiave: "elementi:nuovo:pompa_calore.numero", descrizione: "Pompa di calore", unita: "cad", fase: "Impianti di riscaldamento" },
  { chiave: "elementi:nuovo:bollitore.numero", descrizione: "Bollitore per acqua sanitaria", unita: "cad", fase: "Impianti idrico-sanitari" },
  { chiave: "elementi:nuovo:termostato.numero", descrizione: "Termostato", unita: "cad", fase: "Impianti di riscaldamento" },
  { chiave: "elementi:nuovo:termosifone.numero", descrizione: "Radiatore", unita: "cad", fase: "Impianti di riscaldamento" },
  { chiave: "elementi:nuovo:split.numero", descrizione: "Unità interna split", unita: "cad", fase: "Impianti di climatizzazione" },
  { chiave: "elementi:nuovo:unita_esterna.numero", descrizione: "Unità esterna climatizzatore", unita: "cad", fase: "Impianti di climatizzazione" },
  { chiave: "elementi:nuovo:colonna_scarico.numero", descrizione: "Colonna di scarico proposta", unita: "cad", fase: "Impianti idrico-sanitari" },
  // Strutture e opere esterne disegnate: senza queste righe una scala o un cancello nuovi non entravano in nessun conto.
  ...([["scala", "Scala"], ["scala_u", "Scala a U"], ["scala_chiocciola", "Scala a chiocciola"], ["ascensore", "Ascensore"], ["pilastro", "Pilastro"],
    ["trave", "Trave"], ["solaio", "Solaio"], ["muro_contenimento", "Muro di contenimento"]] as const)
    .map(([tipo, descrizione]) => ({ chiave: `elementi:nuovo:${tipo}.numero`, descrizione, unita: "cad" as const, fase: "Strutture" })),
  { chiave: "elementi:nuovo:lucernario.numero", descrizione: "Finestra per tetti", unita: "cad", fase: "Aperture" },
  ...([["piscina", "Piscina"], ["idromassaggio", "Minipiscina idromassaggio"], ["pergola", "Pergola"], ["cancello_pedonale", "Cancello pedonale"],
    ["cancello_carrabile", "Cancello carrabile"], ["lampione", "Lampione da giardino"], ["faretto_giardino", "Faretto o segnapasso da esterno"],
    ["irrigatore", "Irrigatore"], ["pozzetto", "Pozzetto"], ["barbecue", "Barbecue in muratura"]] as const)
    .map(([tipo, descrizione]) => ({ chiave: `elementi:nuovo:${tipo}.numero`, descrizione, unita: "cad" as const, fase: "Esterni" })),
  ...CAMPI.map(c => ({ chiave: `elementi:nuovo:${c.tipo}.numero`, descrizione: c.nome, unita: "cad" as const, fase: "Esterni" })),
] as const;

/** In una nuova costruzione scale, telaio, piscina, pergola e idromassaggio hanno già la loro riga in nuovaCostruzione.ts. */
const GIA_NELLA_COSTRUZIONE = /:nuovo:(scala|scala_u|scala_chiocciola|pilastro|trave|solaio|piscina|idromassaggio|pergola)\./;

/** Cosa si smonta per davvero: apparecchi, terminali e impianti. Gli arredi si spostano, non sono un lavoro. */
export const eDaRimuovere = (tipo: string) => ["wc", "bidet", "lavabo", "doccia", "vasca", "cucina", "caldaia"].includes(tipo)
  || LISTINO_IMPIANTI.some(v => v.id === `elementi:${tipo}.numero` && v.capitolo !== "Sport");

/** I sanitari di un bagno che si sposta: la loro rimozione è nella voce dello spostamento. */
export function sanitariDaSpostare(piano: Livello, origineId: string) {
  const origine = piano.fatto.locali.find(l => l.id === origineId);
  return origine ? sanitariNelLocale(piano.fatto.elementi, origine) : [];
}

/** Gli apparecchi di oggi che nel progetto non ci sono più. Quelli di un bagno o di una cucina che si sposta hanno già la loro voce. */
function rimozioniNelComputo(piano: Livello, p: Proposta): RigaStudio[] {
  const nelProgetto = new Set(p.elementi.filter(e => e.stato !== "da_demolire").map(e => e.id));
  const spostati = new Set<string>();
  for (const s of p.spostamentiBagno ?? []) for (const e of sanitariDaSpostare(piano, s.origineId)) spostati.add(e.id);
  for (const s of p.spostamentiCucina ?? []) {
    const origine = piano.fatto.locali.find(l => l.id === s.origineId);
    if (origine) for (const e of piano.fatto.elementi) if (e.tipo === "cucina" && puntoNelPoligono(e.posizione, origine.contorno)) spostati.add(e.id);
  }
  const perTipo = new Map<string, number>();
  for (const e of piano.fatto.elementi) {
    if (nelProgetto.has(e.id) || spostati.has(e.id) || !eDaRimuovere(e.tipo)) continue;
    perTipo.set(e.tipo, (perTipo.get(e.tipo) ?? 0) + 1);
  }
  return [...perTipo].map(([tipo, quanti]): RigaStudio => ({
    id: `rimozione-${piano.id}-${tipo}`, livelloId: piano.id, piano: piano.nome, fase: "Demolizioni", gruppo: "Rimozioni del piano",
    descrizione: `Rimozione apparecchio · ${nomeElemento(tipo)}`, unita: "cad", quantita: quanti, stimata: false,
    criterio: "Presenti nello stato di fatto e assenti nel progetto. Verifica smontaggio e chiusura degli attacchi.",
  }));
}

/** Prati, vialetti e pavimentazioni nuovi di una ristrutturazione. In una nuova costruzione li conta nuovaCostruzione.ts. */
function areeEsterneNelComputo(piano: Livello, p: Proposta, scalaIncerta: boolean): RigaStudio[] {
  const oggi = new Set((piano.fatto.aree ?? []).map(a => a.id));
  const perTipo = new Map<TipoArea, number>();
  for (const a of p.aree ?? []) {
    if (a.tipo === "lotto" || a.stato === "da_demolire" || a.contorno.length < 3 || oggi.has(a.id) && a.stato !== "nuovo") continue;
    perTipo.set(a.tipo, (perTipo.get(a.tipo) ?? 0) + areaPoligono(a.contorno) / 10_000);
  }
  return [...perTipo].map(([tipo, mq]): RigaStudio => ({
    id: `impianto-${piano.id}-esterni:${tipo}.superficie_mq`, livelloId: piano.id, piano: piano.nome, fase: "Esterni", gruppo: "Esterni",
    descrizione: NOMI_AREA[tipo], unita: "m²", quantita: scalaIncerta ? null : arrotonda(mq),
    ...(scalaIncerta ? { quantitaIndicativa: arrotonda(mq) } : {}),
    criterio: scalaIncerta ? SCALA_DA_RISCONTRARE : "Superficie delle aree nuove disegnate all’esterno", stimata: true, quantificazioneSospesa: scalaIncerta,
  }));
}

/** Solo dotazioni aggiunte come oggetti autonomi. I collegamenti di una cappa restano opere impiantistiche. */
function accessoriNelComputo(piano: Livello, p: Proposta): RigaStudio[] {
  const righe = new Map<string, RigaStudio>();
  for (const e of p.elementi) {
    if (e.stato !== "nuovo" || !Object.hasOwn(NOMI_ACCESSORI, e.tipo)) continue;
    const tipo = e.tipo as keyof typeof NOMI_ACCESSORI;
    const locale = p.locali.find(l => l.id === e.localeId) ?? p.locali.find(l => puntoNelPoligono(e.posizione, l.contorno));
    const id = `accessorio:${tipo}:${locale?.id ?? piano.id}`;
    const esistente = righe.get(id);
    const misura = misuraDotazione(e);
    const sospesa = misura.unita !== "cad" && scalaModelloDaVerificare(piano);
    const stimata = misura.unita !== "cad" && e.origine === "stimata";
    if (esistente) {
      if (sospesa) esistente.quantitaIndicativa = (esistente.quantitaIndicativa ?? 0) + misura.quantita;
      else esistente.quantita = (esistente.quantita ?? 0) + misura.quantita;
      esistente.stimata ||= stimata;
      continue;
    }
    righe.set(id, { id, livelloId: piano.id, piano: piano.nome, fase: "Accessori e dotazioni",
      descrizione: [NOMI_ACCESSORI[tipo], locale?.nome].filter(Boolean).join(" · "), gruppo: locale ? etichettaGruppo(nomeGruppo(locale)) : piano.nome,
      unita: misura.unita, quantita: sospesa ? null : misura.quantita, criterio: sospesa ? SCALA_DA_RISCONTRARE : misura.criterio, stimata,
      ...(sospesa ? { quantificazioneSospesa: true, quantitaIndicativa: misura.quantita } : {}),
      ...(locale ? { riferimento: { tipo: "locale", id: locale.id } } : {}) });
  }
  return [...righe.values()];
}

export type AmbitoComputoImpianti = "integrazione" | "rifacimento";

function impiantiNelComputo(doc: Planimetria, piano: Livello, proposta: Proposta, scalaIncerta: boolean, mappaEdificio: MappaQuantita, modo: AmbitoComputoImpianti, misureBagni: ReadonlyMap<string, { prima: number; dopo: number }>): RigaStudio[] {
  const ambito = `progetto:${proposta.id}`;
  const mappa = doc.livelli.length === 1 ? mappaEdificio
    : calcolaQuantita({ ...doc, livelli: [{ ...piano, proposte: [proposta] }] });
  const disegnati = new Map<LineaImpianto, number>();
  const percorsi = percorsiImpianti(proposta);
  if (proposta.tracciatiImpianti?.length) for (const p of percorsi.percorsi) {
    if (p.vertici) disegnati.set(p.linea, (disegnati.get(p.linea) ?? 0) + 1);
  }
  const costruzione = eNuovaCostruzione(doc);
  const righe = VOCI_IMPIANTI.flatMap<RigaStudio>(voce => {
    if (costruzione && GIA_NELLA_COSTRUZIONE.test(voce.chiave)) return [];
    const dopoNuovo = mappa[`${ambito}:${voce.chiave}`]?.valore ?? 0;
    const conservati = voce.unita === "cad" && modo === "rifacimento"
      ? mappa[`${ambito}:${voce.chiave.replace(":nuovo:", ":esistente:")}`]?.valore ?? 0 : 0;
    const delBagno = misureBagni.get(voce.chiave);
    const giaNelBagno = voce.unita === "cad" && modo === "rifacimento"
      ? misureBagni.get(voce.chiave.replace(":nuovo:", ":esistente:"))?.dopo ?? 0 : 0;
    const dopo = dopoNuovo + conservati - (delBagno?.dopo ?? 0) - giaNelBagno;
    const prima = voce.unita === "m" && modo === "integrazione" ? Math.max(0, (mappa[`fatto:${voce.chiave}`]?.valore ?? 0) - (delBagno?.prima ?? 0)) : 0;
    if (dopo <= prima) return [];
    const sospesa = voce.unita === "m" && scalaIncerta;
    const quanti = "linea" in voce ? disegnati.get(voce.linea) ?? 0 : 0;
    return [{
      id: `impianto-${piano.id}-${voce.chiave}`, livelloId: piano.id, piano: piano.nome, fase: voce.fase,
      descrizione: voce.descrizione, gruppo: voce.fase === "Esterni" || voce.fase === "Strutture" ? voce.fase : "Impianti del piano", unita: voce.unita,
      quantita: sospesa ? null : arrotonda(dopo - prima),
      ...(sospesa ? { quantitaIndicativa: arrotonda(dopo - prima) } : {}),
      criterio: sospesa ? SCALA_DA_RISCONTRARE : voce.unita === "m"
        ? [
          modo === "rifacimento" ? "Rifacimento completo delle linee rappresentate nel progetto."
            : prima > 0 ? `Integrazione rispetto alla rete disegnata: ${italiano(dopo)} m nel progetto, ${italiano(prima)} m nello stato di fatto.`
            : "Lo stato di fatto non ha metri calcolabili per questa rete: la quantità coincide con quella del progetto. Verifica gli impianti esistenti.",
          quanti > 0 ? `${quanti} ${quanti === 1 ? "tratto disegnato" : "tratti disegnati"} nel progetto.` : "",
          "Conferma percorsi, calate e dimensioni.",
        ].filter(Boolean).join(" ")
        : modo === "rifacimento" ? "Punti presenti nel progetto, compresi quelli esistenti. Conferma tipo e posizione."
        : "Elementi nuovi nella variante. Conferma tipo e posizione.",
      stimata: true, quantificazioneSospesa: sospesa,
    }];
  });
  const daComputare = proposta.elementi.filter(e => e.stato !== "da_demolire" && (modo === "rifacimento" || e.stato === "nuovo"));
  for (const rete of RETI_ENERGETICHE_COMPUTO) {
    if (!percorsi.mancano.includes(rete.mancante)) continue;
    const terminali = daComputare.filter(e => (rete.utenze as readonly string[]).includes(e.tipo));
    const collegati = new Set(percorsi.percorsi.filter(p => p.linea === rete.linea).flatMap(p => [p.daId,p.aId]));
    const mancanti = terminali.filter(e => !collegati.has(e.id));
    if (mancanti.length) righe.push({
      id: "impianto-" + piano.id + "-da-rilevare-" + rete.linea, piano: piano.nome, livelloId: piano.id, gruppo: "Impianti del piano",
      fase: rete.fase, descrizione: rete.descrizione + " · tratte mancanti", unita: "m", quantita: null, stimata: false, quantificazioneSospesa: true,
      criterio: "Rileva il percorso per i collegamenti ancora assenti (" + mancanti.map(e => e.id).join(", ") + "). Le tratte già disegnate hanno una voce distinta.",
    });
  }
  if (daComputare.some(e => e.tipo === "campo_fotovoltaico")) {
    const numero = mappa[ambito + ":impianti:fotovoltaico.pannelli"]?.valore;
    righe.push({id: "impianto-" + piano.id + "-moduli-fotovoltaici", livelloId: piano.id, piano: piano.nome, fase: "Impianti fotovoltaici",
      gruppo: "Impianti del piano", descrizione: "Moduli fotovoltaici del campo", unita: "cad", quantita: scalaIncerta || !numero ? null : numero,
      quantitaIndicativa: scalaIncerta ? numero : undefined, quantificazioneSospesa: scalaIncerta || !numero, stimata: true,
      criterio: numero ? "Moduli collocabili sulla falda configurata. Conferma disposizione e numero con il progetto fotovoltaico."
        : "Il simbolo indica il punto di raccolta del campo. Rileva il numero di moduli o configura la posa sulla falda." });
  }
  return righe;
}

function radianteNelComputo(piano: Livello, proposta: Proposta, scalaIncerta: boolean, modo: AmbitoComputoImpianti): RigaStudio[] {
  const precedenti = new Map((modo === "rifacimento" ? [] : zoneRadianti(piano.fatto)).map(z => [z.locale.id, z]));
  const circuiti = circuitiRadianti(proposta);
  const retiUguali = JSON.stringify(piano.fatto.collettoreRadiante) === JSON.stringify(proposta.collettoreRadiante);
  const numero = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 2 });
  const righe = zoneRadianti(proposta).flatMap(({ locale, zona, superficieMq, tuboM }): RigaStudio[] => {
    const prima = precedenti.get(locale.id);
    const zonaUguale = prima && prima.zona.passoCm === zona.passoCm && prima.zona.superficieEsclusaMq === zona.superficieEsclusaMq &&
      prima.locale.contorno.length === locale.contorno.length &&
      locale.contorno.every(p => prima.locale.contorno.some(q => Math.hypot(q.x - p.x, q.y - p.y) < 0.1));
    if (zonaUguale && retiUguali) return [];
    const base: Pick<RigaStudio, "livelloId" | "piano" | "fase" | "gruppo" | "criterio" | "stimata" | "quantificazioneSospesa" | "riferimento"> = {
      livelloId: piano.id, piano: piano.nome, fase: "Impianti di riscaldamento", gruppo: etichettaGruppo(nomeGruppo(locale)),
      criterio: scalaIncerta ? SCALA_DA_RISCONTRARE :
        `Passo ${zona.passoCm.toLocaleString("it-IT")} cm. Dimensiona circuiti, collegamenti al collettore e posa.`,
      stimata: true, quantificazioneSospesa: scalaIncerta, riferimento: { tipo: "locale", id: locale.id },
    };
    const chiave = `progetto:${proposta.id}:locale:${locale.id}`;
    const delLocale = circuiti.filter(c => c.localeId === locale.id);
    const locali: RigaStudio[] = [
      ...(!zonaUguale ? [{ ...base, id: `${locale.id}-radiante-pannelli`, descrizione: `Pannelli per pavimento radiante · ${locale.nome}`,
        chiave: `${chiave}.radiante_mq`, unita: "m²" as const, quantita: scalaIncerta ? null : arrotonda(superficieMq) }] : []),
      ...delLocale.map(c => ({ ...base, id: `${locale.id}-radiante-circuito-${c.numero}`, descrizione: `Tubo radiante · ${nomeCircuito(c)}`,
        chiave: `${chiave}.radiante_circuito_${c.numero}_ml`, unita: "m" as const, quantita: scalaIncerta ? null : arrotonda(c.totaleM),
        criterio: scalaIncerta ? SCALA_DA_RISCONTRARE :
          `Passo ${numero(zona.passoCm)} cm. Mandata ${numero(c.mandataM)} m, serpentina ${numero(c.tuboAttivoM)} m, ritorno ${numero(c.ritornoM)} m.` })),
    ];
    if (!delLocale.length && !zonaUguale) locali.push({ ...base, id: `${locale.id}-radiante-tubo`, descrizione: `Tubo per pavimento radiante · ${locale.nome}`,
      chiave: `${chiave}.radiante_tubo_ml`, unita: "m", quantita: scalaIncerta ? null : arrotonda(tuboM) });
    return locali;
  });
  if (proposta.collettoreRadiante && (modo === "rifacimento" || !piano.fatto.collettoreRadiante)) righe.push({
    id: `impianto-${piano.id}-radiante-collettore`, livelloId: piano.id, piano: piano.nome, fase: "Impianti di riscaldamento", gruppo: "Impianti del piano",
    descrizione: "Collettore per pavimento radiante", unita: "cad", quantita: 1, stimata: false,
    criterio: `${circuiti.length} circuiti stimati. Verifica numero di uscite e componenti di regolazione.`,
  });
  return righe;
}

function verificheBilocaliNelComputo(piano: Livello, proposta: Proposta): RigaStudio[] {
  if (!proposta.distribuzioneBilocali) return [];
  const righe: RigaStudio[] = [];
  const cucineSeparate = new Set(proposta.locali.filter(l => l.destinazione === "cucina").map(nomeGruppo));
  const riga = (l: Locale, tipo: string, fase: string, descrizione: string, criterio: string, unita: RigaStudio["unita"] = "a corpo"): RigaStudio => ({
    id: l.id + "-" + tipo, livelloId: piano.id, piano: piano.nome, fase, descrizione,
    gruppo: etichettaGruppo(nomeGruppo(l)), unita, quantita: null, criterio, stimata: true, riferimento:{tipo:"locale",id:l.id},
  });
  for (const l of proposta.locali) {
    if (l.destinazione === "bagno" && !proposta.spostamentiBagno?.some(s => s.destinazioneId === l.id)) {
      righe.push(
        riga(l, "reti-bagno", "Impianti idrico-sanitari", "Allacci acqua e scarichi del bagno", "Rileva colonna, pendenze, tracciato e attacchi"),
        riga(l, "aerazione-bagno", "Ventilazione", "Aerazione del bagno", "Verifica ventilazione disponibile e percorso di espulsione"),
      );
    }
    const gruppo = nomeGruppo(l);
    const zonaCottura = l.destinazione === "cucina" || (l.destinazione === "soggiorno" && !cucineSeparate.has(gruppo));
    if (gruppo !== COMUNI && zonaCottura && !proposta.spostamentiCucina?.some(s => s.destinazioneId === l.id)) {
      const zona = l.destinazione === "cucina" ? "della cucina" : "dell’angolo cottura";
      righe.push(riga(l, "reti-cottura", "Impianti idrico-sanitari", `Allacci e aspirazione ${zona}`, "Definisci apparecchi, scarico e percorso di estrazione"));
    }
    if (l.destinazione === "soggiorno" && gruppo !== COMUNI) {
      righe.push(riga(l, "elettrico-unita", "Impianti elettrici", "Quadro, punti e linee elettriche dell’unità", "Definisci dotazioni, punti e percorsi"));
    }
  }
  const parteRecuperata = proposta.locali.find(l => eAmbienteInterno(l) && !l.finiture?.pavimento);
  if (parteRecuperata && proposta.muri.some(m => m.stato === "da_demolire")) {
    righe.push({ ...riga(parteRecuperata, "ripristino-pavimento", "Finiture", "Ripristini localizzati dei pavimenti in recupero",
      "Rileva le fasce sotto i tramezzi e le tracce impiantistiche", "m²"), gruppo: COMUNI });
  }
  return righe;
}

function computoSpostamentiBagno(piano: Livello, proposta: Proposta, mappa: MappaQuantita) {
  const righe: RigaStudio[] = [];
  const pavimenti = new Set<string>(), rivestimenti = new Set<string>();
  const spostamenti = [], daRivedere: string[] = [];
  const misureBagni = new Map<string, { prima: number; dopo: number }>();
  const spostamentiPrevisti = proposta.spostamentiBagno ?? [];
  const scalaMancante = scalaModelloDaVerificare(piano);
  const reti = spostamentiPrevisti.length && !scalaMancante
    ? { prima: percorsiImpianti(piano.fatto).percorsi, dopo: percorsiImpianti(proposta).percorsi } : null;
  for (const s of spostamentiPrevisti) {
    const origine = piano.fatto.locali.find(l => l.id === s.origineId);
    const ex = proposta.locali.find(l => l.id === s.origineId);
    const nuovo = proposta.locali.find(l => l.id === s.destinazioneId);
    if (!origine || !ex || !nuovo || ex.destinazione === "bagno" || nuovo.destinazione !== "bagno") {
      daRivedere.push(piano.nome);
      continue;
    }
    const presenti = sanitariNelLocale(piano.fatto.elementi, origine);
    const posati = sanitariNelLocale(proposta.elementi, nuovo);
    const tipiPosati = new Set(posati.map(e => e.tipo));
    for (const tipo of s.sanitari) {
      const posato = posati.find(e => e.tipo === tipo);
      if (!posato) continue;
      const chiave = `elementi:${posato.stato ?? "esistente"}:${tipo}.numero`;
      const totale = misureBagni.get(chiave);
      misureBagni.set(chiave, { prima: 0, dopo: (totale?.dopo ?? 0) + 1 });
    }
    const prima = piano.fatto.locali.find(l => l.id === nuovo.id);
    spostamenti.push({
      id: s.id, livelloId:piano.id, piano:piano.nome, origine, ex, prima, nuovo,
      daPosizionare: s.sanitari.filter(t => !tipiPosati.has(t)).map(t => NOMI_SANITARI[t]),
    });
    pavimenti.add(ex.id);
    pavimenti.add(nuovo.id);
    rivestimenti.add(nuovo.id);
    const riga = (locale: Locale, codice: string, fase: string, descrizione: string, unita: RigaStudio["unita"], criterio: string, quantita: number | null = null, stimata = false, chiave?: string): RigaStudio => ({
      id: `bagno-${s.id}-${codice}`, livelloId: piano.id, piano: piano.nome, gruppo: etichettaGruppo(nomeGruppo(locale)), fase, descrizione, unita, criterio, quantita, stimata, chiave,
      riferimento:{tipo:"locale",id:locale.id,fatto:chiave?.startsWith("fatto:")},
    });
    const mq = (locale: Locale, codice: string, fase: string, descrizione: string, criterio: string, campo: "pavimento_mq" | "rivestimento_mq" = "pavimento_mq", stato = `progetto:${proposta.id}`) => {
      const chiave = `${stato}:locale:${locale.id}.${campo}`;
      const q = mappa[chiave];
      return {...riga(locale, codice, fase, descrizione, "m²", scalaMancante ? SCALA_DA_RISCONTRARE : criterio,
        q && !scalaMancante ? arrotonda(q.valore) : null, q?.origine === "stimata", q ? chiave : undefined), quantificazioneSospesa:scalaMancante};
    };
    const reteBagno = (linea: "acqua" | "scarico", codice: string, descrizione: string, criterio: string) => {
      const percorsiNuovi = reti?.dopo.filter(p => p.linea === linea && posati.some(e => e.id === p.aId)) ?? [];
      const tipiCollegati = new Set(posati.filter(e => percorsiNuovi.some(p => p.aId === e.id)).map(e => e.tipo));
      if (!reti || !s.sanitari.every(tipo => tipiCollegati.has(tipo))) {
        return riga(nuovo, codice, "Impianti", descrizione, "m", scalaMancante ? SCALA_DA_RISCONTRARE : criterio);
      }
      const tubi = linea === "acqua" ? 2 : 1;
      const dopo = metriConSfrido(percorsiNuovi.reduce((totale, p) => totale + p.lunghezzaCm, 0)) * tubi;
      const prima = metriConSfrido(reti.prima.filter(p => p.linea === linea && presenti.some(e => e.id === p.aId))
        .reduce((totale, p) => totale + p.lunghezzaCm, 0)) * tubi;
      const chiave = `impianti:${linea}.tubo_ml`;
      const totale = misureBagni.get(chiave) ?? { prima: 0, dopo: 0 };
      misureBagni.set(chiave, { prima: totale.prima + prima, dopo: totale.dopo + dopo });
      return riga(nuovo, codice, "Impianti", descrizione, "m", `Stima dei tracciati dei sanitari in pianta · ${criterio}`, dopo, true);
    };
    righe.push(
      riga(ex, "rimozione", "Demolizioni", "Rimozione sanitari esistenti", "cad",
        presenti.length ? "Apparecchi disegnati nel bagno attuale · verifica sul posto" : "Conta gli apparecchi presenti nel bagno attuale",
        presenti.length || null, presenti.some(e => e.origine === "stimata")),
      mq(nuovo, "demolizione-pavimento", "Demolizioni", "Rimozione pavimento nel nuovo bagno",
        "Intero contorno del nuovo bagno · verifica pavimento e sottofondo", "pavimento_mq", prima ? "fatto" : undefined),
      riga(ex, "smaltimento", "Demolizioni", "Trasporto e smaltimento dei materiali rimossi", "a corpo", "Da stimare in base ai materiali effettivamente rimossi"),
      riga(ex, "dismissione", "Impianti", "Dismissione allacci del vecchio bagno", "a corpo", "Verifica punti di intercettazione e collegamenti esistenti"),
      reteBagno("acqua", "adduzioni", "Nuove adduzioni acqua", "Verifica le linee dal collettore ai nuovi apparecchi"),
      reteBagno("scarico", "scarichi", "Nuovi scarichi", "Verifica percorso, pendenza e punto di innesto alla colonna"),
      riga(nuovo, "ventilazione", "Impianti", "Ventilazione del nuovo bagno", "a corpo", "Verifica aerazione e necessità di estrazione meccanica"),
      riga(nuovo, "elettrico", "Impianti", "Adeguamento elettrico del nuovo bagno", "a corpo", "Da definire dopo il rilievo dei punti luce e delle alimentazioni"),
      mq(nuovo, "impermeabilizzazione", "Finiture", "Impermeabilizzazione a pavimento", "Superficie netta del nuovo bagno · risvolti da dettagliare"),
      mq(nuovo, "pavimento", "Finiture", "Posa pavimento nel nuovo bagno", "Superficie netta del nuovo bagno"),
      mq(nuovo, "rivestimento", "Finiture", "Rivestimento pareti del nuovo bagno", nuovo.finiture?.rivestimento
        ? `Perimetro × ${italiano(nuovo.finiture.rivestimento.altezza / 100)} m · detrazione dei vuoti oltre ${OPZIONI_QUANTITA_PREDEFINITE.sogliaDeduzioneMq} m²`
        : "Definisci altezza e pareti da rivestire", "rivestimento_mq"),
      mq(ex, "ripristino", "Finiture", "Ripristino pavimento dell’ex bagno", "Superficie netta del locale da ripristinare"),
      ...s.sanitari.map(tipo => riga(nuovo, tipo, "Sanitari", `Fornitura e posa · ${NOMI_SANITARI[tipo]}`, "cad",
        tipiPosati.has(tipo) ? "Apparecchio previsto nella variante" : "Apparecchio previsto · posizione da definire", 1)),
    );
  }
  return { righe, pavimenti, rivestimenti, spostamenti, daRivedere, misureBagni };
}

function computoSpostamentiCucina(piano: Livello, proposta: Proposta, mappa: MappaQuantita) {
  const righe: RigaStudio[] = [];
  const pavimenti = new Set<string>(), spostamenti = [], daRivedere: string[] = [];
  const scalaMancante = scalaModelloDaVerificare(piano);
  for (const s of proposta.spostamentiCucina ?? []) {
    const origine = piano.fatto.locali.find(l => l.id === s.origineId);
    const ex = proposta.locali.find(l => l.id === s.origineId);
    const nuovo = proposta.locali.find(l => l.id === s.destinazioneId);
    if (!origine || !ex || !nuovo || ex.destinazione === "cucina" || nuovo.destinazione !== "cucina") {
      daRivedere.push(piano.nome);
      continue;
    }
    const prima = piano.fatto.locali.find(l => l.id === nuovo.id);
    const lineari = proposta.elementi.filter(e => e.tipo === "cucina" && e.stato !== "da_demolire" && puntoNelPoligono(e.posizione,nuovo.contorno));
    const lunghezza = arrotonda(lineari.reduce((l,e) => l+e.larghezza/100,0));
    spostamenti.push({ id:s.id, livelloId:piano.id, piano:piano.nome, origine, ex, prima, nuovo, lunghezza });
    pavimenti.add(nuovo.id);
    const riga = (locale: Locale, codice: string, fase: string, descrizione: string, unita: RigaStudio["unita"], criterio: string): RigaStudio => ({
      id:`cucina-${s.id}-${codice}`, livelloId:piano.id, piano:piano.nome, gruppo:etichettaGruppo(nomeGruppo(locale)), fase, descrizione, unita, criterio,
      quantita:null, stimata:false, riferimento:{tipo:"locale",id:locale.id},
    });
    const pavimento = (codice: string, fase: string, descrizione: string, ambito: string): RigaStudio => {
      const chiave = `${ambito}:locale:${nuovo.id}.pavimento_mq`, q = mappa[chiave];
      const r = riga(nuovo,codice,fase,descrizione,"m²",scalaMancante ? SCALA_DA_RISCONTRARE : "Superficie netta della nuova cucina");
      return { ...r, chiave:q ? chiave : undefined, quantita:q && !scalaMancante ? arrotonda(q.valore) : null, stimata:q?.origine === "stimata",
        riferimento:{tipo:"locale",id:nuovo.id,fatto:ambito==="fatto"}, quantificazioneSospesa:scalaMancante };
    };
    righe.push(
      riga(ex,"smontaggio","Demolizioni","Smontaggio della cucina esistente","a corpo","Definisci elementi da recuperare e materiali da smaltire"),
      pavimento("rimozione-pavimento","Demolizioni","Rimozione pavimento · nuova cucina",prima ? "fatto" : `progetto:${proposta.id}`),
      riga(ex,"dismissione","Impianti","Dismissione attacchi della vecchia cucina","a corpo","Verifica intercettazioni, alimentazioni e punti di chiusura"),
      riga(nuovo,"adduzione","Impianti","Adduzione acqua · nuova cucina","m","Misura il percorso fino al lavello"),
      riga(nuovo,"scarico","Impianti","Scarico lavello · nuova cucina","m","Rileva la lunghezza, il punto di innesto e la pendenza"),
      riga(nuovo,"elettrico","Impianti","Prese e alimentazioni · nuova cucina","a corpo","Verifica carichi e posizioni degli elettrodomestici"),
      riga(nuovo,"cappa","Impianti","Ventilazione · nuova cucina","a corpo","Scegli il tipo di cappa e verifica l’eventuale percorso di espulsione"),
      pavimento("posa-pavimento","Finiture","Posa pavimento · nuova cucina",`progetto:${proposta.id}`),
      riga(ex,"ripristino","Finiture","Ripristino finiture ex cucina","a corpo","Verifica le superfici dopo lo smontaggio e la chiusura delle tracce"),
      { ...riga(nuovo,"arredo","Cucina","Fornitura e montaggio cucina lineare","m",
        scalaMancante ? SCALA_DA_RISCONTRARE : lunghezza ? "Larghezza dei moduli disegnati · verifica dotazione e ingombri" : "Completa il disegno o misura la composizione"),
        quantita:!scalaMancante && lunghezza > 0 ? lunghezza : null, stimata:lineari.some(e => e.origine === "stimata"), quantificazioneSospesa:scalaMancante },
    );
  }
  return { righe, pavimenti, spostamenti, daRivedere };
}

export function studioVariante(doc: Planimetria, variante: string | null, modoImpianti: AmbitoComputoImpianti = "integrazione", applicaMisure = true) {
  const ambito = variante ? `progetto:${variante}` : "fatto";
  const mappa = calcolaQuantita(doc);
  const righe: RigaStudio[] = [], sovrapposti: string[] = [];
  const bagni: ReturnType<typeof computoSpostamentiBagno>["spostamenti"] = [], bagniDaRivedere = new Set<string>();
  const cucine: ReturnType<typeof computoSpostamentiCucina>["spostamenti"] = [], cucineDaRivedere = new Set<string>();
  const paretiDaRiscontrare: { livelloId: string; muroId: string }[] = [];
  let comuni = 0, esterniComuni = 0, senzaUnita = 0, muriMq = 0, scalaIncerta = false;
  // In una nuova costruzione il disegno è il progetto: le sue misure sono di progetto, non un rilievo da verificare.
  const progetto = eNuovaCostruzione(doc);
  for (const piano of doc.livelli) {
    const p = piano.proposte.find(x => x.id === variante);
    const l = p?.locali ?? piano.fatto.locali;
    const scalaNonCalibrata = scalaModelloDaVerificare(piano);
    if (scalaNonCalibrata) scalaIncerta = true;
    for (let i=0; i<l.length; i++) {
      const mq = area(l[i]);
      const interno = eAmbienteInterno(l[i]);
      if (interno && !l[i].unita?.trim()) senzaUnita += mq;
      else if (l[i].unita?.trim() && nomeGruppo(l[i]) === COMUNI) {
        if (interno) comuni += mq;
        else esterniComuni += mq;
      }
      if (!progetto && origineMisura(l[i], "contorno") === "stimata") scalaIncerta = true;
      for (const altro of l.slice(i+1)) {
        if (interniSovrapposti(l[i].contorno, altro.contorno)) sovrapposti.push(`${piano.nome} · ${l[i].nome} / ${altro.nome}`);
      }
    }
    if (!p) continue;
    const struttureSospese = new Set(muriPortantiModificati(piano,p.id).filter(m=>!doc.urbanistica?.riscontriTecnici?.some(r=>
      r.varianteId===p.id && r.livelloId===piano.id && r.criterio==="struttura" && r.muroId===m.id && r.esito==="riscontrato"
      && r.firma===firmaRiscontroTecnico(doc,r))).map(m=>m.id));
    for (const muroId of struttureSospese) paretiDaRiscontrare.push({livelloId:piano.id,muroId});
    const spostamenti = computoSpostamentiBagno(piano, p, mappa);
    const spostamentiCucina = computoSpostamentiCucina(piano, p, mappa);
    righe.push(...spostamenti.righe, ...spostamentiCucina.righe);
    bagni.push(...spostamenti.spostamenti);
    cucine.push(...spostamentiCucina.spostamenti);
    spostamenti.daRivedere.forEach(nome => bagniDaRivedere.add(nome));
    spostamentiCucina.daRivedere.forEach(nome => cucineDaRivedere.add(nome));
    const paretiFrazionamento = new Set(p.frazionamenti?.flatMap(f => f.pareti));
    // In coda al piano, dopo pareti, aperture e finiture: l'ordine delle voci principali non cambia.
    const indotte: RigaStudio[] = [];
    const ambienti = statoConMateriali(p, materialiDelProgetto(doc, ambito)).locali;
    const superficiEsplicite = p.superficiFiniture ?? [];
    const misureEsplicite = misuraSuperficiFiniture(superficiEsplicite, p);
    const facceSostituite = (muroId: string, funzione?: 'intonaco') => superficiEsplicite.reduce((q,s,i) =>
      q + (s.tipo === 'parete' && s.muroId === muroId && (!funzione || s.strati.some(l => l.funzione === funzione)) ? misureEsplicite[i].superficieNettaMq : 0), 0);
    const primaPerId = new Map(statoConMateriali(piano.fatto, materialiDelProgetto(doc, "fatto")).locali.map(l => [l.id, l]));
    const origineLocale = (loc: Locale) => primaPerId.get(p.frazionamenti?.find(f => f.parti.includes(loc.id))?.localeId ?? loc.id);
    // Il ripristino del pavimento nell’ex bagno non implica la sostituzione dello zoccolino.
    const pavimentiRifatti = new Set([...spostamenti.spostamenti.map(s => s.nuovo.id), ...spostamentiCucina.pavimenti]);
    const posaPerLocale = new Set(ambienti.filter(loc => {
      const prima = origineLocale(loc);
      const pavimentoNuovo = loc.finiture?.pavimento && loc.finiture.pavimento !== prima?.finiture?.pavimento;
      const profilo = loc.finiture?.battiscopa;
      const precedente = prima?.finiture?.battiscopa;
      const profiloNuovo = profilo && (!precedente || profilo.materiale !== precedente.materiale ||
        profilo.altezza !== precedente.altezza || profilo.spessore !== precedente.spessore || profilo.posa !== precedente.posa);
      return battiscopaEffettivo(loc) && (pavimentoNuovo || profiloNuovo || pavimentiRifatti.has(loc.id));
    }).map(loc => loc.id));
    const facce = facceBattiscopa({ ...p, locali: ambienti }, posaPerLocale);
    for (const m of p.muri) {
      if (m.stato === "esistente") continue;
      const nuovo = m.stato === "nuovo";
      const prima = nuovo ? undefined : piano.fatto.muri.find(x=>x.id===m.id);
      const misurato = prima ?? m;
      const chiave = `${ambito}:muro:${m.id}.superficie_mq`;
      const q = mappa[chiave];
      const lunghezza = lunghezzaMuro(misurato) / 100, altezza = misurato.altezza / 100;
      const altezzaDaVerificare = !progetto && origineMisura(misurato, "altezza") === "stimata";
      const haVani = (prima ? piano.fatto : p).aperture.some(a => a.muroId === m.id && a.stato!=="da_demolire");
      const deduzione = q ? arrotonda(lunghezza*altezza-q.valore) : 0;
      const vuoti = deduzione > 0 ? ` − ${italiano(deduzione)} m² di vuoti detraibili`
        : haVani ? ` · vuoti fino a ${OPZIONI_QUANTITA_PREDEFINITE.sogliaDeduzioneMq} m² inclusi` : "";
      const funzioneIncerta = !nuovo && funzionePareteDaVerificare(misurato);
      const strutturaSospesa = funzioneIncerta || struttureSospese.has(m.id);
      if (nuovo && (p.distribuzioneBilocali || paretiFrazionamento.has(m.id))) muriMq += lunghezza * m.spessore / 100;
      righe.push({
        id: m.id, livelloId: piano.id, piano: piano.nome, fase: nuovo ? "Murature" : "Demolizioni",
        descrizione: nuovo ? (m.tipo === "tramezzo" ? "Nuovo tramezzo" : "Nuova muratura")
          : m.tipo === "tramezzo" && !funzioneIncerta ? "Demolizione tramezzo" : "Demolizione parete",
        gruppo: etichettaGruppo(gruppoParete(m,l)), unita: "m²", chiave,
        quantita: q && !altezzaDaVerificare && !scalaNonCalibrata && !strutturaSospesa ? arrotonda(q.valore) : null,
        criterio: funzioneIncerta ? FUNZIONE_DA_RISCONTRARE : strutturaSospesa ? STRUTTURA_DA_RISCONTRARE : scalaNonCalibrata ? SCALA_DA_RISCONTRARE : altezzaDaVerificare ? `Lunghezza ${italiano(lunghezza)} m · altezza da verificare` :
          `${italiano(lunghezza)} m × ${italiano(altezza)} m${vuoti}`,
        stimata: q?.origine === "stimata", riferimento:{tipo:"muro",id:m.id,fatto:!!prima}, quantificazioneSospesa:strutturaSospesa || scalaNonCalibrata,
      });
      // Le lavorazioni che una parete si porta dietro: chi demolisce porta via le macerie e
      // richiude la traccia nel pavimento; chi costruisce intonaca, tinteggia e mette il battiscopa
      // sulle due facce. Si calcolano solo quando la parete stessa ha una quantità certa.
      const principale = righe[righe.length - 1];
      if (principale.quantita !== null) {
        const indotta = (codice: string, fase: string, descrizione: string, unita: RigaStudio["unita"], quantita: number, criterio: string): RigaStudio => ({
          id: `${m.id}-${codice}`, livelloId: piano.id, piano: piano.nome, fase, descrizione, gruppo: principale.gruppo, unita,
          quantita: arrotonda(quantita), criterio, stimata: principale.stimata, riferimento: principale.riferimento,
        });
        const spessore = misurato.spessore / 100;
        if (nuovo) {
          indotte.push(
            indotta("intonaco", "Intonaci", "Intonaco sulle due facce della nuova parete", "m²", Math.max(0, principale.quantita * 2 - facceSostituite(m.id, "intonaco")), `2 facce × ${italiano(principale.quantita)} m², detratte le porzioni con intonaco esplicito`),
            indotta("tinteggiatura", "Tinteggiature", "Tinteggiatura delle due facce della nuova parete", "m²", Math.max(0, principale.quantita * 2 - facceSostituite(m.id)), `2 facce × ${italiano(principale.quantita)} m², detratte le finiture esplicite`),
          );
        } else {
          indotte.push(
            indotta("macerie", "Demolizioni", "Carico, trasporto e smaltimento delle macerie", "a corpo", 1,
              `${italiano(arrotonda(lunghezza * altezza * spessore))} m³ di macerie · ${italiano(lunghezza)} m × ${italiano(altezza)} m × ${italiano(misurato.spessore)} cm`),
            indotta("ripristino", "Finiture", "Ripristino del pavimento nella traccia della parete demolita", "m²", lunghezza * spessore,
              `${italiano(lunghezza)} m × ${italiano(misurato.spessore)} cm di traccia`),
          );
        }
      }
      if (nuovo && (principale.quantita !== null || posaPerLocale.size > 0 && scalaNonCalibrata)) {
        const posa = posaResiduaParete(m, p.aperture, facce, posaPerLocale.size > 0);
        if (posa.metri > .004) indotte.push({
          id: `${m.id}-battiscopa`, livelloId: piano.id, piano: piano.nome, fase: "Finiture", descrizione: "Battiscopa ai piedi della nuova parete",
          gruppo: principale.gruppo, unita: "m", quantita: scalaNonCalibrata ? null : arrotonda(posa.metri),
          ...(scalaNonCalibrata ? { quantitaIndicativa: arrotonda(posa.metri) } : {}),
          criterio: scalaNonCalibrata ? SCALA_DA_RISCONTRARE : posa.dueLati
            ? `2 lati × (${italiano(lunghezza)} m${posa.vaniM ? ` − ${italiano(posa.vaniM)} m di porte` : ""})`
            : "Tratti di parete da finire, dedotti i vani a pavimento e le facce escluse o già comprese nella posa per stanza.",
          stimata: origineMisura(m, "lunghezza") === "stimata", quantificazioneSospesa: scalaNonCalibrata, riferimento: principale.riferimento,
        });
      }
    }
    for (const a of p.aperture) {
      const prima = piano.fatto.aperture.find(x => x.id === a.id);
      const varia = prima && (prima.larghezza !== a.larghezza || prima.altezza !== a.altezza || prima.tipo !== a.tipo
        || prima.offset!==a.offset || prima.muroId!==a.muroId || prima.davanzale!==a.davanzale);
      if (a.stato === "esistente" && !varia) continue;
      const m = p.muri.find(m => m.id === a.muroId);
      const chiusura = a.stato==="da_demolire" && m?.stato!=="da_demolire";
      const misurata = a.stato==="da_demolire" ? prima ?? a : a;
      const chiave = chiusura ? `${prima ? "fatto" : ambito}:apertura:${a.id}.superficie_mq` : undefined;
      const q = chiave ? mappa[chiave] : undefined;
      const funzioneIncerta = a.stato !== "da_demolire" && m && m.stato !== "nuovo" && funzionePareteDaVerificare(m);
      const sospesa = funzioneIncerta || struttureSospese.has(a.muroId) || !!(prima && struttureSospese.has(prima.muroId));
      const nome = { porta:"porta", finestra:"finestra", portafinestra:"portafinestra", varco:"varco" }[a.tipo];
      righe.push({
        id: a.id, livelloId: piano.id, piano: piano.nome, fase: chiusura ? "Murature" : "Aperture", gruppo: etichettaGruppo(m ? gruppoParete(m,l) : COMUNI),
        descrizione: `${a.stato === "da_demolire" ? (chiusura ? "Chiusura" : "Rimozione")
          : a.stato === "nuovo" ? "Realizzazione" : "Modifica"} ${nome}`,
        unita: chiusura ? "m²" : "cad", chiave,
        quantita: sospesa || (chiusura && scalaNonCalibrata) ? null : chiusura ? q?.valore ?? null : 1,
        criterio: funzioneIncerta ? FUNZIONE_DA_RISCONTRARE : sospesa ? STRUTTURA_DA_RISCONTRARE : chiusura && scalaNonCalibrata ? SCALA_DA_RISCONTRARE
          : chiusura ? `${italiano(misurata.larghezza/100)} m × ${italiano(misurata.altezza/100)} m · superficie del vano da chiudere`
            : `${italiano(misurata.larghezza)} × ${italiano(misurata.altezza)} cm`,
        stimata: origineMisura(misurata,"larghezza") === "stimata" || origineMisura(misurata,"altezza") === "stimata",
        riferimento:{tipo:"apertura",id:a.id,fatto:a.stato==="da_demolire" && !!prima}, quantificazioneSospesa:sospesa || (chiusura && scalaNonCalibrata),
      });
    }
    const copertureEsplicite = new Map(copertureFinitureLocali(p.superficiFiniture ?? [], p).map(c => [c.localeId, c]));
    for (const loc of ambienti) {
      const prima = origineLocale(loc);
      for (const campo of ["pavimento", "rivestimento"] as const) {
        if (campo === "pavimento" ? spostamenti.pavimenti.has(loc.id) || spostamentiCucina.pavimenti.has(loc.id)
          : spostamenti.rivestimenti.has(loc.id)) continue;
        const finitura = loc.finiture?.[campo];
        if (!finitura || JSON.stringify(finitura) === JSON.stringify(prima?.finiture?.[campo])) continue;
        const chiave = `${ambito}:locale:${loc.id}.${campo}_mq`, q = mappa[chiave];
        const copertura = copertureEsplicite.get(loc.id);
        const detrazione = (campo === "pavimento" ? copertura?.pavimentoMq : copertura?.rivestimentoMq) ?? 0;
        const residua = q ? Math.max(0, q.valore - detrazione) : undefined;
        if (residua !== undefined && residua < .005) continue;
        righe.push({
          ...(campo === "pavimento" && typeof finitura === "string" ? { pavimento: { tipo: "posa" as const, materiale: finitura } } : {}),
          id: `${loc.id}-${campo}`, livelloId: piano.id, piano: piano.nome, fase: "Finiture", gruppo: etichettaGruppo(nomeGruppo(loc)),
          descrizione: campo === "pavimento" ? `Posa pavimento · ${loc.nome}` : `Rivestimento · ${loc.nome}`,
          unita:"m²", quantita: residua !== undefined && !scalaNonCalibrata ? arrotonda(residua) : null, ...(detrazione ? {} : {chiave}),
          ...(scalaNonCalibrata && residua !== undefined ? {quantitaIndicativa: arrotonda(residua)} : {}),
          criterio: scalaNonCalibrata ? SCALA_DA_RISCONTRARE : campo === "pavimento" ? "Superficie netta del contorno interno, detratte le zone di finitura esplicite" : "Perimetro × altezza, al netto dei vuoti e delle superfici esplicite",
          stimata: q?.origine === "stimata", riferimento:{tipo:"locale",id:loc.id}, quantificazioneSospesa:scalaNonCalibrata,
        });
      }
      const profilo = battiscopaEffettivo(loc);
      if (profilo && posaPerLocale.has(loc.id)) {
        const posa = misuraPosaBattiscopa(loc, p);
        if (posa.metri > .004) {
          righe.push({
            id: `locale-${loc.id}-battiscopa`, livelloId: piano.id, piano: piano.nome, fase: "Finiture", gruppo: etichettaGruppo(nomeGruppo(loc)),
            descrizione: `Battiscopa${profilo.posa === "filomuro" ? " a filo muro" : ""} · ${loc.nome} · ${MATERIALI_BATTISCOPA[profilo.materiale].nome}, ${italiano(profilo.altezza)} × ${italiano(profilo.spessore)} cm`,
            unita: "m", quantita: scalaNonCalibrata ? null : arrotonda(posa.metri),
            ...(scalaNonCalibrata ? { quantitaIndicativa: arrotonda(posa.metri) } : {}),
            criterio: scalaNonCalibrata ? SCALA_DA_RISCONTRARE : posa.daContorno
              ? "Stima dal contorno del locale senza pareti abbinate. Verifica passaggi e supporti."
              : "Somma dei tratti rappresentati sulle facce interne, al netto dei vani a pavimento.",
            stimata: posa.daContorno || mappa[`${ambito}:locale:${loc.id}.battiscopa_ml`]?.origine === "stimata",
            riferimento: { tipo: "locale", id: loc.id }, quantificazioneSospesa: scalaNonCalibrata,
          });
        }
      }
    }
    for (const r of righeComputoSuperficiFiniture(p.superficiFiniture ?? [], p)) {
      const sospesa = scalaNonCalibrata || r.quantita === undefined;
      righe.push({ id: `superficie-${piano.id}-${r.id}`, livelloId: piano.id, piano: piano.nome,
        fase: r.capitolo, gruppo: COMUNI, descrizione: r.descrizione,
        unita: ({ mq: "m²", mc: "m³", ml: "m", kg: "kg", l: "l" } as const)[r.unita],
        quantita: sospesa ? null : r.quantita ?? null,
        ...(sospesa && r.quantita !== undefined ? { quantitaIndicativa: r.quantita } : {}),
        criterio: [scalaNonCalibrata ? SCALA_DA_RISCONTRARE : "Misura netta delle superfici esplicite, aperture e sovrapposizioni detratte", ...r.datiMancanti].join(" · "),
        stimata: r.origine === "stimata", quantificazioneSospesa: sospesa });
    }
    for (const r of computaInterventiEdilizi(p.interventiEdilizi ?? [], p)) {
      const sospesa = (scalaNonCalibrata && r.unita !== "cad" && r.unita !== "corpo") || r.controlli.length > 0 || r.quantita === null;
      const unita = ({ mq: "m²", mc: "m³", m: "m", cad: "cad", corpo: "a corpo", kg: "kg" } as const)[r.unita];
      righe.push({ id: `opera-${piano.id}-${r.id}`, livelloId: piano.id, piano: piano.nome, fase: r.fase,
        gruppo: COMUNI, descrizione: r.descrizione, unita,
        ...(r.prezzo !== undefined && r.prezzoFonte ? {prezzo:{importo:r.prezzo,unita,fonte:r.prezzoFonte.fonte,tariffa:r.prezzoFonte.codice??"",data:r.prezzoFonte.data}} : {}),
        quantita: sospesa ? null : r.quantita,
        ...(sospesa && r.quantita !== null ? {quantitaIndicativa: r.quantita} : {}),
        criterio: [r.criterio, r.formula, ...r.fonti, ...r.controlli, ...(scalaNonCalibrata ? [SCALA_DA_RISCONTRARE] : [])].join(" · "),
        stimata: r.stimata, quantificazioneSospesa: sospesa });
    }
    righe.push(...indotte, ...rimozioniNelComputo(piano, p), ...accessoriNelComputo(piano, p), ...(progetto ? [] : areeEsterneNelComputo(piano, p, scalaNonCalibrata)), ...impiantiNelComputo(doc, piano, p, scalaNonCalibrata, mappa, modoImpianti, spostamenti.misureBagni), ...radianteNelComputo(piano, p, scalaNonCalibrata, modoImpianti),
      ...verificheBilocaliNelComputo(piano, p));
    if (p.pacchettiLocali) {
      const nomi = nomiAmbienti(ambienti);
      for (const loc of ambienti.filter(eAmbienteInterno)) {
        righe.push(...lavoriDelLocale(piano,p,loc,nomi.get(loc.id)??loc.nome,etichettaGruppo(nomeGruppo(loc)),
          mappa,scalaNonCalibrata,copertureEsplicite.get(loc.id)?.pavimentoMq ?? 0,righe));
      }
    }
  }
  if (eNuovaCostruzione(doc)) aggiungiNuovaCostruzione(doc, variante, righe);
  const prezzi = new Map(doc.livelli.map(p => [p.id, p.proposte.find(pr => pr.id === variante)?.prezziLavorazioni]));
  const riscontri = new Map(doc.livelli.flatMap(livello => {
    const p = livello.proposte.find(p => p.id === variante);
    return applicaMisure && p?.misureLavorazioni ? [[livello.id, { firma: firmaGeometriaComputo(livello, p), misure: p.misureLavorazioni }] as const] : [];
  }));
  const forniture = new Map(doc.livelli.map(p => [p.id, p.proposte.find(pr => pr.id === variante)?.forniturePavimenti]));
  const valorizza = (r: RigaStudio) => {
    // Un riscontro di scala pendente consente la lettura grafica, mai la valorizzazione.
    const lettura = r.quantita === null && r.criterio === SCALA_DA_RISCONTRARE && r.chiave ? mappa[r.chiave]?.valore : undefined;
    if (lettura !== undefined) r = { ...r, quantitaIndicativa: arrotonda(lettura) };
    const riscontro = riscontri.get(r.livelloId);
    if (riscontro) r = applicaRiscontroStudio(r, riscontro.misure[chiaveMisuraStudio(r, modoImpianti)], riscontro.firma);
    const importi = prezzi.get(r.livelloId);
    const prezzo = importi && Object.hasOwn(importi, r.id) ? importi[r.id] : undefined;
    return prezzo?.unita === r.unita && !r.pavimento?.cambiato ? { ...r, prezzo } : r;
  };
  const locali = new Map(doc.livelli.map(piano => {
    const proposta = piano.proposte.find(p => p.id === variante);
    return [piano.id, { proposta, nomi: nomiAmbienti(proposta?.locali ?? []), perId: new Map(proposta?.locali.map(l => [l.id,l])) }];
  }));
  const righeConPrezzi = righe.flatMap((r): RigaStudio[] => {
    const id = r.riferimento?.id;
    const piano = locali.get(r.livelloId);
    const locale = id ? piano?.perId.get(id) : undefined;
    if (locale?.finiture?.pavimento && piano?.proposta && r.unita === "m²" &&
        posaSpostamento(piano.proposta, locale.id, r.id)) {
      r = { ...r, pavimento: { tipo: "posa", materiale: locale.finiture.pavimento } };
    }
    const nome = locale && piano?.nomi.get(locale.id);
    if (r.pavimento && locale && nome && nome !== locale.nome) {
      r = { ...r, descrizione: r.descrizione === "Posa pavimento · " + locale.nome
        ? "Posa pavimento · " + nome : r.descrizione + " · " + nome };
    }
    const scelta = id && forniture.get(r.livelloId)?.[id];
    if (!scelta && id && r.pavimento?.tipo === "posa" && piano?.proposta?.pacchettiLocali?.[id]?.voci.includes("fornitura")) {
      return [valorizza({ ...r, pavimento: { ...r.pavimento, soloPosa: true } })];
    }
    if (!scelta || !r.pavimento || !id) return [valorizza(r)];
    const { materiale } = r.pavimento;
    const cambiato = scelta.materiale !== materiale;
    const posa = valorizza({ ...r, pavimento: { materiale, tipo: "posa", sfrido: scelta.sfrido, cambiato } });
    const quantita = posa.quantita === null || posa.riscontroScaduto ? null : mqConSfrido(posa.quantita, scelta.sfrido);
    const fornitura = valorizza({
      id: `${id}-fornitura-pavimento`, fase: r.fase, piano: r.piano, livelloId: r.livelloId,
      gruppo: r.gruppo, riferimento: r.riferimento, unita: "m²", quantita,
      pavimento: { materiale, tipo: "fornitura", sfrido: scelta.sfrido, cambiato },
      descrizione: `Fornitura pavimento · ${materiale} · ${nome ?? r.descrizione}`,
      criterio: (quantita === null ? "Misura di posa da verificare" : `${italiano(posa.quantita!)} m² × (1 + ${italiano(scelta.sfrido)}%)`)
        + (cambiato ? " · Materiale cambiato, riconfermare i prezzi" : ""),
      stimata: posa.stimata, quantificazioneSospesa: quantita === null,
    });
    return [posa, fornitura];
  });
  return { unita: unitaDellEdificio(doc,ambito), comuni:arrotonda(comuni), esterniComuni:arrotonda(esterniComuni), senzaUnita:arrotonda(senzaUnita), muriMq:arrotonda(muriMq),
    scalaIncerta, sovrapposti, righe: righeConPrezzi, bagni, cucine, paretiDaRiscontrare, bagniDaRivedere:[...bagniDaRivedere], cucineDaRivedere:[...cucineDaRivedere] };
}

/** Trasferisce solo le misure verificate della variante. Non propaga prezzi né riscontri scaduti. */
export function riscontriPavimenti(doc: Planimetria, ambito: string) {
  const misure = new Map<string,{posa?:number;fornitura?:number}>();
  if (!ambito.startsWith("progetto:")) return misure;
  const id = ambito.slice(9);
  if (!doc.livelli.some(l => l.proposte.some(p => p.id === id && p.misureLavorazioni))) return misure;
  for (const r of studioVariante(doc,id).righe) {
    if (!r.pavimento || !r.riferimento || !r.misuraConfermata || r.riscontroScaduto || r.quantita === null) continue;
    const k = r.riferimento.id;
    misure.set(k, { ...misure.get(k), [r.pavimento.tipo]: r.quantita });
  }
  return misure;
}

/** Le voci che entrano nel totale: le opere «a parte» (gli esterni di una sopraelevazione) hanno il loro importo. */
export const vociNelTotale = <T extends Pick<RigaStudio, "aParte">>(righe: readonly T[]) => righe.filter(r => !r.aParte);

export function importiLavorazioni(righe: RigaStudio[]) {
  const valorizzate = righe.filter(r => r.quantita !== null && r.prezzo?.unita === r.unita);
  return {
    importo: valorizzate.length ? arrotonda(valorizzate.reduce((s, r) => s + arrotonda(r.quantita! * r.prezzo!.importo), 0)) : null,
    daQuotare: righe.filter(r => r.prezzo?.unita !== r.unita).length,
    daMisurare: righe.filter(r => r.quantita === null).length,
  };
}

export interface FonteStudio { planimetriaId: string; versione: number; varianteId: string; modoImpianti?: AmbitoComputoImpianti; lavoroFatto?: "pavimenti" }

export function studioDaFonte(doc: Planimetria, fonte: FonteStudio) {
  const studio = studioVariante(doc, fonte.lavoroFatto ? null : fonte.varianteId, fonte.modoImpianti);
  if (fonte.lavoroFatto !== "pavimenti") return studio;
  const righe: RigaStudio[] = doc.livelli.flatMap(piano => piano.fatto.locali.filter(eAmbienteInterno).flatMap(locale => {
    const superficie = area(locale);
    if (!(superficie > 0)) return [];
    const sospesa = scalaModelloDaVerificare(piano);
    return [{
      id: `fatto-${piano.id}-${locale.id}-pavimento`, livelloId: piano.id, piano: piano.nome, fase: "Finiture",
      gruppo: etichettaGruppo(nomeGruppo(locale)), descrizione: `Posa pavimento · ${locale.nome}`, unita: "m²",
      chiave: `fatto:locale:${locale.id}.pavimento_mq`, quantita: sospesa ? null : arrotonda(superficie),
      criterio: sospesa ? SCALA_DA_RISCONTRARE : "Superficie netta dello stato di fatto. Posa del nuovo pavimento.",
      stimata: sospesa || origineMisura(locale, "contorno") === "stimata",
      riferimento: { tipo: "locale", id: locale.id, fatto: true }, quantificazioneSospesa: sospesa,
    }];
  }));
  return { ...studio, righe };
}

/** Lavorazione che discende da una parete (macerie, ripristino, intonaco, tinteggiatura, battiscopa). */
export const eLavorazioneIndotta = (r: Pick<RigaStudio, "id" | "riferimento">) => r.riferimento?.tipo !== "locale" && /-(macerie|ripristino|intonaco|tinteggiatura|battiscopa)$/.test(r.id);

export function differenzeLavorazioni(prima: RigaStudio[], dopo: RigaStudio[]) {
  const chiave = (r: RigaStudio) => `${r.livelloId}:${r.id}`;
  const precedenti = new Map(prima.map(r=>[chiave(r),r]));
  const attuali = new Map(dopo.map(r=>[chiave(r),r]));
  return [...new Set([...attuali.keys(),...precedenti.keys()])].flatMap(id=>{
    const a = precedenti.get(id), b = attuali.get(id);
    if (a && b && a.quantita===b.quantita && a.unita===b.unita) return [];
    return [{prima:a,dopo:b,delta:a?.quantita!=null && b?.quantita!=null && a.unita===b.unita ? arrotonda(b.quantita-a.quantita) : null}];
  });
}

export function percorsoMisuraSullaPianta(f: FonteStudio, r: RigaStudio): string | undefined {
  if (!r.riferimento) return undefined;
  const {tipo,id,fatto} = r.riferimento;
  const params = new URLSearchParams({versione:String(f.versione),livello:r.livelloId,
    ambito:fatto ? "fatto" : `progetto:${f.varianteId}`,[tipo]:id});
  if (tipo==="apertura") params.set("sezione","verifica");
  return percorsiPlanimetrie.pianta(f.planimetriaId)+"?"+params;
}

export function fonteStudioDaArea(area: Record<string, unknown> | undefined): FonteStudio | null {
  const id=area?.planimetria_id, versione=area?.planimetria_versione, variante=area?.variante;
  return typeof id==="string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)
    && typeof versione==="number" && Number.isSafeInteger(versione) && versione>0
    && typeof variante==="string" && /^[-\w]{1,36}$/.test(variante) ? {planimetriaId:id,versione,varianteId:variante} : null;
}

/** Una bozza distinta per versione e variante, riapribile dal computo nativo. */
export async function idComputoStudio(f: FonteStudio) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`computo-planimetria:${f.planimetriaId}:${f.versione}:${f.varianteId}${f.modoImpianti === "rifacimento" ? ":rifacimento" : ""}${f.lavoroFatto ? `:fatto:${f.lavoroFatto}` : ""}`)));
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const h = Array.from(bytes.slice(0,16), b => b.toString(16).padStart(2,"0")).join("");
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}

/** Quantità e riga di misura della variante, riutilizzabili senza cambiare i prezzi. */
export function misuraRigaStudio(r: RigaStudio) {
  return {
    unita: r.unita, quantita: r.quantita === null ? "" : String(r.quantita), daQuantificare: r.quantita === null,
    corpo: r.unita === "a corpo", chiavePlanimetria: r.quantita === null ? undefined : r.chiave,
    misure: r.quantita === null ? [] : [{ ...misuraVuota(), descrizione: r.criterio, parti: String(r.quantita) }],
  };
}

/**
 * Il costo per l'impresa, stimato dal prezzo (25/11/2026). I prezzi del prezzario regionale e quelli
 * indicativi sono prezzi di vendita: comprendono spese generali (dal 13 al 17% per l'art. 32 del
 * DPR 207/2010, qui il 15%) e utile d'impresa (10%). Il costo stimato li toglie, così il passo
 * Economia del computo mostra costo e margine. Il listino aziendale no: dice il prezzo all'impresa
 * cliente, il costo lo sa solo l'impresa. Si corregge voce per voce («Costo unitario stimato»).
 */
export { RICARICO_PREZZARIO };
function costoStimato(p: PrezzoVocePlanimetria): { costo?: string } {
  if (p.fonte === "Listino aziendale" || !(p.importo > 0)) return {};
  return { costo: String(Math.round(p.importo / RICARICO_PREZZARIO * 100) / 100) };
}

const NUMERO_CAPITOLO = /^(\d{2}) /;
/** Le voci della sicurezza nascono in fondo: si mettono nel loro capitolo, così la numerazione non salta. */
function inOrdineDiCapitoloVoci<T extends { capitolo: string }>(voci: T[]): T[] {
  if (!voci.some((v) => NUMERO_CAPITOLO.test(v.capitolo))) return voci;
  const numero = (v: T) => Number(NUMERO_CAPITOLO.exec(v.capitolo)?.[1] ?? 100);
  return voci.map((v, i) => ({ v, i })).sort((a, b) => numero(a.v) - numero(b.v) || a.i - b.i).map(({ v }) => v);
}

/** Ordine stabile: prima i capitoli numerati, per numero; gli altri dopo, come sono arrivati. */
function inOrdineDiCapitolo(righe: RigaStudio[]): RigaStudio[] {
  if (!righe.some((r) => NUMERO_CAPITOLO.test(r.gruppo))) return righe;
  const numero = (r: RigaStudio) => Number(NUMERO_CAPITOLO.exec(r.gruppo)?.[1] ?? 100);
  return righe.map((r, i) => ({ r, i })).sort((a, b) => numero(a.r) - numero(b.r) || a.i - b.i).map(({ r }) => r);
}

export function computoStudio(fonte: FonteStudio, titolo: string, righe: RigaStudio[], verificheAperte = true, stimaSicurezza = true): BozzaComputo {
  return {
    ...bozzaVuota(), titolo: titolo.slice(0,160), fontePlanimetria: fonte, mostraMisurePdf: true, mostraFontiPdf: true, mostraCodiciPdf: true,
    oggetto: oggettoStudioComputo(fonte, verificheAperte),
    // I capitoli numerati della nuova costruzione («01 Opere provvisionali» … «12 Sistemazioni
    // esterne») escono nell'ordine del cantiere, non in quello in cui le righe sono nate (25/11/2026).
    voci: inOrdineDiCapitoloVoci([...inOrdineDiCapitolo(righe).map((r) => ({
      ...voceVuota(), id:r.id, capitolo:r.gruppo, categoria:r.fase,
      descrizione:`${r.descrizione}\n${r.piano} · ${r.criterio}`,
      ...misuraRigaStudio(r),
      ...(r.prezzo ? { prezzo: String(r.prezzo.importo), fonte: r.prezzo.fonte, tariffa: r.prezzo.tariffa } : {}),
      ...(r.prezzo ? costoStimato(r.prezzo) : {}),
      ...(r.aParte ? { opzionale: true } : {}),
      // Il ponteggio della parte S del prezzario è un costo della sicurezza: non soggetto a ribasso.
      ...(eVoceDellaSicurezza(r.prezzo?.tariffa) ? { sicurezza: true } : {}),
      noteMisure:r.pavimento?.cambiato ? "Materiale cambiato. Riconfermare i prezzi." : r.stimata ? "Quantità indicativa. Verifica le misure di riferimento." : "",
    })),
      // Gli oneri della sicurezza della previsione (impianto di cantiere, dispositivi, coordinamento).
      ...(stimaSicurezza ? vociDellaSicurezza(righe, righe.some((r) => NUMERO_CAPITOLO.test(r.gruppo)) ? "01 Opere provvisionali" : "Oneri della sicurezza") : []),
    ]),
  };
}

/** Aggiorna la geometria della nuova revisione e riporta le modifiche esplicite dalla bozza di partenza. */
export function computoStudioRevisionato(nuovo: BozzaComputo, precedente: BozzaComputo, generatoPrima: BozzaComputo, sospese = new Set<string>()): BozzaComputo {
  const prima = new Map(precedente.voci.map(v=>[v.id,v]));
  const modello = new Map(generatoPrima.voci.map(v=>[v.id,v]));
  const ids = new Set(nuovo.voci.map(v=>v.id));
  return {...nuovo, voci:[
    ...nuovo.voci.map(v=>{
      const p=prima.get(v.id), base=modello.get(v.id);
      if (!p || !base || v.unita !== base.unita) return v;
      const quantitaManuale = !sospese.has(v.id) && (p.daQuantificare !== base.daQuantificare || p.unita !== base.unita
        || calcolaVoce(p).quantita !== calcolaVoce(base).quantita);
      const nota = quantitaManuale ? NOTA_QUANTITA_RIPRESA : "";
      if (v.noteMisure === "Materiale cambiato. Riconfermare i prezzi.") return v;
      // Un prezzo lasciato vuoto nella bozza di prima si riempie con quello di oggi; uno scritto a mano resta.
      const prezzoNuovo = !!v.prezzo && (!p.prezzo.trim() || v.prezzo !== base.prezzo || v.fonte !== base.fonte || v.tariffa !== base.tariffa);
      // Il costo della bozza di prima vale se qualcuno l'ha scritto a mano; se no resta quello stimato ora.
      return {...v, ...(prezzoNuovo ? {} : { prezzo:p.prezzo, fonte:p.fonte, tariffa:p.tariffa }), costo:p.costo !== base.costo && (p.costo.trim() || p.prezzo.trim()) ? p.costo : v.costo, sicurezza:p.sicurezza,
        detrazione:p.detrazione, corpo:p.corpo, opzionale:p.opzionale, descrizione:p.descrizione===base.descrizione ? v.descrizione : p.descrizione,
        capitolo:p.capitolo===base.capitolo ? v.capitolo : p.capitolo, categoria:p.categoria===base.categoria ? v.categoria : p.categoria,
        ...(quantitaManuale ? {unita:p.unita,quantita:p.quantita,misure:p.misure,daQuantificare:p.daQuantificare} : {}),
        noteMisure:[p.noteMisure===base.noteMisure ? v.noteMisure : p.noteMisure,nota].filter(Boolean).join(" ").slice(0,4000)};
    }),
    ...precedente.voci.filter(v=>!modello.has(v.id) && !ids.has(v.id)),
  ]};
}

/**
 * Nuova costruzione (nuovaCostruzione.ts): le pareti di perimetro diventano tamponature con
 * l'intonaco interno su una faccia sola (fuori c'è cappotto o intonaco esterno), ogni riga va
 * nel suo capitolo del computo e si aggiungono scavi, fondazioni, strutture, solai, impianti
 * ed esterni.
 */
function aggiungiNuovaCostruzione(doc: Planimetria, variante: string | null, righe: RigaStudio[]) {
  const muriMq = new Map(righe.filter(r => r.riferimento?.tipo === "muro" && r.id === r.riferimento.id && r.quantita !== null && r.fase === "Murature")
    .map(r => [`${r.livelloId}:${r.id}`, r.quantita!]));
  const { righe: aggiunte, perimetro } = righeNuovaCostruzione(doc, variante, muriMq);
  const portante = doc.costruzione?.struttura === "muratura_portante";
  for (let i = 0; i < righe.length; i++) {
    const r = righe[i];
    if (r.riferimento?.tipo === "muro" && perimetro.get(r.livelloId)?.has(r.riferimento.id)) {
      if (r.id === r.riferimento.id && r.fase === "Murature") {
        righe[i] = { ...r, descrizione: portante ? "Nuova muratura portante di perimetro" : "Tamponatura esterna" };
      } else if (/-(intonaco|tinteggiatura)$/.test(r.id) && r.quantita !== null) {
        const intonaco = r.id.endsWith("-intonaco");
        righe[i] = { ...r, quantita: arrotonda(r.quantita / 2), criterio: `Faccia interna: ${italiano(arrotonda(r.quantita / 2))} m²`,
          descrizione: intonaco ? "Intonaco interno della parete di perimetro" : "Tinteggiatura interna della parete di perimetro" };
      }
    }
    righe[i] = { ...righe[i], gruppo: capitoloRigaStudio(righe[i]) ?? righe[i].gruppo };
  }
  const esistenti = new Set(righe.map(r => r.id));
  const generatoriDisegnati = righe.some(r => /elementi:nuovo:(caldaia|pompa_calore)\.numero$/.test(r.id));
  righe.push(...aggiunte.filter(r => !esistenti.has(r.id) && !(generatoriDisegnati && /:(caldaia|pompa_di_calore)$/.test(r.id))));
}
