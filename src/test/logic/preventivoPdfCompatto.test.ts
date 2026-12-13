// @vitest-environment node
import {describe,it,expect} from 'vitest';import{readFileSync}from'node:fs';import{leggiPreventivoPdf}from '../../../supabase/functions/_shared/computoPreventivoPdf';
const pages=JSON.parse(readFileSync(new URL('../fixtures/preventivi-pdf/lavori-edili.pdf.json',import.meta.url),'utf8'));
describe('Preventivo pubblico, lettura senza AI',()=>{
 it('legge un secondo formato, terrazzo, senza correggere le unità della fonte',()=>{const r=leggiPreventivoPdf(JSON.parse(readFileSync(new URL('../fixtures/preventivi-pdf/terrazzo.pdf.json',import.meta.url),'utf8')));expect(r?.voci).toHaveLength(7);expect(r?.totale_dichiarato).toBe(7200);expect(r?.voci[6].unita_misura).toBe('mc');expect(r?.voci[2].descrizione).toMatch(/^Creazione del nuovo massetto/);expect(r?.voci[2].descrizione).not.toContain('Noli e Trasporti');});
 it('riconosce tutte le 7 righe e il netto 5292 senza duplicare IVA e riepiloghi',()=>{const r=leggiPreventivoPdf(pages);expect(r?.voci).toHaveLength(7);expect(r?.voci.map(v=>v.prezzo_unitario)).toEqual([350,35,58,26,12,280,32]);expect(r?.totale_dichiarato).toBe(5292);expect(r?.voci[0].descrizione).toBe('Allestimento cantiere, protezioni e apprestamenti di sicurezza');expect(r?.voci[6].descrizione).toBe('Assistenza muraria agli impianti elettrico e idraulico');});
 it('non restituisce una lista parziale se una cella non si legge',()=>{const missing=structuredClone(pages);missing[0].items=missing[0].items.filter((i:{text:string})=>i.text!=='58,00');expect(leggiPreventivoPdf(missing)).toBeNull();});
 it('non certifica un totale che non torna',()=>{const changed=structuredClone(pages);for(const pg of changed)for(const i of pg.items)if(i.text.includes('5.292'))i.text='5.293,00';expect(leggiPreventivoPdf(changed)).toBeNull();});
});
