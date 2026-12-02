import { describe,expect,it } from 'vitest';
import { attivitaGuidaPresentePos,INTERVENTI_GUIDA_POS,nuoveAttivitaGuidatePos,schedeInterventoPos } from '@/lib/sicurezza/posAttivitaGuidate';
import { lavorazioneVuota } from '../../../supabase/functions/_shared/posModello';
import { SCHEDE_STANDARD_POS } from '../../../supabase/functions/_shared/posSchedeStandard';
describe('Scelta guidata delle attività POS',()=>{
 it('filtra un catalogo esistente senza inventare attività e mantiene la scelta completa',()=>{
  const ids=new Set(SCHEDE_STANDARD_POS.map(s=>s.id));
  for(const g of INTERVENTI_GUIDA_POS) for(const id of g.schede)expect(ids.has(id),id).toBe(true);
  expect(schedeInterventoPos('interni').some(s=>s.id==='demolizioni')).toBe(true);
  expect(schedeInterventoPos('impianti').some(s=>s.id==='scavi')).toBe(false);
  expect(schedeInterventoPos('tutti')).toEqual(SCHEDE_STANDARD_POS);
 });
 it('non aggiunge niente senza selezione o con un identificativo sconosciuto',()=>{
  expect(nuoveAttivitaGuidatePos([],[])).toEqual([]);expect(nuoveAttivitaGuidatePos([],['inventata','__proto__'])).toEqual([]);
 });
 it('aggiunge soltanto bozze esplicite con fonte standard, quesiti vuoti e verifiche non confermate',()=>{
  const prima=lavorazioneVuota('manuale');prima.titolo='Attività adattata';prima.verificata=true;
  const base=structuredClone(prima);let i=0;
  const aggiunte=nuoveAttivitaGuidatePos([prima],['demolizioni','demolizioni','elettrico'],()=>`id-${++i}`);
  expect(aggiunte.map(l=>l.id)).toEqual(['id-1','id-2']);
  expect(aggiunte.map(l=>l.fonti_scheda?.standard?.id)).toEqual(['demolizioni','elettrico']);
  expect(aggiunte.every(l=>!l.verificata&&!l.tecnica?.riesaminata&&l.fonti_scheda?.quesiti?.every(q=>q.risposta===''))).toBe(true);
  expect(prima).toEqual(base);
 });
 it('non duplica schede su ripetizione né sostituisce quelle adattate con fonte nota',()=>{
  const [prima]=nuoveAttivitaGuidatePos([],['scavi']);prima.titolo='Scavo sul retro da adattare';prima.descrizione='Descrizione del tecnico';
  expect(attivitaGuidaPresentePos([prima],'scavi')).toBe(true);
  expect(nuoveAttivitaGuidatePos([prima],['scavi'])).toEqual([]);
  expect(prima.descrizione).toBe('Descrizione del tecnico');
 });
 it('riconosce una scheda manuale dal titolo normalizzato senza fingere un collegamento documentale',()=>{
  const p=lavorazioneVuota('manuale');p.titolo='  Demolizioni E rimozioni  ';
  expect(attivitaGuidaPresentePos([p],'demolizioni')).toBe(true);expect(p.fonti_scheda).toBeUndefined();
 });
});
