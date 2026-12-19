export const lavoriLocale = {
  rimozione: "Rimozione pavimento esistente",
  scrostatura: "Demolizione rivestimenti esistenti",
  smontaggio: "Rimozione sanitari esistenti",
  smaltimento: "Trasporto e smaltimento delle finiture rimosse",
  idrico: "Revisione impianto idrico e scarichi",
  elettrico: "Revisione impianto elettrico",
  massetto: "Rifacimento massetto",
  impermeabilizzazione: "Impermeabilizzazione a pavimento",
  fornitura: "Fornitura pavimento",
  posa: "Posa pavimento",
  rivestimento: "Posa rivestimento pareti",
  installazione: "Installazione sanitari sostitutivi",
  pareti: "Tinteggiatura pareti",
  soffitto: "Tinteggiatura soffitto",
} as const;
export type CodiceLocale = keyof typeof lavoriLocale;
export type PacchettiLocali = Record<string,{voci:CodiceLocale[]; sfrido:number}>;
export const codiciLocale = Object.keys(lavoriLocale) as CodiceLocale[];
export const pacchetti: {nome:string; voci:CodiceLocale[]}[] = [
  {nome:"Bagno completo",voci:codiciLocale.filter(c=>c!=="pareti")},
  {nome:"Pavimenti",voci:["rimozione","smaltimento","fornitura","posa"]},
  {nome:"Sanitari",voci:["smontaggio","installazione"]},
  {nome:"Impianti",voci:["idrico","elettrico"]},
  {nome:"Tinteggiatura",voci:["pareti","soffitto"]},
  {nome:"Ristrutturazione",voci:["rimozione","smaltimento","massetto","fornitura","posa","pareti","soffitto","idrico","elettrico"]},
];

export function pacchettiValidi(x:unknown): x is PacchettiLocali {
  if (!x || typeof x!=="object" || Array.isArray(x)) return false;
  const righe=Object.entries(x);
  return righe.length<=5000 && righe.every(([id,p])=>/^[-\w:.]{1,175}$/.test(id) && id!=="__proto__" &&
    p && Array.isArray(p.voci) && p.voci.length>0 && p.voci.length<=codiciLocale.length &&
    p.voci.every((k:unknown)=>typeof k==="string" && Object.hasOwn(lavoriLocale,k)) && new Set(p.voci).size===p.voci.length &&
    Number.isFinite(p.sfrido) && p.sfrido>=0 && p.sfrido<=100);
}
