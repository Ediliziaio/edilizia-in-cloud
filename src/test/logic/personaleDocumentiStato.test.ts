import {describe,it,expect} from "vitest";
import {calcStato} from "@/types/hrDocumenti";
import {statoDocumentoPersonale} from "@/lib/personale/statoDocumentoPersonale";
import {NUOVO_PROFILO_CONTRATTO} from "@/lib/personale/nuovoProfilo";
describe('Fascicolo senza conferme inventate',()=>{
 it('un nuovo profilo non riceve contratto, cittadinanza, ore o saldi presunti',()=>{expect(NUOVO_PROFILO_CONTRATTO.ccnl).toBeNull();expect(NUOVO_PROFILO_CONTRATTO.nazionalita).toBeNull();expect(NUOVO_PROFILO_CONTRATTO.ferie_residue).toBeNull();expect(NUOVO_PROFILO_CONTRATTO.ore_giornaliere).toBeNull();expect(NUOVO_PROFILO_CONTRATTO.giorni_lavorativi).toEqual([]);});
 it('una scadenza futura non copre il file mancante',()=>{expect(statoDocumentoPersonale({file_path:null,data_scadenza:'2099-12-31',alert_giorni_prima:30})?.label).toBe('File da caricare');});
 it('un valore nullo storico non dimostra che la scadenza sia non applicabile',()=>{expect(statoDocumentoPersonale({file_path:'azienda/persona/file.pdf',data_scadenza:null,alert_giorni_prima:30})?.label).toBe('Scadenza da verificare');});
 it('una data invalida non può risultare valida',()=>{expect(calcStato('2026-02-30',30)).toBe('da_verificare');expect(calcStato('data ignota',30)).toBe('da_verificare');});
});
