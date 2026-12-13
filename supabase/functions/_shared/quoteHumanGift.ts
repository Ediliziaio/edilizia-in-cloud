import {catalogueUnit} from './quoteCatalogue.ts';
import {quoteTurnIsReadOnly} from './quoteScopeMemory.ts';
import {quoteMentionedRooms} from './quoteRoomMemory.ts';

type WorkLine={id:string;title:string;description?:string;unit:string;quantity:number|null;manual?:boolean;price?:number|null;supersededBy?:readonly string[]};
type Message={role:'user'|'assistant';text:string};
const normalize=(text:string)=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/m²/g,'m2').replace(/m³/g,'m3').replace(/([a-z])(\d)/g,'$1 $2').replace(/(\d)([a-z])/g,'$1 $2').replace(/\s+/g,' ').trim();
const operations:readonly [string,RegExp][]=[
 ['posa',/\b(?:posa|posatura|installazion\w*)\b/],['fornitura',/\bfornitur\w*\b/],
 ['massetto',/\bmassett\w*\b/],['rimozione',/\b(?:rimozion\w*|demolizion\w*)\b/],
 ['tinteggiatura',/\b(?:tinteggiatur\w*|pittur\w*)\b/],['rasatura',/\brasatur\w*\b/],
 ['scavo',/\bscav\w*\b/],['smaltimento',/\bsmaltiment\w*\b/],
 ['impermeabilizzazione',/\bimpermeabilizzazion\w*\b/],['pulizia',/\bpulizi\w*\b/],
];
const work=(text:string)=>operations.filter(([,pattern])=>pattern.test(normalize(text))).map(([key])=>key);
const objects:readonly [string,RegExp][]=[
 ['pavimento',/\bpaviment\w*\b/],['pareti',/\bparet[ei]\b|\brivestiment\w*\b/],
 ['soffitto',/\b(?:soffitt\w*|controsoffitt\w*)\b/],['battiscopa',/\b(?:battiscop\w*|zoccolin\w*)\b/],
 ['serramenti',/\b(?:serrament\w*|infiss\w*|finestr\w*)\b/],['porte',/\b(?:port[ae]|porton\w*)\b/],
 ['copertura',/\b(?:tett[oi]|copertur\w*|tegol\w*)\b/],['tubazioni',/\b(?:tubazion\w*|tub[oi])\b/],
 ['sanitari',/\b(?:sanitar\w*|lavab\w*|bidet|docci\w*|wc)\b/],
];
const materials:readonly [string,RegExp][]=[
 ['ceramica',/\b(?:gres|ceramic\w*|piastrell\w*)\b/],['legno',/\b(?:legno|parquet|laminat\w*)\b/],
 ['pietra',/\b(?:pietr\w*|marmo|granito)\b/],['cemento',/\b(?:cement\w*|calcestruzz\w*)\b/],
 ['cartongesso',/\bcartongess\w*\b/],['resina',/\bresin\w*\b/],
];
const labels=(text:string,patterns:readonly [string,RegExp][])=>patterns.filter(([,pattern])=>pattern.test(text)).map(([key])=>key);
const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every(value=>b.includes(value));
/** Excluded work is context, never part of the positive object/location. */
const positiveScope=(text:string)=>normalize(text).split(/[;.!\n,]/).filter(part=>!/\b(?:esclus\w*|non compres\w*)\b/.test(part)).map(part=>part.split(/\bsenza\b/)[0]).join(' ');
function sameHumanScope(clause:string,line:WorkLine):boolean{
 const target=positiveScope(`${line.title}. ${line.description ?? ''}`);
 const wantedObjects=labels(clause,objects),actualObjects=labels(target,objects);
 if(!same(wantedObjects,actualObjects))return false;
 const wantedMaterials=labels(clause,materials),actualMaterials=labels(target,materials);
 if(wantedMaterials.length&&!same(wantedMaterials,actualMaterials))return false;
 // An operation and two matching numbers alone do not identify an object.
 if(!wantedObjects.length&&!wantedMaterials.length)return false;
 return same(quoteMentionedRooms(clause),quoteMentionedRooms(target));
}
const historical=(text:string)=>/\b(?:precedent\w*|passato|storic\w*|vecchi\w*|scors\w*)\b|\bl'altra volta\b/.test(text);
const salePending=(text:string)=>/\b(?:prezz\w*|vendita|importo|lasci\w*|rest\w*|riman\w*|mantien\w*)\b.{0,45}\b(?:da definire|da prezzare|da completare|in attesa|non definit\w*)\b/.test(text);
const authorizationDenied=(text:string)=>/\b(?:non|nessun\w*)\b.{0,70}\b(?:autorizz\w*|approv\w*|consent\w*|conferm(?:o|iamo|ato|ata|ati|ate|are))\b/.test(text);
/** Only a current, affirmative human instruction can authorize a gift. Neither
 * model prose, OCR, catalogue text nor a numeric zero in an AI proposal does.
 * Ambiguous/bundled work and existing manual prices fail closed. */
export function humanGiftMandates(lines:readonly WorkLine[],messages:readonly Message[]):Map<string,string>{
 const latest=messages.at(-1);
 const gifts=new Map<string,string>();
 if(latest?.role!=='user'||quoteTurnIsReadOnly(latest.text)||latest.text.length>3000)return gifts;
 const message=normalize(latest.text);
 const clauses=latest.text.split(/[;\n]|(?<!\d)[.!](?=\s|$)/);
 // A later explicit revocation governs the whole turn, not just its sentence.
 if(authorizationDenied(message)||historical(message)||/\bsolo un esempio\b/.test(message)||clauses.some(part=>!work(part).length&&salePending(normalize(part))))return gifts;
 for(const rawClause of clauses){
  const clause=normalize(rawClause);
  if(!/\b(?:omaggio|gratuit[oaie])\b|\bin regalo\b/.test(clause))continue;
  if(historical(clause))continue;
  if(/\b(?:senza\s+(?:autorizzazion\w*|approvazion\w*|conferma)|da\s+(?:autorizzare|approvare|confermare))\b/.test(clause))continue;
  if(salePending(clause))continue;
  if(/\b(?:attend\w*|aspett\w*|in attesa)\b.{0,30}\b(?:autorizzazion\w*|conferm\w*|approvazion\w*)\b/.test(clause))continue;
  if(/^(?:\s*)(?:spiega|mostra|illustra|riepiloga|confronta|dimmi|supponi|immagina|perche|come mai)\b|\b(?:hai detto|ha detto|dice|secondo|citazione)\b/.test(clause))continue;
  if(/[?]|\b(?:forse|ipotesi|ipotetic\w*|potremmo|potrebbe|vorrei|valutiamo|se)\b/.test(clause))continue;
  if(/\b(?:non|senza|nessun\w*|evita)\b.{0,35}\b(?:omaggio|gratuit\w*|regalo)|\b(?:omaggio|gratuit\w*)\b.{0,25}\bnon(?:\s+(?:e|sono|sia))?(?:\s+ancora)?\s+confermat/.test(clause))continue;
  if(/\b(?:fornitor\w*|listino|prezzario|cost[oi])\b/.test(clause))continue;
  if(/\b(?:prezzo|importo)\s*(?:unitario\s*)?(?:di\s*)?([1-9]\d*(?:[.,]\d+)?)/.test(clause))continue;
  const authorized=work(clause);
  if(!authorized.length)continue;
  const declared=[...clause.matchAll(/\b(\d+(?:[.,]\d+)?)\s*(mq|m\s*2|mc|m\s*3|ml|cad|pz|kg|h|m)\b/g)];
  const matching=lines.filter(line=>{
   if(line.supersededBy?.length || line.manual && line.price!=null && line.price!==0)return false;
   const scope=work(line.title);
   if(!scope.length || scope.some(operation=>!authorized.includes(operation)))return false;
   if(!sameHumanScope(clause,line))return false;
   const measures=declared.filter(match=>catalogueUnit(match[2].replace(/\s/g,''))===catalogueUnit(line.unit));
   if(declared.length && !measures.length)return false;
   return line.quantity===null || !measures.length || measures.every(match=>Math.abs(Number(match[1].replace(',','.'))-line.quantity!)<.000001);
  });
  if(matching.length===1)gifts.set(matching[0].id,rawClause.trim().slice(0,600));
 }
 return gifts;
}
