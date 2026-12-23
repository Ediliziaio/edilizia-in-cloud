import { saldiEdili, type RigaRegistro, type MovimentoEdile } from './registroEdile';
export interface AssenzaPresenze {
  id: string; tipo: string; stato: string; data_inizio: string; data_fine: string;
  ore_richieste: number | null; updated_at: string; consumo_registro?: boolean;
  consumo_ferie?: number | null; consumo_permessi?: number | null;
  consumo_calendario?: string[] | null; consumo_minuti?: {data:string;minuti:number}[] | null;
}
export interface ContestoAssenza {
  orePreviste: number | null; chiuso: boolean;
  giornata: {source?:string|null;ore_lavorate:number|null;ore_straordinario:number|null;updated_at:string} | null;
  richieste: AssenzaPresenze[]; registro: RigaRegistro[];
  ferieGiorni: number | null; permessiOre: number | null; oreGiornaliere: number | null;
}
export function coperturaGiornata(previste:number|null, lavorate:number, assenza:number, straordinario=0) {
  const ordinarie=Math.max(0,lavorate-straordinario);
  return { mancanti: previste == null ? null : Math.max(0,previste-ordinarie-assenza),
    eccedenza: previste == null ? 0 : Math.max(0,ordinarie+assenza-previste) };
}
export function saldoAssenza(ctx:ContestoAssenza,tipo:'ferie'|'permesso',giorno:string,oggi:string,ore:number,precedente?:AssenzaPresenze) {
  const causale=tipo==='ferie'?'ferie':'permesso_retribuito';
  const saldo=saldiEdili(ctx.registro.filter(r=>r.tipo==='movimento') as RigaRegistro<MovimentoEdile>[],oggi).find(s=>s.causale===causale)!;
  const registro=!!saldo.dal && giorno>=saldo.dal;
  const unita=registro||tipo==='permesso'?'h':'gg';
  const consumo=registro||tipo==='permesso'?ore:ctx.oreGiornaliere?ore/ctx.oreGiornaliere:null;
  const attuale=registro?(saldo.residuo == null?null:saldo.residuo/60):tipo==='ferie'?ctx.ferieGiorni:ctx.permessiOre;
  const restituito=precedente?.tipo===tipo ? registro && precedente.consumo_registro
    ? (precedente.consumo_minuti??[]).reduce((s,d)=>s+d.minuti/60,0)
    : !registro && !precedente.consumo_registro ? Number(tipo==='ferie'?precedente.consumo_ferie??0:precedente.consumo_permessi??0) : 0 : 0;
  return {attuale,dopo:attuale==null||consumo==null?null:attuale+restituito-consumo,unita,consumo};
}
/** Frozen minutes win; never interpret an absence as hours actually worked. */
/** Assenze che tolgono ore alla giornata senza scalare un saldo. Senza ore indicate valgono la giornata intera. */
export const ASSENZE_SENZA_SALDO:readonly string[]=['legge_104','sciopero','congedo_studio'];

export function oreAssenzaGiorno(richieste:AssenzaPresenze[],giorno:string,previste:number|null):number|null {
  let total=0;
  for(const r of richieste) {
    if(r.stato!=='approvata'||r.data_inizio>giorno||r.data_fine<giorno||!['ferie','permesso','rol',...ASSENZE_SENZA_SALDO].includes(r.tipo))continue;
    if(r.consumo_calendario?.length&&!r.consumo_calendario.includes(giorno))continue;
    const frozen=r.consumo_minuti?.find(d=>d.data===giorno);
    if(frozen)total+=frozen.minuti/60;
    else if(r.data_inizio===r.data_fine&&r.ore_richieste!=null)total+=Number(r.ore_richieste);
    else if((r.tipo==='ferie'||(ASSENZE_SENZA_SALDO.includes(r.tipo)&&r.ore_richieste==null))&&previste!=null)total+=previste;
    else if(r.consumo_calendario?.length&&previste!=null) {
      const idx=r.consumo_calendario.indexOf(giorno);
      total+=Math.min(previste,Math.max(0,Number((ASSENZE_SENZA_SALDO.includes(r.tipo)?null:r.consumo_permessi)??r.ore_richieste??0)-idx*previste));
    } else return null;
  }
  return total;
}
