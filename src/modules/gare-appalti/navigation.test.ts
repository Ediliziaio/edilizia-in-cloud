import { describe,expect,it } from 'vitest';
import { currentGareSection,gareRoot,sectionHref,isGarePage,gareMacroArea } from './navigation';
import { breadcrumbFor } from '@/hooks/useBreadcrumb';

describe('pagine e menu Gare e appalti',()=>{
 it('apre pagine dedicate e riconosce il loro contesto',()=>{
  expect(sectionHref('pipeline')).toBe(gareRoot);
  expect(sectionHref('ricerca')).toBe(gareRoot+'/cerca');
  expect(sectionHref('disponibili')).toBe(gareRoot+'/cerca?vista_ricerca=acquisite');
  expect(sectionHref('partecipazioni')).toBe(gareRoot);
  expect(sectionHref('concluse')).toBe(gareRoot+'/esiti');
  expect(currentGareSection(gareRoot+'/fascicolo')).toBe('fascicolo');
  expect(currentGareSection(gareRoot+'/lavorazione')).toBe('partecipazioni');
 });
 it('conserva filtri e accenti senza modificare l’URL di origine',()=>{
  const filters=new URLSearchParams({q:'edifici & scuole',territorio:'Emilia-Romagna',sezione:'vecchia'});
  const url=new URL(sectionHref('opportunita',filters),'http://localhost');
  expect(url.pathname).toBe(gareRoot+'/cerca');expect(url.searchParams.get('q')).toBe('edifici & scuole');
  expect(url.searchParams.get('vista_ricerca')).toBe('acquisite');
  expect(url.searchParams.get('territorio')).toBe('Emilia-Romagna');expect(url.searchParams.has('sezione')).toBe(false);expect(filters.get('sezione')).toBe('vecchia');
 });
 it('recupera i vecchi link di partecipazione con stato, ricerca e vista',()=>{
  const url=new URL(sectionHref('partecipazioni',{sezione:'partecipazioni',stato:'in_preparazione',vista:'elenco',responsabile:'Anna',q:'scuola'}),'http://localhost');
  expect(url.pathname).toBe(gareRoot);expect(url.searchParams.get('fase_opportunita')).toBe('in_preparazione');expect(url.searchParams.get('vista_opportunita')).toBe('elenco');expect(url.searchParams.get('responsabile')).toBe('Anna');expect(url.searchParams.get('q')).toBe('scuola');
 });
 it('mantiene il contesto delle gare e delle bozze annidate',()=>{
  expect(currentGareSection(gareRoot+'/partecipazioni/p/documenti/d')).toBe('partecipazioni');
  expect(currentGareSection(gareRoot+'/procedure/t')).toBe('ricerca');
  expect(currentGareSection(gareRoot+'','?sezione=scadenze')).toBe('scadenze');
  expect(currentGareSection(gareRoot,'?sezione=sconosciuta')).toBe('partecipazioni');
  expect(isGarePage(gareRoot+'/fascicolo')).toBe(true);expect(isGarePage(gareRoot+'/partecipazioni/p')).toBe(false);
 });
 it('tutte le pagine del menu mantengono il vincolo del pilota',()=>{
  expect(gareMacroArea.title).toBe('Gare e appalti');expect(gareMacroArea.items.map(item=>item.title)).toEqual(['Cerca gare','Le mie gare','Esiti e archivio','Scadenze','Fascicolo impresa']);
  expect(gareMacroArea.items.every(item=>item.garePilotOnly===true)).toBe(true);
 });
 it('indica Le mie gare nei documenti della gara e conserva i percorsi delle altre aree',()=>{
  const detail=breadcrumbFor(gareRoot+'/partecipazioni/p/documenti/d');
  expect(detail.area).toBe('Gare e appalti');expect(detail.page).toBe('Le mie gare');expect(detail.pageUrl).toBe(gareRoot);
  expect(breadcrumbFor('/azienda/ordini/ordine-1').page).toBe('Commesse');
  expect(breadcrumbFor('/azienda/documenti','?tipo=ddt').page).toBe('Bolle / DDT');
  expect(breadcrumbFor('/azienda/impostazioni/mio-profilo').area).toBe('Impostazioni');
 });
 it('recupera i link a fonti e disponibili senza creare altre pagine nel menu',()=>{
  expect(currentGareSection(gareRoot+'/fonti')).toBe('ricerca');
  expect(currentGareSection(gareRoot,'?sezione=opportunita')).toBe('ricerca');
  expect(sectionHref('fonti',{q:'scuola'})).toBe(gareRoot+'/cerca?q=scuola&vista_ricerca=fonti');
  expect(sectionHref('pipeline')).toBe(sectionHref('partecipazioni'));
  expect(new Set(gareMacroArea.items.map(item=>item.url)).size).toBe(5);
 });
 it('recupera filtri storici di gare nuove e chiuse nella loro area senza perdere la ricerca',()=>{
  const archived=new URL(sectionHref('partecipazioni',{stato:'ritirata',q:'scuola',vista:'pipeline'}),'http://localhost');
  expect(archived.pathname).toBe(gareRoot+'/esiti');expect(archived.searchParams.get('esito_archivio')).toBe('ritirata');expect(archived.searchParams.get('q')).toBe('scuola');expect(archived.searchParams.has('vista_opportunita')).toBe(false);
  const available=new URL(sectionHref('pipeline',{fase_opportunita:'nuove',q:'edile'}),'http://localhost');
  expect(available.pathname).toBe(gareRoot+'/cerca');expect(available.searchParams.get('vista_ricerca')).toBe('acquisite');expect(available.searchParams.get('q')).toBe('edile');
 });
});
