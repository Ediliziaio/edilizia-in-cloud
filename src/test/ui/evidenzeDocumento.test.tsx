import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {useState} from 'react';
vi.mock('@/components/orders/SupplierSelect',()=>({SupplierSelect:(): null=>null}));
vi.mock('@/components/warehouse/OrderSelectCombobox',()=>({OrderSelectCombobox:(): null=>null}));
vi.mock('@/components/documenti/QualitaDocumento',()=>({QualitaDocumento:(): null=>null}));
vi.mock('@/components/ddt/MemoriaCorrezioniBolla',()=>({MemoriaCorrezioniBolla:(): null=>null}));
const pdf = vi.hoisted(()=>({pagine:vi.fn(),citazione:vi.fn()}));
vi.mock('@/lib/ddt/dividiPdf',()=>({paginePdfComeImmagini:pdf.pagine}));
vi.mock('@/lib/ddt/citazionePdf',()=>({trovaCitazionePdf:pdf.citazione}));
import {FinestraBollaFotoRighe,VisoreBolla} from '@/components/ddt/FinestraBollaFotoRighe';
import type {DDTRigaNuova} from '@/hooks/useDDTRicezione';
import type {EvidenzaDocumento} from '@/lib/ddt/evidenzeLettura';
import {rigaBollaVuota} from '@/lib/ddt/righeBolla';
const files=[new File(['%PDF'],'due-pagine.pdf',{type:'application/pdf'})];
const fonte: EvidenzaDocumento={campo:'righe_merce.2.quantita',pagina:2,testo:'12 PZ',riquadro:[.1,.1,.3,.1]};
const raw={evidenze:[fonte],revisione:{rilettura:true,problemi:[{campo:fonte.campo,messaggio:'Controlla la quantità'}],proposte:[{campo:fonte.campo,prima:1,dopo:12,fonte}]}};
function Prova(){
 const [righe,setRighe]=useState<DDTRigaNuova[]>([{...rigaBollaVuota(1),descrizione:'Malta',quantita:1,ai_originale:{_indice_ocr:2}}]);
 return <FinestraBollaFotoRighe open onOpenChange={vi.fn()} files={files} companyId={null} testata={{numero:'A',data:'2026-11-30',supplierId:null,orderId:null,destinazione:'magazzino'}} letturaOriginale={raw} onTestataChange={vi.fn()} righe={righe} onRigheChange={setRighe}/>;
}
beforeEach(()=>{
 pdf.pagine.mockReset();pdf.citazione.mockReset();
 window.matchMedia=vi.fn().mockReturnValue({matches:true,addEventListener:vi.fn(),removeEventListener:vi.fn()});
 URL.createObjectURL=vi.fn(()=> 'blob:foto');URL.revokeObjectURL=vi.fn();
 pdf.pagine.mockResolvedValue(['data:p1','data:p2']);pdf.citazione.mockResolvedValue(null);
});
afterEach(cleanup);
it('il campo apre la pagina corretta anche se la riga ha cambiato posizione',async()=>{
 render(<Prova/>);
 await screen.findByAltText('Originale due-pagine.pdf, pagina 1');
 fireEvent.focus(screen.getByLabelText('Quantità riga 1'));
 expect(await screen.findByAltText('Originale due-pagine.pdf, pagina 2')).toBeInTheDocument();
 expect(screen.getByText('Fonte indicata dal lettore, da verificare',{exact:false})).toBeInTheDocument();
 expect(screen.getByText('“12 PZ”')).toBeInTheDocument();
 expect(pdf.citazione).toHaveBeenCalledWith(files[0],2,'12 PZ',expect.any(AbortSignal));
});
it('le proposte restano esplicite e non sostituiscono la modifica manuale',()=>{
 render(<Prova/>);
 const q=screen.getByLabelText('Quantità riga 1');expect(q).toHaveValue("1");
 fireEvent.change(q,{target:{value:'7'}});
 expect(screen.getByRole('button',{name:'Applica proposta'})).toBeDisabled();
 expect(q).toHaveValue("7");
});
it('una proposta confermata cambia la riga preservando il riferimento originale',()=>{
 render(<Prova/>);
 fireEvent.click(screen.getByRole('button',{name:'Applica proposta'}));
 expect(screen.getByLabelText('Quantità riga 1')).toHaveValue("12");
 expect(screen.getByRole('button',{name:'Applica proposta'})).toBeDisabled();
});
it('distingue il testo PDF trovato dalla posizione dichiarata dal modello',async()=>{
 pdf.citazione.mockResolvedValue([.1,.2,.3,.1]);
 render(<VisoreBolla files={files} evidenza={fonte}/>);
 await screen.findByText('Citazione trovata nel testo del PDF',{exact:false});
 const immagine=await screen.findByAltText('Originale due-pagine.pdf, pagina 2');
 Object.defineProperty(immagine,'naturalWidth',{value:1000});Object.defineProperty(immagine,'naturalHeight',{value:2000});
 fireEvent.load(immagine);
 const area=screen.getByTestId('area-fonte-documento');
 expect(area.querySelector('rect')).toHaveAttribute('y','400');
 expect(screen.queryByText('Il riquadro è indicativo.')).not.toBeInTheDocument();
});
it('senza coordinate non inventa un rettangolo e la pagina assente è segnalata',async()=>{
 render(<VisoreBolla files={files} evidenza={{...fonte,pagina:8,riquadro:undefined}}/>);
 await screen.findByText('La pagina indicata non è disponibile in questa anteprima. Apri l’originale per controllare.');
 expect(screen.queryByTestId('area-fonte-documento')).not.toBeInTheDocument();
 expect(pdf.citazione).not.toHaveBeenCalled();
});
it('una lettura PDF obsoleta non certifica la citazione successiva',async()=>{
 let completa!: (v: number[]|null)=>void;
 pdf.citazione.mockImplementationOnce(()=>new Promise(resolve=>{completa=resolve;}));
 const {rerender}=render(<VisoreBolla files={files} evidenza={fonte}/>);
 await waitFor(()=>expect(pdf.citazione).toHaveBeenCalled());
 rerender(<VisoreBolla files={files} evidenza={{...fonte,testo:'Altra citazione'}}/>);
 completa([.1,.2,.3,.1]);
 await screen.findByText('“Altra citazione”');
 await waitFor(()=>expect(pdf.citazione).toHaveBeenCalledTimes(2));
 expect(screen.queryByText('Citazione trovata nel testo del PDF',{exact:false})).not.toBeInTheDocument();
});

it('un PDF non rasterizzabile fra più file non attribuisce la fonte alla foto successiva', async()=>{
 pdf.pagine.mockRejectedValue(new Error('PDF protetto'));
 render(<VisoreBolla files={[files[0],new File(['foto'],'dopo.jpg',{type:'image/jpeg'})]} evidenza={fonte}/>);
 await screen.findByText('La pagina indicata non è disponibile in questa anteprima. Apri l’originale per controllare.');
 expect(screen.queryByAltText('Originale dopo.jpg, pagina 2')).not.toBeInTheDocument();
 expect(pdf.citazione).not.toHaveBeenCalled();
});
