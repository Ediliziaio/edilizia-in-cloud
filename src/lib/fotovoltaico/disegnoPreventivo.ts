import type { DisegnoCommercialeFv } from "../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { NOMI_FISSAGGIO, UID_FISSAGGI } from "./fissaggiTetto";

const RIGHE_INDUSTRIALI = {
  "fv-industriale-struttura": "Strutture e fissaggi fotovoltaico",
  "fv-industriale-inverter": "Inverter aggiuntivi · specifiche da confermare",
} as const;
/** Nel database le righe nate dal disegno hanno solo il nome: riaprendo il preventivo si riconoscono da lì. */
const UID_PER_NOME = new Map<string, string>([
  ...Object.entries(RIGHE_INDUSTRIALI).map(([uid, nome]) => [nome, uid] as const),
  ...Object.entries(NOMI_FISSAGGIO).map(([id, nome]) => [nome, UID_FISSAGGI + id] as const),
]);
export function riconosciRigheDisegno<T extends { uid: string; descrizione: string; listino_id: string | null }>(righe: T[], nomiRighe?: Record<string, string>): T[] {
  const perNome = new Map([...UID_PER_NOME, ...Object.entries(nomiRighe ?? {}).map(([uid, nome]) => [nome.trim(), uid] as const)]);
  const usati = new Set(righe.map((r) => r.uid));
  return righe.map((r) => {
    const uid = r.listino_id ? undefined : perNome.get(r.descrizione.trim());
    if (!uid || usati.has(uid)) return r;
    usati.add(uid);
    return { ...r, uid };
  });
}

/** I nomi cambiati a mano restano nel disegno: senza, riaprendo il preventivo quelle righe si aggiungerebbero di nuovo. */
export function conNomiRighe(piano: DisegnoCommercialeFv, righe: Array<{ uid?: string; descrizione: string }>): DisegnoCommercialeFv {
  const nomi = Object.fromEntries(righe.flatMap((r) => {
    const nome = r.descrizione.trim();
    return r.uid && nome && [...UID_PER_NOME.values()].includes(r.uid) && UID_PER_NOME.get(nome) !== r.uid ? [[r.uid, nome]] : [];
  }));
  if (JSON.stringify(nomi) === JSON.stringify(piano.nomiRighe ?? {})) return piano;
  const { nomiRighe: _prima, ...resto } = piano;
  return Object.keys(nomi).length ? { ...resto, nomiRighe: nomi } : resto;
}

/** Unica quantità: i moduli presenti nel disegno alimentano le righe native. */
export function datiDalDisegno(piano: DisegnoCommercialeFv, potenzaModuloW: number, extraOriginali?: Array<{uid?:string;listino_id:string|null;descrizione:string;quantita:number;prezzo_vendita:number;prezzo_acquisto:number|null}>) {
  if (!Number.isFinite(potenzaModuloW) || potenzaModuloW <= 0) throw new Error("Seleziona un pannello con potenza dichiarata.");
  const extra=extraOriginali?.filter(r=>!r.uid?.startsWith("fv-industriale-")),costi=piano.industriale?.costi;
  if(extra&&costi){
    if(costi.strutturaModulo>0)extra.push({uid:"fv-industriale-struttura",listino_id:null,descrizione:RIGHE_INDUSTRIALI["fv-industriale-struttura"],quantita:piano.pannelli.length,prezzo_vendita:costi.strutturaModulo,prezzo_acquisto:null});
    if(costi.inverterAggiuntivi>0)extra.push({uid:"fv-industriale-inverter",listino_id:null,descrizione:RIGHE_INDUSTRIALI["fv-industriale-inverter"],quantita:costi.inverterAggiuntivi,prezzo_vendita:costi.prezzoInverter,prezzo_acquisto:null});
  }
  return { ...(extra?{prodotti_extra:extra}:{}),
    layout_overlay: piano,
    numero_pannelli_scelti: piano.pannelli.length,
    potenza_kwp: Math.round(piano.pannelli.length * potenzaModuloW) / 1000,
  };
}
