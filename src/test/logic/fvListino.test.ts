import {it,expect} from "vitest";
import {tariffaOrariaFv,testoListino} from "../../../supabase/functions/_shared/fvListino";
import {prezziListinoFv} from "@/lib/fotovoltaico/prezziListino";
it("distingue ore, giornate, forfait e tariffe disattivate",()=>{
 expect(tariffaOrariaFv({unita:"h"})).toBe(true);
 expect(tariffaOrariaFv({unita:"h",unita_fatturazione:"gg"})).toBe(false);
 expect(tariffaOrariaFv({unita:"fisso"})).toBe(false);
 expect(tariffaOrariaFv({unita:"h",attiva:false})).toBe(false);
});
it("non perde testo o ripete il nome",()=>{
 expect(testoListino("Cavo","Solare")).toBe("Cavo — Solare");
 expect(testoListino("Cavo","Cavo solare")).toBe("Cavo solare");
});
it("allinea gli extra agli sconti del listino e rispetta la vendita salvata",()=>{
 const r={prezzo_base_vendita:null as null,prezzo_base_acquisto:100,prezzo_base_mode:"acquisto_markup",markup_tipo:"percentuale",markup_valore:25,sconto_fornitore_1:20,sconto_fornitore_2:10};
 expect(prezziListinoFv(r)).toEqual({prezzo:90,prezzo_acquisto:72});
 expect(prezziListinoFv({...r,prezzo_base_vendita:110}).prezzo).toBe(110);
});
import {posaDaListino} from "../../../supabase/functions/_shared/fvListino";
import {tipoServizioFv} from "@/lib/fotovoltaico/configurazioneValidation";
it("posa a misura salvabile senza trasformare i metri in ore",()=>{
 const posa=posaDaListino({nome:"Posa cavo",descrizione:null,unita:"ml",prezzo_costo:1,prezzo_vendita:2});
 expect(tipoServizioFv(posa.tipo)).toBe("altro");
 expect(posa.note_operative).toBe("Unità di misura: m");
 expect(posa.prezzo_vendita*40.25).toBe(80.5);
});
