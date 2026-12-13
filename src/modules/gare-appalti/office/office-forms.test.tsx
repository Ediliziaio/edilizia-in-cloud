import{MemoryRouter}from'react-router-dom';
import{act}from'react';import{createRoot,type Root}from'react-dom/client';import{afterEach,beforeEach,expect,it,vi}from'vitest';import{OfficeForms}from'./OfficeForms';import type{GareDocument}from'../types';import type{OfficePlan,OfficeModel}from'./types';
const mock=vi.hoisted(()=>({local:vi.fn(),refresh:vi.fn(async()=>{}),canEdit:true,docs:[] as GareDocument[]}));vi.mock('../WorkspaceContext',()=>({useWorkspace:()=>({api:{local:mock.local,companyId:'company'},canEdit:mock.canEdit,data:{documents:mock.docs},refresh:mock.refresh,member:{user_id:'editor'}})}));Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
const fields=[{key:'ragione_sociale',label:'Ragione sociale',supported:true,required:true},{key:'cig',label:'CIG',supported:true,required:true}];const models=['A','B'].map(id=>({id,source_document_id:'source-'+id,name:'Modulo '+id,format:'docx_tokens',revision:id==='A'?3:7,fields,mapping:{},constraints:{}}))as OfficeModel[];const plan={participation:{id:'participation',tender_id:'tender'},subjects:[{id:'main',kind:'impresa',name:'Impresa principale',current:true},{id:'partner',kind:'partner',name:'Partner distinto',current:true}],models,latest_run:{result:{form_proposals:models.map(m=>({contract_id:m.id,warnings:[] as string[],proposals:[{field_key:'cig',value:'QA12345678',kind:'tender_source',title:'Istruzioni della gara',locator:'Sezione 1',citation:{document_id:'source',sha256:'a'.repeat(64),quote:'CIG della procedura: QA12345678',page:null as number|null,section:'Sezione 1'}}]}))}}}as unknown as OfficePlan;let root:Root|undefined;const storage=new Map<string,string>();
const button=(name:string)=>[...document.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent?.trim()===name)!;const generateButton=()=>button('Genera bozze da revisionare')||button('Salva bozze da completare');async function click(e:HTMLElement){await act(async()=>e.click());}async function until(test:()=>boolean){for(let n=0;n<100;n++){await act(async()=>{await new Promise(r=>setTimeout(r,10));});if(test())return;}expect(test()).toBe(true);}
function mount(url='/',initialPlan=plan){const el=document.createElement('div');document.body.append(el);root=createRoot(el);act(()=>root!.render(<MemoryRouter initialEntries={[url]}><OfficeForms plan={initialPlan}/></MemoryRouter>));}async function choosePartner(){const select=document.querySelector('select')!;await act(async()=>{select.value='partner';select.dispatchEvent(new Event('change',{bubbles:true}));});for(const e of document.querySelectorAll<HTMLInputElement>('input[type=checkbox]'))await click(e);await click(button('Continua con i dati dei moduli'));await until(()=>!!document.querySelector('input[aria-label="Ragione sociale"]'));}
beforeEach(()=>{storage.clear();vi.stubGlobal('localStorage',{getItem:(key:string)=>storage.get(key)||null,setItem:(key:string,value:string)=>storage.set(key,value),removeItem:(key:string)=>storage.delete(key)});mock.canEdit=true;mock.docs=[{id:'source',tender_id:'tender',category:'fonte',sha256:'a'.repeat(64)} as GareDocument];mock.local.mockReset();mock.local.mockImplementation(async(area:string,route:string,body:Record<string,unknown>)=>{if(area==='templates'&&route==='inspect')return models.find(m=>m.source_document_id===body.document_id);if(route==='suggest')return{proposals:[{field_key:'ragione_sociale',value:body.subject_id==='partner'?'Partner distinto':'Impresa principale',kind:'fact',title:'Dato del soggetto',locator:'Prova verificata',citation:null}]};if(route==='fill')return{document:{id:body.contract_id,name:'Bozza '+body.contract_id},contract_revision:Number(body.expected_revision)+1};if(area==='review')return{report:{reviewable:true,blockers:[]}};throw Error('Unexpected route');});});afterEach(()=>{act(()=>root?.unmount());root=undefined;document.body.replaceChildren();});
it('condivide solo i campi anagrafici dello stesso operatore e mantiene separati i CIG dei modelli',async()=>{mount();await choosePartner();expect(document.querySelectorAll('input[aria-label="Ragione sociale"]').length).toBe(1);expect(document.querySelectorAll('input[aria-label="CIG"]').length).toBe(2);expect(document.body.textContent).toContain('Partner distinto');expect(document.body.textContent).not.toContain('Dato confermato: Impresa principale');expect(mock.local.mock.calls.filter(c=>c[1]==='inspect').every(c=>c[2].subject_id==='partner')).toBe(true);});
it('ripristina i valori di lavoro dopo aver lasciato la vista e richiede di nuovo la conferma',async()=>{mount();await choosePartner();const e=document.querySelector<HTMLInputElement>('input[aria-label="Ragione sociale"]')!;await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(e,'Partner distinto verificato');e.dispatchEvent(new Event('input',{bubbles:true}));});act(()=>root!.unmount());root=undefined;document.body.replaceChildren();mount();expect(document.querySelector<HTMLInputElement>('input[aria-label="Ragione sociale"]')!.value).toBe('Partner distinto verificato');expect(generateButton().disabled).toBe(true);expect(document.body.textContent).toContain('Dati di lavoro ripristinati');});
it('genera con identità e citazioni del partner e conserva la prima bozza se il secondo modello fallisce',async()=>{mount();await choosePartner();for(const e of [...document.querySelectorAll<HTMLButtonElement>('button')].filter(b=>b.textContent==='Usa valore'))await click(e);const original=mock.local.getMockImplementation()!;mock.local.mockImplementation(async(area,route,body)=>{if(route==='fill'&&body.contract_id==='B')throw Error('Il secondo modello è stato aggiornato');return original(area,route,body);});const confirm=[...document.querySelectorAll('label')].find(l=>l.textContent?.includes('Ho verificato soggetto, valori'))!.querySelector('input')!;await click(confirm);await click(generateButton());await until(()=>!!document.querySelector('[role=alert]'));expect(document.body.textContent).toContain('Bozza A');const calls=mock.local.mock.calls.filter(c=>c[1]==='fill');expect(calls.length).toBe(2);expect(calls.map(c=>c[2].expected_revision)).toEqual([3,7]);expect(calls.every(c=>c[2].subject_id==='partner'&&c[2].values.ragione_sociale==='Partner distinto')).toBe(true);expect(calls[0][2].source_bindings.cig.citation.quote).toContain('QA12345678');expect(document.body.textContent).toContain('Il secondo modello è stato aggiornato');});
it('richiede una nuova conferma dopo la modifica della busta o della firma richiesta',async()=>{mount();await choosePartner();const confirm=()=>[...document.querySelectorAll('label')].find(l=>l.textContent?.includes('Ho verificato soggetto, valori'))!.querySelector('input')!;await click(confirm());expect(generateButton().disabled).toBe(false);const category=document.querySelector<HTMLSelectElement>('select[aria-label="Busta di Modulo A"]')!;await act(async()=>{category.value='tecnica';category.dispatchEvent(new Event('change',{bubbles:true}));});expect(generateButton().disabled).toBe(true);await click(confirm());await click([...document.querySelectorAll('label')].find(l=>l.textContent==='Firma richiesta dalle istruzioni')!.querySelector('input')!);expect(generateButton().disabled).toBe(true);});
it('una copia locale incompleta non impedisce di aprire i moduli correnti',()=>{storage.set('gare-office-forms:company:editor:participation',JSON.stringify({version:1,subjectId:'partner',chosen:['source-A'],forms:[{model:models[0]}],values:{}}));mount();expect(button('Continua con i dati dei moduli')).toBeTruthy();expect(document.body.textContent).not.toContain('Dati di lavoro ripristinati');});

it('riaprire la vista mostra le bozze già salvate dell’operatore senza rigenerarle',async()=>{mock.docs=[{id:'saved',participation_id:'participation',template_contract_id:'A',name:'Bozza del partner già salvata',generation_snapshot:{subject_snapshot:{id:'partner'}},unresolved_fields:0}as unknown as GareDocument,{id:'foreign',participation_id:'participation',template_contract_id:'A',name:'Bozza dell’impresa principale',generation_snapshot:{subject_snapshot:{id:'main'}}}as unknown as GareDocument];mount();await choosePartner();expect(document.body.textContent).toContain('Bozza del partner già salvata');expect(document.body.textContent).not.toContain('Bozza dell’impresa principale');expect(button('Apri bozza e revisione')).toBeTruthy();expect(mock.local.mock.calls.some(c=>c[1]==='fill')).toBe(false);});

it('la correzione riapre soltanto la bozza selezionata con il suo operatore, senza scrivere o sovrascrivere il lavoro comune',()=>{const old=JSON.stringify({version:1,subjectId:'main',chosen:[],forms:[],values:{}});storage.set('gare-office-forms:company:editor:participation',old);mock.docs=[{id:'correct',participation_id:'participation',template_contract_id:'A',name:'Modulo partner',category:'tecnica',signature_required:true,generation_snapshot:{subject_snapshot:{id:'partner'},mapping:{ragione_sociale:'Partner distinto',cig:'PARTNER456'}}}as unknown as GareDocument];mount('/?documenti_vista=ufficio&correggi_documento=correct');expect(document.querySelector<HTMLInputElement>('input[aria-label="Ragione sociale"]')!.value).toBe('Partner distinto');expect(document.querySelector<HTMLInputElement>('input[aria-label="CIG"]')!.value).toBe('PARTNER456');expect(document.querySelector<HTMLSelectElement>('select[aria-label="Operatore dei moduli"]')!.value).toBe('partner');expect(generateButton().disabled).toBe(true);expect(mock.local).not.toHaveBeenCalled();expect(storage.get('gare-office-forms:company:editor:participation')).toBe(old);});
it('un modello non più disponibile non apre la correzione con i dati di un altro operatore',()=>{mock.docs=[{id:'old',participation_id:'participation',template_contract_id:'missing-model',name:'Vecchio modulo partner',generation_snapshot:{subject_snapshot:{id:'partner'},mapping:{ragione_sociale:'Partner distinto'}}}as unknown as GareDocument];mount('/?documenti_vista=ufficio&correggi_documento=old');expect(document.querySelector('[role=alert]')?.textContent).toContain('non sono disponibili');expect(generateButton()).toBeUndefined();expect(mock.local).not.toHaveBeenCalled();});

it('riprende la selezione di operatore e modelli anche prima di raccogliere i campi', async () => {
 mount();
 const select = document.querySelector('select')!;
 await act(async () => {
  select.value = 'partner';
  select.dispatchEvent(new Event('change', { bubbles: true }));
 });
 await click(document.querySelector('input[type=checkbox]')!);
 act(() => root!.unmount());
 root = undefined;
 document.body.replaceChildren();
 mount();
 expect(document.querySelector('select')?.value).toBe('partner');
 expect(document.querySelector<HTMLInputElement>('input[type=checkbox]')?.checked).toBe(true);
 expect(mock.local).not.toHaveBeenCalled();
});

it('conserva il valore legato a una fonte superata e chiede di ricontrollarlo prima di generare', async () => {
 mount();
 await choosePartner();
 const link = [...document.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent === 'Usa valore' && b.closest('div')?.textContent.includes('QA12345678'));
 await click(link!);
 act(() => root!.unmount());
 root = undefined;
 document.body.replaceChildren();
 mock.docs = [...mock.docs, { ...mock.docs[0], id: 'updated', previous_id: 'source', sha256: 'b'.repeat(64) }];
 mount();
 expect(document.querySelector<HTMLInputElement>('input[aria-label="CIG"]')?.value).toBe('QA12345678');
 expect(document.querySelector('[role=alert]')?.textContent).toContain('atto sostituito');
 expect(generateButton().disabled).toBe(true);
 await click(button('Svuota e ricompila'));
 expect(document.querySelector<HTMLInputElement>('input[aria-label="CIG"]')?.value).toBe('');
 expect(mock.local.mock.calls.some(call => call[1] === 'fill')).toBe(false);
});

it('mostra subito le bozze salvate e conserva separata la compilazione di lavoro non generata',()=>{
 const original=JSON.stringify({version:1,subjectId:'main',chosen:['source-A'],forms:[{model:models[0],proposals:[],category:'amministrativa',signature:false}],values:{ragione_sociale:{value:'Valore di lavoro non generato'},A_cig:{value:'CIGDI PROVA'}}});
 storage.set('gare-office-forms:company:editor:participation',original);
 mock.docs=[{id:'saved-main',participation_id:'participation',template_contract_id:'A',name:'BOZZA_Modulo_salvato.docx',version:4,generation_snapshot:{subject_snapshot:{id:'main'},mapping:{ragione_sociale:'Impresa principale',cig:'SALVATO'}}}] as unknown as GareDocument[];
 mount();
 expect(document.querySelector('.ga-saved-forms')?.textContent).toContain('Modulo salvato');
 expect(document.querySelector<HTMLDetailsElement>('.ga-form-working')?.open).toBe(false);
 const href=document.querySelector<HTMLAnchorElement>('a[aria-label="Riprendi dati di Modulo salvato"]')?.getAttribute('href');
 expect(href).toContain('correggi_documento=saved-main');
 expect(mock.local).not.toHaveBeenCalled();
 expect(JSON.parse(storage.get('gare-office-forms:company:editor:participation')!).values.ragione_sociale.value).toBe('Valore di lavoro non generato');
});

it('il cambio operatore non trasferisce dati personali e ritrova il lavoro separato tornando al primo',async()=>{
 mount();await choosePartner();
 const input=document.querySelector<HTMLInputElement>('input[aria-label="Ragione sociale"]')!;
 await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'Dati privati del partner');input.dispatchEvent(new Event('input',{bubbles:true}));});
 await click(button('Scegli altri modelli'));
 const select=()=>document.querySelector<HTMLSelectElement>('select[aria-label="Operatore dei moduli"]')!;
 await act(async()=>{select().value='main';select().dispatchEvent(new Event('change',{bubbles:true}));});
 for(const checkbox of document.querySelectorAll<HTMLInputElement>('input[type=checkbox]'))if(!checkbox.checked)await click(checkbox);
 await click(button('Continua con i dati dei moduli'));
 await until(()=>!!document.querySelector('input[aria-label="Ragione sociale"]'));
 expect(document.querySelector<HTMLInputElement>('input[aria-label="Ragione sociale"]')!.value).toBe('');
 await click(button('Scegli altri modelli'));
 await act(async()=>{select().value='partner';select().dispatchEvent(new Event('change',{bubbles:true}));});
 if(button('Continua con i dati dei moduli'))await click(button('Continua con i dati dei moduli'));
 await until(()=>!!document.querySelector('input[aria-label="Ragione sociale"]'));
 expect(document.querySelector<HTMLInputElement>('input[aria-label="Ragione sociale"]')!.value).toBe('Dati privati del partner');
 expect(mock.local.mock.calls.some(c=>c[1]==='fill')).toBe(false);
});
it('ricaricare un modello aggiornato conserva busta e firma richiesta e richiede una nuova conferma',async()=>{
 mount();await choosePartner();
 const category=document.querySelector<HTMLSelectElement>('select[aria-label="Busta di Modulo A"]')!;
 await act(async()=>{category.value='tecnica';category.dispatchEvent(new Event('change',{bubbles:true}));});
 await click([...document.querySelectorAll('label')].find(l=>l.textContent==='Firma richiesta dalle istruzioni')!.querySelector('input')!);
 const updated={...models[0],revision:models[0].revision+1,fields:[...models[0].fields,{key:'nota',label:'Nuovo dato',supported:true,required:true}]};
 const nextPlan={...plan,models:[updated,models[1]]};
 const original=mock.local.getMockImplementation()!;
 mock.local.mockImplementation((area,operation,body)=>operation==='inspect'&&body.document_id==='source-A'?Promise.resolve(updated):original(area,operation,body));
 act(()=>root!.render(<MemoryRouter><OfficeForms plan={nextPlan}/></MemoryRouter>));
 await click(button('Ricarica campi aggiornati'));
 await until(()=>!!document.querySelector('input[aria-label="Nuovo dato"]'));
 expect(document.querySelector<HTMLSelectElement>('select[aria-label="Busta di Modulo A"]')!.value).toBe('tecnica');
 expect([...document.querySelectorAll('label')].find(l=>l.textContent==='Firma richiesta dalle istruzioni')!.querySelector('input')!.checked).toBe(true);
 expect(generateButton().disabled).toBe(true);
});
it('un operatore inesistente nel link non apre automaticamente il fascicolo di un’altra impresa',()=>{
 mount('/?operatore_moduli=foreign');
 expect(document.querySelector('[role=alert]')?.textContent).toContain('Operatore non disponibile');
 expect(button('Continua con i dati dei moduli')).toBeUndefined();
 expect(mock.local).not.toHaveBeenCalled();
});

it('dopo un salvataggio parziale riusa la revisione restituita per il modello già generato',async()=>{
 mount();await choosePartner();
 const original=mock.local.getMockImplementation()!;
 mock.local.mockImplementation(async(area,route,body)=>{
  if(route==='fill'&&body.contract_id==='B')throw Error('Errore transitorio sul secondo modello');
  return original(area,route,body);
 });
 const confirm=[...document.querySelectorAll('label')].find(l=>l.textContent?.includes('Ho verificato soggetto, valori'))!.querySelector('input')!;
 await click(confirm);await click(generateButton());
 await until(()=>!!document.querySelector('[role=alert]'));
 await click(generateButton());
 await until(()=>mock.local.mock.calls.filter(c=>c[1]==='fill').length===4);
 const calls=mock.local.mock.calls.filter(c=>c[1]==='fill');
 expect(calls.map(c=>[c[2].contract_id,c[2].expected_revision])).toEqual([['A',3],['B',7],['A',4],['B',7]]);
});
