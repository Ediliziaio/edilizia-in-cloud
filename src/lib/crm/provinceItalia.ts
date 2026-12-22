/** Province italiane: sigla → nome e regione, e lettura della provincia da testi scritti a mano. */

const PER_REGIONE: Record<string, string> = {
  "Abruzzo": "AQ L'Aquila,CH Chieti,PE Pescara,TE Teramo",
  "Basilicata": "MT Matera,PZ Potenza",
  "Calabria": "CS Cosenza,CZ Catanzaro,KR Crotone,RC Reggio Calabria,VV Vibo Valentia",
  "Campania": "AV Avellino,BN Benevento,CE Caserta,NA Napoli,SA Salerno",
  "Emilia-Romagna": "BO Bologna,FC Forlì-Cesena,FE Ferrara,MO Modena,PC Piacenza,PR Parma,RA Ravenna,RE Reggio Emilia,RN Rimini",
  "Friuli-Venezia Giulia": "GO Gorizia,PN Pordenone,TS Trieste,UD Udine",
  "Lazio": "FR Frosinone,LT Latina,RI Rieti,RM Roma,VT Viterbo",
  "Liguria": "GE Genova,IM Imperia,SP La Spezia,SV Savona",
  "Lombardia": "BG Bergamo,BS Brescia,CO Como,CR Cremona,LC Lecco,LO Lodi,MB Monza e Brianza,MI Milano,MN Mantova,PV Pavia,SO Sondrio,VA Varese",
  "Marche": "AN Ancona,AP Ascoli Piceno,FM Fermo,MC Macerata,PU Pesaro e Urbino",
  "Molise": "CB Campobasso,IS Isernia",
  "Piemonte": "AL Alessandria,AT Asti,BI Biella,CN Cuneo,NO Novara,TO Torino,VB Verbania,VC Vercelli",
  "Puglia": "BA Bari,BR Brindisi,BT Barletta-Andria-Trani,FG Foggia,LE Lecce,TA Taranto",
  "Sardegna": "CA Cagliari,NU Nuoro,OR Oristano,SS Sassari,SU Sud Sardegna",
  "Sicilia": "AG Agrigento,CL Caltanissetta,CT Catania,EN Enna,ME Messina,PA Palermo,RG Ragusa,SR Siracusa,TP Trapani",
  "Toscana": "AR Arezzo,FI Firenze,GR Grosseto,LI Livorno,LU Lucca,MS Massa-Carrara,PI Pisa,PO Prato,PT Pistoia,SI Siena",
  "Trentino-Alto Adige": "BZ Bolzano,TN Trento",
  "Umbria": "PG Perugia,TR Terni",
  "Valle d'Aosta": "AO Aosta",
  "Veneto": "BL Belluno,PD Padova,RO Rovigo,TV Treviso,VE Venezia,VI Vicenza,VR Verona",
};

export interface Provincia { sigla: string; nome: string; regione: string }

export const PROVINCE: Record<string, Provincia> = Object.fromEntries(
  Object.entries(PER_REGIONE).flatMap(([regione, elenco]) =>
    elenco.split(",").map((v) => [v.slice(0, 2), { sigla: v.slice(0, 2), nome: v.slice(3), regione }]),
  ),
);

/** Province sarde abolite, ancora presenti in rubrica. */
const ABOLITE: Record<string, string> = { OT: "SS", OG: "NU", VS: "SU", CI: "SU" };
const ALTRI_NOMI: Record<string, string> = { milan: "MI", rome: "RM", turin: "TO", venice: "VE", florence: "FI", naples: "NA", mestre: "VE", "reggio nell emilia": "RE" };

const normalizza = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]+/g, " ").trim();

const PER_NOME: Record<string, string> = {
  ...Object.fromEntries(Object.values(PROVINCE).map((p) => [normalizza(p.nome), p.sigla])),
  ...ALTRI_NOMI,
};

const daSigla = (s: string): Provincia | null => {
  const sigla = s.toUpperCase();
  return PROVINCE[ABOLITE[sigla] ?? sigla] ?? null;
};

/**
 * La provincia di un contatto: prima il campo provincia (sigla o nome per esteso),
 * poi la città quando è un capoluogo o finisce con la sigla («Rende cs», «Scafati (SA)»).
 */
export function trovaProvincia(provincia: string | null | undefined, citta?: string | null): Provincia | null {
  const p = normalizza(provincia ?? "");
  if (p) {
    const trovata = p.length === 2 ? daSigla(p) : PROVINCE[PER_NOME[p]];
    if (trovata) return trovata;
  }
  const c = normalizza(citta ?? "");
  if (!c) return null;
  if (PER_NOME[c]) return PROVINCE[PER_NOME[c]];
  const coda = c.match(/ ([a-z]{2})$/)?.[1];
  return coda ? daSigla(coda) : null;
}

/** «MI» → «Milano»; quello che non riconosce lo lascia com'è. */
export const nomeProvincia = (sigla: string) => trovaProvincia(sigla)?.nome ?? sigla;

/** Unifica le grafie doppie («Trentino-Alto Adige/Südtirol»). */
export const nomeRegione = (r: string) => r.split("/")[0].trim();
