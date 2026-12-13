import {useState} from 'react';
import {afterEach,describe,expect,it} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import QuoteLineEditor,{QuoteComputoLines,type EditableQuoteLine,type QuoteLineActions} from '@/components/quotes/dev/QuoteLineEditor';
import {chatLineIssue,emptyChatDocument,patchChatLine,type ChatDocument,type ChatLine} from '@/lib/preventivi/quoteChatDocument';
import {computoChatDocument,reconcileComputoDraft} from '@/lib/preventivi/wizardAiDraft';
import {readLocalQuoteSnapshot} from '@/lib/preventivi/localQuoteMemory';
import {localSnapshot} from './localPlanFixtures';
afterEach(cleanup);
function seed():ChatDocument{return {revision:0,title:'Bozza sintetica',lines:Array.from({length:8},(_,index):ChatLine=>{
 const original:ChatLine['original']={id:`work-${index+1}`,title:`Lavorazione ${index+1}`,description:'Dati sintetici',quantity:2,unit:'mq',quantityBasis:'Valore inserito dall’utente',referenceId:null};
 return {...original,original,reference:null,manual:true,included:true,draftIncluded:true,price:40};
})};}
function Harness({expanded}:{expanded:boolean}){
 const [document,setDocument]=useState(seed);
 const [saved,setSaved]=useState<ChatDocument|null>(null);
 const rows:EditableQuoteLine[]=document.lines.map(row=>({...row,issue:chatLineIssue(row),reference:''}));
 const actions:QuoteLineActions={onPatch:(id,{approved,...patch})=>setDocument(current=>patchChatLine(current,id,{...patch,...(approved===undefined?{}:{included:approved})})),onReset:()=>{}};
 const save=()=>{
  const rows=reconcileComputoDraft([],emptyChatDocument(),document,{companyId:'company',projectId:'project'},{},{allowIncomplete:true}).rows;
  const reopened=computoChatDocument(JSON.parse(JSON.stringify(rows)),document.title);
  const snapshot=localSnapshot();snapshot.document=reopened;snapshot.plan=null;snapshot.rectangle=null;snapshot.rooms=[];snapshot.selectedRoom=null;
  setSaved(readLocalQuoteSnapshot(JSON.parse(JSON.stringify(snapshot))).document);
 };
 return <>{expanded?<QuoteComputoLines document={document} original={seed()} rows={rows} changes={[]} {...actions}/>:<QuoteLineEditor rows={rows} {...actions}/>}
 <button onClick={save}>Salva prova locale</button><button disabled={!saved} onClick={()=>setDocument(saved!)}>Riapri prova locale</button>
 <output data-testid="line-state">{JSON.stringify(document.lines[7])}</output></>;
}
describe('Input manuali reali dello stesso editor usato dal dialog',()=>{
 it.each([false,true])('prezzo zero e vuoto distinti dopo salvataggio/riapertura (dettaglio espanso=%s)',expanded=>{
  render(<Harness expanded={expanded}/>);
  if(expanded)fireEvent.click(screen.getByRole('button',{name:/Lavorazione 8/}));
  fireEvent.change(screen.getByRole('spinbutton',{name:'Prezzo voce 8'}),{target:{value:'0'}});
  expect(screen.getByRole('spinbutton',{name:'Prezzo voce 8'})).toHaveValue(0);
  expect(JSON.parse(screen.getByTestId('line-state').textContent!)).toMatchObject({price:0,progressione_dati:{vendita:{stato:'confermato'}}});
  fireEvent.click(screen.getByRole('button',{name:'Salva prova locale'}));fireEvent.click(screen.getByRole('button',{name:'Riapri prova locale'}));
  expect(screen.getByRole('spinbutton',{name:'Prezzo voce 8'})).toHaveValue(0);
  fireEvent.change(screen.getByRole('spinbutton',{name:'Prezzo voce 8'}),{target:{value:''}});
  expect(screen.getByRole('spinbutton',{name:'Prezzo voce 8'})).toHaveValue(null);
  expect(JSON.parse(screen.getByTestId('line-state').textContent!)).toMatchObject({price:null,progressione_dati:{vendita:{stato:'da_definire'}}});
  fireEvent.click(screen.getByRole('button',{name:'Salva prova locale'}));fireEvent.click(screen.getByRole('button',{name:'Riapri prova locale'}));
  expect(screen.getByRole('spinbutton',{name:'Prezzo voce 8'})).toHaveValue(null);
 });
 it('quantità zero solo dopo input manuale esplicito, poi vuoto rimane null',()=>{
  render(<Harness expanded={false}/>);
  fireEvent.change(screen.getByRole('spinbutton',{name:'Quantità voce 8'}),{target:{value:'0'}});
  expect(screen.getByRole('spinbutton',{name:'Quantità voce 8'})).toHaveValue(0);
  expect(JSON.parse(screen.getByTestId('line-state').textContent!)).toMatchObject({quantity:0,progressione_dati:{quantita:{stato:'confermato'}}});
  fireEvent.click(screen.getByRole('button',{name:'Salva prova locale'}));fireEvent.click(screen.getByRole('button',{name:'Riapri prova locale'}));
  expect(screen.getByRole('spinbutton',{name:'Quantità voce 8'})).toHaveValue(0);
  fireEvent.change(screen.getByRole('spinbutton',{name:'Quantità voce 8'}),{target:{value:''}});
  expect(JSON.parse(screen.getByTestId('line-state').textContent!)).toMatchObject({quantity:null,progressione_dati:{quantita:{stato:'da_definire'}}});
 });
});
