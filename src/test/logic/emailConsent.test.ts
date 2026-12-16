import {it,expect} from "vitest";
import {mailConsent} from "../../../supabase/functions/_shared/mailConsent";
const db={from:()=>({select:()=>({eq:(_:string,id:string)=>({maybeSingle:async()=>({data:id==="unknown"?null:{enabled:id!=="off",background:id==="auto"}})})})})};
it("assenza, errore e disattivazione bloccano Silvio",async()=>{
 for(const id of [null,"unknown","off"])expect(await mailConsent(db,id)).toBe(false);
 expect(await mailConsent({from:()=>{throw Error()}},"auto")).toBe(false);
});
it("il consenso manuale non consente il lavoro automatico",async()=>{
 expect(await mailConsent(db,"manual")).toBe(true);
 expect(await mailConsent(db,"manual",true)).toBe(false);
 expect(await mailConsent(db,"auto",true)).toBe(true);
});
