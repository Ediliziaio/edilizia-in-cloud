import { createContext } from 'react';
import type { ProgressioneVoce } from './progressioneVoce';

export type VoceProgressivaUi={id:string;nome:string;progressione?:ProgressioneVoce|null};
export type CampoDatoProgressivo='quantita'|'materiale'|'vendita'|'costo';
export type RichiestaDatoProgressivo={id:string;campo:CampoDatoProgressivo;seq:number};
export const ContestoProgressione=createContext<{voci:VoceProgressivaUi[];vediCosti:boolean;onListino?:(id:string)=>void;richiestaDato?:RichiestaDatoProgressivo|null;datoPuntato?:(seq:number)=>void}>({voci:[],vediCosti:false});
