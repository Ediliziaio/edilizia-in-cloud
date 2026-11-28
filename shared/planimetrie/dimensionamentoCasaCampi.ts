import type { ChiaveDimensionamento, DatiDimensionamentoCasa } from "./dimensionamentoCasa.ts";

export type CampoDimensionamento = { campo: string; nome: string; unita: string };
export const CAMPI_DIMENSIONAMENTO: Record<ChiaveDimensionamento, CampoDimensionamento[]> = {
  raffrescamento:[
    {campo:"superficieMq",nome:"Superficie raffrescata (m²)",unita:"m²"},
    {campo:"caricoSensibileWmq",nome:"Carico sensibile dichiarato (W/m²)",unita:"W/m²"},
    {campo:"caricoLatenteWmq",nome:"Carico latente dichiarato (W/m²)",unita:"W/m²"},
    {campo:"potenzaFrigoriferaKw",nome:"Potenza frigorifera alle condizioni di progetto (kW), facoltativa",unita:"kW"},
  ],
  termico: [
    {campo:"superficieMq",nome:"Superficie climatizzata (m²)",unita:"m²"},{campo:"caricoSpecificoWmq",nome:"Carico specifico dichiarato (W/m²)",unita:"W/m²"},
    {campo:"potenzaGeneratoreKw",nome:"Potenza generatore alle condizioni di progetto (kW)",unita:"kW"},
  ],
  idronico: [{campo:"potenzaKw",nome:"Potenza termica circuito (kW)",unita:"kW"},{campo:"deltaTK",nome:"Salto termico acqua (K)",unita:"K"},{campo:"velocitaMS",nome:"Velocità acqua scelta (m/s)",unita:"m/s"}],
  acs: [{campo:"persone",nome:"Persone",unita:"persone"},{campo:"litriPersonaGiorno",nome:"Prelievo dichiarato (l/persona/giorno)",unita:"l/persona/giorno"},
    {campo:"temperaturaFreddaC",nome:"Acqua fredda (°C)",unita:"°C"},{campo:"temperaturaUsoC",nome:"Utilizzo ACS (°C)",unita:"°C"},{campo:"temperaturaAccumuloC",nome:"Accumulo ACS (°C)",unita:"°C"},
    {campo:"ripristinoOre",nome:"Ripristino completo (h)",unita:"h"},{campo:"volumeSceltoLitri",nome:"Volume del bollitore scelto (l), facoltativo",unita:"l"}],
  aria: [{campo:"volumeM3",nome:"Volume servito dalla VMC (m³)",unita:"m³"},{campo:"ricambiOra",nome:"Ricambi aria scelti (1/h)",unita:"1/h"},
    {campo:"velocitaMS",nome:"Velocità nel canale scelta (m/s)",unita:"m/s"},{campo:"portataSceltaM3h",nome:"Portata macchina scelta (m³/h), facoltativa",unita:"m³/h"}],
  elettrico: [
    {campo:"tensioneV",nome:"Tensione nominale (V)",unita:"V"},{campo:"potenzaAssorbitaKw",nome:"Assorbimento elettrico base, esclusa wallbox (kW)",unita:"kW"},
    {campo:"potenzaWallboxKw",nome:"Wallbox, assorbimento elettrico (kW), facoltativo",unita:"kW"},{campo:"contemporaneitaPercento",nome:"Contemporaneità scelta (%)",unita:"%"},
    {campo:"cosPhi",nome:"Fattore di potenza cosφ",unita:""},{campo:"lunghezzaM",nome:"Lunghezza cavo di sola andata (m)",unita:"m"},{campo:"sezioneMm2",nome:"Sezione conduttore (mm²)",unita:"mm²"},
    {campo:"resistivitaOperativaOhmMm2M",nome:"Resistività alla temperatura operativa (Ω·mm²/m)",unita:"Ω·mm²/m"},{campo:"reattanzaOhmKm",nome:"Reattanza del cavo (Ω/km), 0 se trascurata",unita:"Ω/km"},
    {campo:"portataAmmissibileA",nome:"Portata con posa e fattori correttivi, Iz (A)",unita:"A"},{campo:"interruttoreA",nome:"Corrente nominale interruttore, In (A)",unita:"A"},
    {campo:"cadutaMassimaPercento",nome:"Limite di caduta del progetto (%)",unita:"%"},{campo:"disponibilitaKw",nome:"Potenza elettrica disponibile (kW), facoltativa",unita:"kW"},
  ],
  fotovoltaico: [
    {campo:"moduliSerie",nome:"Moduli in serie per stringa",unita:"cad"},{campo:"stringheParallelo",nome:"Stringhe in parallelo sullo stesso MPPT",unita:"cad"},{campo:"moduliDisponibili",nome:"Moduli disponibili per questo MPPT",unita:"cad"},
    {campo:"potenzaModuloW",nome:"Potenza STC del modulo (W)",unita:"W"},{campo:"vocV",nome:"Voc STC del modulo (V)",unita:"V"},{campo:"vmpV",nome:"Vmp STC del modulo (V)",unita:"V"},
    {campo:"iscA",nome:"Isc STC del modulo (A)",unita:"A"},{campo:"impA",nome:"Imp STC del modulo (A)",unita:"A"},
    {campo:"coeffVocPercentoC",nome:"Coefficiente Voc (%/°C, con segno)",unita:"%/°C, con segno"},{campo:"coeffVmpPercentoC",nome:"Coefficiente Vmp (%/°C, con segno)",unita:"%/°C, con segno"},
    {campo:"temperaturaMinC",nome:"Temperatura minima delle celle (°C)",unita:"°C"},{campo:"temperaturaMaxC",nome:"Temperatura massima delle celle (°C)",unita:"°C"},
    {campo:"tensioneMaxInverterV",nome:"Massima tensione DC inverter (V)",unita:"V"},{campo:"mpptMinV",nome:"Minima tensione MPPT (V)",unita:"V"},{campo:"mpptMaxV",nome:"Massima tensione MPPT (V)",unita:"V"},
    {campo:"correnteMaxMpptA",nome:"Massima corrente MPPT (A)",unita:"A"},{campo:"cortoMaxMpptA",nome:"Massima corrente di corto ammessa MPPT (A)",unita:"A"},{campo:"potenzaMaxDcKw",nome:"Massima potenza DC ammessa sul MPPT (kW)",unita:"kW"},
  ],
};
export const CAMPI_INVOLUCRO_DIMENSIONAMENTO: CampoDimensionamento[] = [
  {campo:"temperaturaInternaC",nome:"Temperatura interna di progetto (°C)",unita:"°C"},{campo:"temperaturaEsternaC",nome:"Temperatura esterna di progetto (°C)",unita:"°C"},
  {campo:"dispersioniPontiWK",nome:"Ponti termici complessivi (W/K), 0 se esclusi",unita:"W/K"},{campo:"volumeM3",nome:"Volume climatizzato (m³)",unita:"m³"},
  {campo:"ricambiOra",nome:"Ricambi invernali scelti (1/h)",unita:"1/h"},{campo:"recuperoPercento",nome:"Recupero termico dichiarato (%), 0 se assente",unita:"%"},
  {campo:"potenzaGeneratoreKw",nome:"Potenza generatore alle condizioni di progetto (kW)",unita:"kW"},
];

/** Gli input espliciti delle schede di calcolo, con gli stessi nomi dell’interfaccia. */
export function righeInputDimensionamento(d: DatiDimensionamentoCasa): Array<{sezione:ChiaveDimensionamento;nome:string;valore:string|number;unita:string}> {
  const righe: Array<{sezione:ChiaveDimensionamento;nome:string;valore:string|number;unita:string}>=[];
  for(const sezione of Object.keys(CAMPI_DIMENSIONAMENTO) as ChiaveDimensionamento[]){
    const dati=d[sezione];if(!dati)continue;
    if(sezione==="termico")righe.push({sezione,nome:"Metodo del carico termico",valore:d.termico?.metodo==="involucro"?"Superfici e trasmittanze dell’involucro":"Carico specifico dichiarato",unita:""});
    if(sezione==="elettrico"&&d.elettrico?.fasi!==undefined)righe.push({sezione,nome:"Fasi della linea",valore:d.elettrico.fasi===3?"Trifase equilibrata":"Monofase",unita:""});
    const campi=sezione==="termico"&&d.termico?.metodo==="involucro"?CAMPI_INVOLUCRO_DIMENSIONAMENTO:CAMPI_DIMENSIONAMENTO[sezione];
    for(const c of campi){const valore=(dati as unknown as Record<string,unknown>)[c.campo];if(typeof valore==="number"&&Number.isFinite(valore))righe.push({sezione,nome:c.nome.replace(/\s*\([^)]*\)/g,""),valore,unita:c.unita});}
    if(sezione==="termico"&&d.termico?.metodo==="involucro")for(const [i,s] of (d.termico.superfici??[]).entries()){
      if(s.superficieMq!==undefined)righe.push({sezione,nome:(s.nome||"Superficie "+(i+1))+" · superficie",valore:s.superficieMq,unita:"m²"});
      if(s.trasmittanzaWmqK!==undefined)righe.push({sezione,nome:(s.nome||"Superficie "+(i+1))+" · trasmittanza",valore:s.trasmittanzaWmqK,unita:"W/m²K"});
    }
  }
  return righe;
}
