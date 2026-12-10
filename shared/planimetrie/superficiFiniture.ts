import { campioneFinitura, type CampioneFinitura } from './finiture.ts';
import type { Apertura, Muro, Origine, Punto, StatoPianta } from './modello.ts';

/** Coordinate e spessori in centimetri; le quantità esposte sono in m²/m³/m. */
export interface StratoFinitura {
  id: string;
  nome: string;
  materiale?: string;
  funzione: 'finitura' | 'adesivo' | 'rasatura' | 'intonaco' | 'isolamento' | 'massetto' | 'impermeabilizzazione' | 'supporto' | 'altro';
  /** Assente = da rilevare, mai sostituito da uno spessore commerciale inventato. */
  spessoreCm?: number;
  colore?: string;
  origine: Origine;
}
export interface FaseCicloFinitura {
  id: string;
  nome: string;
  mani?: number;
  consumoPerMq?: number;
  unita?: 'kg' | 'l' | 'mq';
}
export interface FonteProdottoFinitura { url?: string; marca?: string; codice?: string; descrizione?: string }
interface BaseSuperficie {
  id: string;
  nome: string;
  origine: Origine;
  campioneId?: string;
  materiale?: string;
  colore?: string;
  formatoCm?: [number, number];
  fugaMm?: number;
  coloreFuga?: string;
  posaGradi?: number;
  sfridoPercento?: number;
  /** Dal supporto verso la superficie a vista. Array vuoto = stratigrafia da definire. */
  strati: StratoFinitura[];
  ciclo?: FaseCicloFinitura[];
  fonteProdotto?: FonteProdottoFinitura;
  note?: string;
}
export interface FinituraFacciaMuro extends BaseSuperficie {
  tipo: 'parete';
  muroId: string;
  /** Guardando p1 → p2, nelle coordinate cartesiane del documento. */
  faccia: 'sinistra' | 'destra';
  daCm: number;
  aCm: number;
  quotaInferioreCm: number;
  quotaSuperioreCm: number;
}
export interface FinituraZona extends BaseSuperficie {
  tipo: 'pavimento' | 'soffitto' | 'esterno';
  poligono: Punto[];
  fori?: Punto[][];
  quotaCm: number;
  localeId?: string;
  areaId?: string;
}
export type SuperficieFinituraProgetto = FinituraFacciaMuro | FinituraZona;
export type StatoSuperfici = Pick<StatoPianta, 'muri' | 'aperture' | 'locali' | 'aree'>;
export interface MisuraSuperficieFinitura {
  id: string;
  nome: string;
  tipo: SuperficieFinituraProgetto['tipo'];
  superficieLordaMq: number;
  superficieNettaMq: number;
  superficieAcquistoMq: number;
  bordoNettoMl: number;
  spessoreNotoCm: number;
  spessoreCompleto: boolean;
  volumeMc?: number;
  strati: { id: string; nome: string; superficieMq: number; volumeMc?: number }[];
  /** Celle convesse esatte, al netto di vani/fori e delle finiture successive sovrapposte. */
  regioni: Punto[][];
  avvisi: string[];
}
export interface RigaComputoFinitura {
  id: string;
  superficieId: string;
  capitolo: string;
  descrizione: string;
  unita: 'mq' | 'mc' | 'ml' | 'kg' | 'l';
  quantita?: number;
  origine: Origine;
  /** Un prezzo va associato a un listino o a un'offerta, mai dedotto dal campione. */
  prezzoUnitario?: number;
  datiMancanti: string[];
}
const EPS = 1e-7;
const finito = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const testo = (v: unknown): v is string => typeof v === 'string' && v.length <= 2000;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const origineValida = (v: unknown): v is Origine => ['rilevata', 'da_documento', 'stimata'].includes(v as string);
const coloreValido = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const opz = (v: unknown, f: (v: unknown) => boolean) => v === undefined || f(v);
const positivo = (v: unknown) => finito(v) && v > 0 && v <= 100000;
const nonNegativo = (v: unknown) => finito(v) && v >= 0 && v <= 100000;
const funzioni = ['finitura', 'adesivo', 'rasatura', 'intonaco', 'isolamento', 'massetto', 'impermeabilizzazione', 'supporto', 'altro'];
export function areaPoligonoFinitura(p: readonly Punto[]): number {
  return Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a.x * b.y - b.x * a.y; }, 0)) / 2;
}
const cross = (a: Punto, b: Punto, c: Punto) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
function intersezione(a: Punto, b: Punto, c: Punto, d: Punto): Punto | undefined {
  const ux = b.x - a.x, uy = b.y - a.y, vx = d.x - c.x, vy = d.y - c.y;
  const den = ux * vy - uy * vx;
  if (Math.abs(den) < EPS) return;
  const t = ((c.x - a.x) * vy - (c.y - a.y) * vx) / den;
  const u = ((c.x - a.x) * uy - (c.y - a.y) * ux) / den;
  return t >= -EPS && t <= 1 + EPS && u >= -EPS && u <= 1 + EPS ? { x: a.x + t * ux, y: a.y + t * uy } : undefined;
}
export function poligonoFinituraValido(v: unknown): v is Punto[] {
  if (!Array.isArray(v) || v.length < 3 || v.length > 200 || !v.every(p => record(p) && finito(p.x) && finito(p.y) && Math.abs(p.x) < 1e7 && Math.abs(p.y) < 1e7)) return false;
  const p = v as Punto[];
  if (areaPoligonoFinitura(p) < EPS) return false;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    if (Math.hypot(b.x - a.x, b.y - a.y) < EPS) return false;
    for (let j = i + 1; j < p.length; j++) {
      if (j === i + 1 || (i === 0 && j === p.length - 1)) continue;
      const c = p[j], d = p[(j + 1) % p.length];
      if (intersezione(a, b, c, d)) return false;
      if (Math.abs(cross(a, b, c)) < EPS && Math.abs(cross(a, b, d)) < EPS && Math.max(Math.min(a.x,b.x), Math.min(c.x,d.x)) <= Math.min(Math.max(a.x,b.x),Math.max(c.x,d.x)) + EPS && Math.max(Math.min(a.y,b.y),Math.min(c.y,d.y)) <= Math.min(Math.max(a.y,b.y),Math.max(c.y,d.y)) + EPS) return false;
    }
  }
  return true;
}
export function superficiFinitureValide(v: unknown): v is SuperficieFinituraProgetto[] {
  if (!Array.isArray(v) || v.length > 300) return false;
  const ids = new Set<string>();
  return v.every(s => {
    if (!record(s) || typeof s.id !== 'string' || !/^[a-zA-Z0-9_-]{1,160}$/.test(s.id) || ids.has(s.id) || !testo(s.nome) || !s.nome.trim() || !origineValida(s.origine)) return false;
    ids.add(s.id);
    if (!['campioneId', 'materiale', 'note'].every(k => opz(s[k], testo)) || !opz(s.colore,coloreValido) || !opz(s.coloreFuga,coloreValido) || !opz(s.fugaMm,nonNegativo) || !opz(s.posaGradi,finito) || !opz(s.sfridoPercento,v => finito(v) && v >= 0 && v <= 100) || !opz(s.formatoCm,v => Array.isArray(v) && v.length === 2 && v.every(positivo))) return false;
    if (!Array.isArray(s.strati) || s.strati.length > 30) return false;
    const stratiIds = new Set<string>();
    if (!s.strati.every(v => { if (!record(v) || !testo(v.id) || !v.id || stratiIds.has(v.id) || !testo(v.nome) || !v.nome.trim() || !funzioni.includes(v.funzione as string) || !origineValida(v.origine) || !opz(v.materiale,testo) || !opz(v.spessoreCm,positivo) || !opz(v.colore,coloreValido)) return false; stratiIds.add(v.id); return true; })) return false;
    if (!opz(s.ciclo,v => Array.isArray(v) && v.length <= 30 && new Set(v.map(f => record(f) ? f.id : undefined)).size === v.length && v.every(f => record(f) && testo(f.id) && !!f.id && testo(f.nome) && !!f.nome.trim() && opz(f.mani,n => finito(n) && Number.isInteger(n) && n > 0 && n <= 100) && opz(f.consumoPerMq,positivo) && opz(f.unita,u => ['kg','l','mq'].includes(u as string))))) return false;
    if (!opz(s.fonteProdotto,v => record(v) && ['url','marca','codice','descrizione'].every(k => opz(v[k],testo)) && opz(v.url,u => typeof u === 'string' && /^https?:\/\/[^\s]+$/i.test(u)))) return false;
    if (s.tipo === 'parete') return testo(s.muroId) && !!s.muroId && ['sinistra','destra'].includes(s.faccia as string) && nonNegativo(s.daCm) && finito(s.aCm) && s.aCm > (s.daCm as number) && nonNegativo(s.quotaInferioreCm) && finito(s.quotaSuperioreCm) && s.quotaSuperioreCm > (s.quotaInferioreCm as number);
    return ['pavimento','soffitto','esterno'].includes(s.tipo as string) && poligonoFinituraValido(s.poligono) && finito(s.quotaCm) && opz(s.localeId,testo) && opz(s.areaId,testo) && opz(s.fori,v => Array.isArray(v) && v.length <= 50 && v.every(poligonoFinituraValido));
  });
}
function dentro(p: Punto, poligono: readonly Punto[]): boolean {
  let si = false;
  for (let i = 0, j = poligono.length - 1; i < poligono.length; j = i++) {
    const a = poligono[i], b = poligono[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) si = !si;
  }
  return si;
}
const rettangolo = (x0: number, x1: number, y0: number, y1: number): Punto[] => [{x:x0,y:y0},{x:x1,y:y0},{x:x1,y:y1},{x:x0,y:y1}];
/** Decomposizione a trapezi: supporta poligoni concavi, intersezioni, fori sovrapposti.
 * Nessuna triangolazione approssimata e nessuna dipendenza browser/Three. */
export function ritagliaRegioniFinitura(poligoni: readonly Punto[][], accetta: (p: Punto) => boolean): Punto[][] {
  const lati = poligoni.flatMap(p => p.map((a,i) => ({a,b:p[(i+1)%p.length]})));
  const xs = lati.flatMap(l => [l.a.x,l.b.x]);
  for (let i=0;i<lati.length;i++) for (let j=i+1;j<lati.length;j++) {
    const p = intersezione(lati[i].a,lati[i].b,lati[j].a,lati[j].b); if (p) xs.push(p.x);
  }
  const tagli = [...new Set(xs)].sort((a,b)=>a-b).filter((x,i,a)=>!i || x-a[i-1]>EPS);
  const regioni: Punto[][] = [];
  for (let i=0;i<tagli.length-1;i++) {
    const x0=tagli[i], x1=tagli[i+1], x=(x0+x1)/2;
    const attivi=lati.filter(l=>Math.min(l.a.x,l.b.x)<x && Math.max(l.a.x,l.b.x)>x);
    const quota=(l:typeof lati[number],s:number)=>l.a.y+(s-l.a.x)*(l.b.y-l.a.y)/(l.b.x-l.a.x);
    attivi.sort((a,b)=>quota(a,x)-quota(b,x));
    for (let j=0;j<attivi.length-1;j++) {
      const a=attivi[j], b=attivi[j+1], ya=quota(a,x), yb=quota(b,x);
      if (yb-ya<EPS || !accetta({x,y:(ya+yb)/2})) continue;
      const p=[{x:x0,y:quota(a,x0)},{x:x1,y:quota(a,x1)},{x:x1,y:quota(b,x1)},{x:x0,y:quota(b,x0)}].filter((p,k,a)=>Math.hypot(p.x-a[(k+a.length-1)%a.length].x,p.y-a[(k+a.length-1)%a.length].y)>EPS);
      if (p.length>=3 && areaPoligonoFinitura(p)>EPS) regioni.push(p);
    }
  }
  return regioni;
}
function bordoRegioni(regioni: Punto[][]): number {
  const contiene=(p:Punto)=>regioni.some(r=>dentro(p,r));
  let somma=0;
  for(const r of regioni) for(let i=0;i<r.length;i++) {
    const a=r[i],b=r[(i+1)%r.length],l=Math.hypot(b.x-a.x,b.y-a.y); if(l<EPS)continue;
    // Dividi anche i bordi verticali che attraversano più celle, altrimenti un
    // singolo punto medio non distingue rientri e spallette delle aperture.
    const ts=[0,1];
    for(const p of regioni.flat()) { const t=((p.x-a.x)*(b.x-a.x)+(p.y-a.y)*(b.y-a.y))/(l*l); if(t>EPS&&t<1-EPS&&Math.abs(cross(a,b,p))/l<EPS)ts.push(t); }
    ts.sort((a,b)=>a-b);
    for(let k=0;k<ts.length-1;k++) { const da=ts[k],aT=ts[k+1]; if(aT-da<EPS)continue; const t=(da+aT)/2, x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t, d=1e-5; const nx=-(b.y-a.y)/l*d,ny=(b.x-a.x)/l*d;
      if(contiene({x:x+nx,y:y+ny})!==contiene({x:x-nx,y:y-ny}))somma+=l*(aT-da);
    }
  }
  return somma/100;
}
function contorno(s: SuperficieFinituraProgetto, stato: StatoSuperfici): Punto[] {
  if(s.tipo!=='parete')return s.poligono;
  const m=stato.muri.find(m=>m.id===s.muroId&&m.stato!=='da_demolire'); if(!m)return [];
  const x0=Math.max(0,s.daCm),x1=Math.min(Math.hypot(m.p2.x-m.p1.x,m.p2.y-m.p1.y),s.aCm), y0=Math.max(0,s.quotaInferioreCm), y1=Math.min(m.altezza,s.quotaSuperioreCm);
  return x1>x0&&y1>y0?rettangolo(x0,x1,y0,y1):[];
}
function stessoSupporto(a:SuperficieFinituraProgetto,b:SuperficieFinituraProgetto):boolean {
  if(a.tipo==='parete')return b.tipo==='parete'&&a.muroId===b.muroId&&a.faccia===b.faccia;
  return b.tipo!=='parete'&&a.tipo===b.tipo&&Math.abs(a.quotaCm-b.quotaCm)<EPS;
}
function fori(s:SuperficieFinituraProgetto, aperture:readonly Apertura[]):Punto[][] {
  return s.tipo==='parete'?aperture.filter(a=>a.muroId===s.muroId&&a.stato!=='da_demolire').map(a=>rettangolo(a.offset,a.offset+a.larghezza,a.davanzale,a.davanzale+a.altezza)):s.fori??[];
}
function poligonoSupporto(s:SuperficieFinituraProgetto,stato:StatoSuperfici):Punto[]|undefined {
  if(s.tipo==='parete')return undefined;
  if(s.localeId)return stato.locali.find(l=>l.id===s.localeId)?.contorno??[];
  if(s.areaId)return stato.aree?.find(a=>a.id===s.areaId&&a.stato!=='da_demolire')?.contorno??[];
  return undefined;
}
/** L'ultima superficie copre le precedenti sullo stesso supporto, senza doppi conteggi. */
export function misuraSuperficiFiniture(superfici:readonly SuperficieFinituraProgetto[],stato:StatoSuperfici):MisuraSuperficieFinitura[] {
  return superfici.map((s,i)=>{
    const base=contorno(s,stato), buchi=fori(s,stato.aperture), supporto=poligonoSupporto(s,stato);
    const successive=superfici.slice(i+1).filter(b=>stessoSupporto(s,b)).map(b=>({base:contorno(b,stato),buchi:fori(b,stato.aperture),supporto:poligonoSupporto(b,stato)}));
    const accetta=(p:Punto)=>dentro(p,base)&&(supporto===undefined||dentro(p,supporto))&&!buchi.some(b=>dentro(p,b))&&!successive.some(b=>dentro(p,b.base)&&(b.supporto===undefined||dentro(p,b.supporto))&&!b.buchi.some(f=>dentro(p,f)));
    const regioni=base.length?ritagliaRegioniFinitura([base,...(supporto?[supporto]:[]),...buchi,...successive.flatMap(b=>[b.base,...(b.supporto?[b.supporto]:[]),...b.buchi])].filter(p=>p.length>2),accetta):[];
    const superficieNettaMq=regioni.reduce((q,p)=>q+areaPoligonoFinitura(p),0)/10000;
    const lordaCm2=supporto===undefined?areaPoligonoFinitura(base):ritagliaRegioniFinitura([base,supporto].filter(p=>p.length>2),p=>dentro(p,base)&&dentro(p,supporto)).reduce((q,p)=>q+areaPoligonoFinitura(p),0);
    const spessoreNotoCm=s.strati.reduce((q,l)=>q+(l.spessoreCm??0),0), spessoreCompleto=s.strati.length>0&&s.strati.every(l=>l.spessoreCm!==undefined);
    const avvisi:string[]=[];
    if(!base.length||supporto?.length===0)avvisi.push('Supporto assente o superficie fuori dal supporto.');
    if(s.tipo==='parete') { const m=stato.muri.find(m=>m.id===s.muroId); if(m&&(s.aCm>Math.hypot(m.p2.x-m.p1.x,m.p2.y-m.p1.y)+EPS||s.quotaSuperioreCm>m.altezza+EPS))avvisi.push('Porzione oltre i bordi del muro: misura ritagliata sul supporto.'); }
    if(supporto&&lordaCm2<areaPoligonoFinitura(base)-EPS)avvisi.push('Zona ritagliata sul contorno reale del supporto.');
    if(!s.campioneId&&!s.materiale&&!s.colore&&!s.strati.at(-1)?.materiale)avvisi.push('Materiale da definire.');
    if(!spessoreCompleto)avvisi.push('Stratigrafia o spessori da definire: volume totale non disponibile.');
    if(s.sfridoPercento===undefined)avvisi.push('Sfrido da definire; acquisto calcolato senza maggiorazione.');
    return {id:s.id,nome:s.nome,tipo:s.tipo,superficieLordaMq:lordaCm2/10000,superficieNettaMq,superficieAcquistoMq:superficieNettaMq*(1+(s.sfridoPercento??0)/100),bordoNettoMl:bordoRegioni(regioni),spessoreNotoCm,spessoreCompleto,volumeMc:spessoreCompleto?superficieNettaMq*spessoreNotoCm/100:undefined,strati:s.strati.map(l=>({id:l.id,nome:l.nome,superficieMq:superficieNettaMq,volumeMc:l.spessoreCm===undefined?undefined:superficieNettaMq*l.spessoreCm/100})),regioni,avvisi};
  });
}
export function campioneSuperficieFinitura(s:SuperficieFinituraProgetto):CampioneFinitura|undefined {
  const tipo=s.tipo==='parete'?'pareti':s.tipo==='soffitto'?'soffitto':'pavimento';
  const testo=s.campioneId??s.materiale??s.strati.at(-1)?.materiale;
  return campioneFinitura(testo,tipo)??campioneFinitura(testo,'pavimento');
}
export function righeComputoSuperficiFiniture(superfici:readonly SuperficieFinituraProgetto[],stato:StatoSuperfici):RigaComputoFinitura[] {
  const misure=misuraSuperficiFiniture(superfici,stato);
  return superfici.flatMap((s,i)=>{
    const m=misure[i],capitolo=s.tipo==='parete'?'Rivestimenti e finiture pareti':s.tipo==='soffitto'?'Soffitti e controsoffitti':s.tipo==='esterno'?'Pavimentazioni esterne':'Pavimenti e sottofondi';
    const comune:Pick<RigaComputoFinitura,'superficieId'|'capitolo'|'origine'|'prezzoUnitario'>={superficieId:s.id,capitolo,origine:s.origine,prezzoUnitario:undefined};
    const righe:RigaComputoFinitura[]=[{...comune,id:`${s.id}-posa`,descrizione:`${s.nome} — ${s.materiale??campioneSuperficieFinitura(s)?.nome??'materiale da definire'} (posa netta)`,unita:'mq',quantita:m.superficieNettaMq,datiMancanti:[...m.avvisi,'Prezzo da listino/offerta']},{...comune,id:`${s.id}-fornitura`,descrizione:`${s.nome} — fornitura con sfrido ${s.sfridoPercento??'da definire'}%`,unita:'mq',quantita:m.superficieAcquistoMq,datiMancanti:[...(s.sfridoPercento===undefined?['Sfrido da definire']:[]),'Prezzo da listino/offerta']}];
    for(const l of s.strati)righe.push({...comune,id:`${s.id}-strato-${l.id}`,descrizione:`${s.nome} — ${l.nome}${l.materiale?` (${l.materiale})`:''}`,unita:'mc',quantita:m.strati.find(q=>q.id===l.id)?.volumeMc,datiMancanti:[...(l.spessoreCm===undefined?['Spessore da rilevare']:[]),'Prezzo da listino/offerta'],origine:l.origine});
    for(const f of s.ciclo??[])righe.push({...comune,id:`${s.id}-ciclo-${f.id}`,descrizione:`${s.nome} — ${f.nome}`,unita:f.unita??'mq',quantita:f.consumoPerMq!==undefined&&f.mani!==undefined&&f.unita!==undefined?m.superficieNettaMq*f.consumoPerMq*f.mani:undefined,datiMancanti:[...(f.consumoPerMq===undefined?['Consumo da scheda tecnica']:[]),...(f.mani===undefined?['Numero mani da definire']:[]),...(f.unita===undefined?['Unità consumo da definire']:[]),'Prezzo da listino/offerta']});
    return righe;
  });
}
/** Trasformazione della faccia, condivisa con le tavole e la costruzione 3D. */
export function puntoSuFacciaFinitura(m:Muro,faccia:FinituraFacciaMuro['faccia'],distanzaCm:number,spessoreAggiuntoCm=0):Punto {
  const l=Math.hypot(m.p2.x-m.p1.x,m.p2.y-m.p1.y)||1,dx=(m.p2.x-m.p1.x)/l,dy=(m.p2.y-m.p1.y)/l,segno=faccia==='sinistra'?1:-1,scarto=(m.spessore/2+spessoreAggiuntoCm)*segno;
  return {x:m.p1.x+dx*distanzaCm-dy*scarto,y:m.p1.y+dy*distanzaCm+dx*scarto};
}
/** Quantità già sostituite dalle scelte di dettaglio, da sottrarre alle righe
 * generiche del locale. Non modifica la finitura base né conta le due facce insieme. */
export function copertureFinitureLocali(superfici:readonly SuperficieFinituraProgetto[],stato:StatoSuperfici):{localeId:string;pavimentoMq:number;paretiMq:number;rivestimentoMq:number;soffittoMq:number}[] {
  if(!superfici.length)return stato.locali.map(l=>({localeId:l.id,pavimentoMq:0,paretiMq:0,rivestimentoMq:0,soffittoMq:0}));
  return stato.locali.map(l=>{
    const base:Pick<SuperficieFinituraProgetto,'nome'|'origine'|'strati'>={nome:l.nome,origine:l.origine,strati:[]};
    const pav:FinituraZona={...base,id:`base-pav-${l.id}`,tipo:'pavimento',quotaCm:0,poligono:l.contorno,localeId:l.id};
    const sof:FinituraZona={...base,id:`base-sof-${l.id}`,tipo:'soffitto',quotaCm:l.altezza,poligono:l.contorno,localeId:l.id};
    const pareti:FinituraFacciaMuro[]=[];
    for(let i=0;i<l.contorno.length;i++) {
      const a=l.contorno[i],b=l.contorno[(i+1)%l.contorno.length],lung=Math.hypot(b.x-a.x,b.y-a.y);if(lung<EPS)continue;
      for(const m of stato.muri.filter(m=>m.stato!=='da_demolire')) {
        const ml=Math.hypot(m.p2.x-m.p1.x,m.p2.y-m.p1.y);if(ml<EPS)continue;
        const dx=(m.p2.x-m.p1.x)/ml,dy=(m.p2.y-m.p1.y)/ml;
        if(Math.abs((b.x-a.x)/lung*dx+(b.y-a.y)/lung*dy)<.999)continue;
        const distanza=(p:Punto)=>(p.x-m.p1.x)*-dy+(p.y-m.p1.y)*dx;
        const da=distanza(a),db=distanza(b);
        if(Math.abs(Math.abs(da)-m.spessore/2)>2||Math.abs(da-db)>1)continue;
        const lungo=(p:Punto)=>(p.x-m.p1.x)*dx+(p.y-m.p1.y)*dy;
        const daCm=Math.max(0,Math.min(lungo(a),lungo(b))),aCm=Math.min(ml,Math.max(lungo(a),lungo(b)));
        if(aCm-daCm<EPS)continue;
        pareti.push({...base,id:`base-muro-${l.id}-${i}-${m.id}`,tipo:'parete',muroId:m.id,faccia:da>=0?'sinistra':'destra',daCm,aCm,quotaInferioreCm:0,quotaSuperioreCm:l.altezza});
      }
    }
    const copertura=(b:SuperficieFinituraProgetto)=>{
      const iniziale=misuraSuperficiFiniture([b],stato)[0].superficieNettaMq;
      const residua=misuraSuperficiFiniture([b,...superfici.filter(s=>stessoSupporto(b,s))],stato)[0].superficieNettaMq;
      return Math.max(0,iniziale-residua);
    };
    return{localeId:l.id,pavimentoMq:copertura(pav),soffittoMq:copertura(sof),paretiMq:pareti.reduce((q,p)=>q+copertura(p),0),rivestimentoMq:l.finiture?.rivestimento?pareti.reduce((q,p)=>q+copertura({...p,quotaSuperioreCm:Math.min(l.altezza,l.finiture!.rivestimento!.altezza)}),0):0};
  });
}

/** Proiezione in pianta delle sole porzioni nette rimaste sulla faccia. */
export function intervalliFacciaFinitura(regioni: readonly Punto[][]):[number,number][] {
 const intervalli=regioni.filter(r=>r.length>=3).map(r=>[Math.min(...r.map(p=>p.x)),Math.max(...r.map(p=>p.x))] as [number,number]).sort((a,b)=>a[0]-b[0]);
 const uniti:[number,number][]=[];
 for(const r of intervalli){const prima=uniti.at(-1);if(prima&&r[0]<=prima[1]+EPS)prima[1]=Math.max(prima[1],r[1]);else uniti.push([...r]);}
 return uniti;
}
