/** Business configuration, not a normative catalogue. One company may use
 * several agreements, calendars and Casse in the same period. */
export const CAUSALI_EDILI = {
  ferie: { label: "Ferie", saldo: true, economica: false },
  permesso_retribuito: { label: "Permessi retribuiti", saldo: true, economica: false },
  permesso_non_retribuito_giustificato: { label: "Permessi non retribuiti giustificati", saldo: false, economica: false },
  permesso_virtuale: { label: "Permessi virtuali · da configurare", saldo: false, economica: false },
} as const;
export type CausaleEdile = keyof typeof CAUSALI_EDILI;
export interface ContrattoApplicabile {
  id: string; companyId: string; profiloId: string | null; dal: string; al: string | null;
  revisione: number; ccnl: string; versioneCcnl: string; qualifica: "operaio" | "impiegato";
  livello: string; integrativoTerritoriale: string | null;
  /** Sunday=0. Exact integer minutes; zero is a configured non-working day. */
  minutiSettimana: readonly number[];
  eccezioni: Readonly<Record<string, number>>;
}
function giorno(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value+"T12:00:00Z").toISOString().slice(0,10)!==value) throw new Error("Data non valida");
  return value;
}
export function validaContratto(c: ContrattoApplicabile) {
  giorno(c.dal); if(c.al && giorno(c.al)<c.dal) throw new Error("Decorrenze non valide");
  if(!c.companyId || !c.id || !c.ccnl.trim() || !c.versioneCcnl.trim() || !c.livello.trim() || !["operaio","impiegato"].includes(c.qualifica) || !Number.isSafeInteger(c.revisione) || c.revisione<1) throw new Error("Contratto da configurare");
  if(c.minutiSettimana.length!==7 || c.minutiSettimana.some(n=>!Number.isSafeInteger(n)||n<0||n>1440)) throw new Error("Calendario individuale da configurare");
  for(const [data,n] of Object.entries(c.eccezioni)) {giorno(data);if(!Number.isSafeInteger(n)||n<0||n>1440) throw new Error("Eccezione di calendario non valida");}
}
export function contrattoAllaData(rows: readonly ContrattoApplicabile[], companyId: string, profiloId: string, data: string): ContrattoApplicabile | null {
  giorno(data);
  const validi=rows.filter(c=>c.companyId===companyId && (c.profiloId===profiloId || c.profiloId===null) && c.dal<=data && (!c.al||c.al>=data));
  // Individual assignment overrides the company template only within its dates.
  const candidati=validi.some(c=>c.profiloId===profiloId)?validi.filter(c=>c.profiloId===profiloId):validi;
  const ordinati=candidati.slice().sort((a,b)=>b.dal.localeCompare(a.dal)||b.revisione-a.revisione);
  if(!ordinati.length)return null;
  if(ordinati.length>1 && ordinati[0].dal===ordinati[1].dal && ordinati[0].revisione===ordinati[1].revisione)throw new Error("Configurazione contrattuale ambigua");
  validaContratto(ordinati[0]);return ordinati[0];
}
export function minutiPrevisti(c: ContrattoApplicabile, data: string): number {
  validaContratto(c); giorno(data);
  if(data<c.dal||(c.al&&data>c.al))throw new Error("Contratto non applicabile alla data");
  return c.eccezioni[data] ?? c.minutiSettimana[new Date(data+"T12:00:00Z").getUTCDay()];
}
export function oreInMinuti(ore: number): number {
  const minuti=ore*60;
  if(!Number.isFinite(ore)||ore<0||Math.abs(minuti-Math.round(minuti))>1e-8||!Number.isSafeInteger(Math.round(minuti)))throw new Error("Indica una durata in minuti interi, senza arrotondamenti");
  return Math.round(minuti);
}
export interface DestinazioneCassa {companyId:string;profiloId:string;orderId:string|null;dal:string;al:string|null;cassa:string;matricola:string;tracciato:string|null;versione:string|null}
export function cassaAllaData(rows: readonly DestinazioneCassa[], companyId:string,profiloId:string,orderId:string,data:string) {
  giorno(data);
  const applicabili=rows.filter(r=>r.companyId===companyId&&r.profiloId===profiloId&&(r.orderId===orderId||r.orderId===null)&&r.dal<=data&&(!r.al||r.al>=data));
  const candidati=applicabili.some(r=>r.orderId===orderId)?applicabili.filter(r=>r.orderId===orderId):applicabili;
  if(candidati.length>1)throw new Error("Destinazione Cassa ambigua per il periodo");
  return candidati[0]??null;
}
/** An official destination mapping must never be guessed from a label. */
export function problemiExportEdile(causali: readonly string[], cassa: DestinazioneCassa | null) {
  const problemi:string[]=[];
  if(!cassa?.cassa.trim()||!cassa.matricola.trim())problemi.push("Cassa e matricola da configurare");
  if(!cassa?.tracciato?.trim()||!cassa.versione?.trim())problemi.push("Tracciato e versione da verificare con la Cassa destinataria");
  for(const causale of new Set(causali)) {
    if(causale==="permesso_virtuale")problemi.push("Permessi virtuali esclusi dall’esportazione ufficiale: definizione da configurare");
    else if(!Object.hasOwn(CAUSALI_EDILI,causale))problemi.push(`Causale senza corrispondenza: ${causale}`);
  }
  return problemi;
}
