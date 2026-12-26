import { useState } from 'react';
import { cleanup,fireEvent,render,screen } from '@testing-library/react';
import { afterEach,expect,it } from 'vitest';
import { OfficeFields } from './OfficeFields';

afterEach(cleanup);
const questions=Array.from({length:17},(_,i)=>({key:`q${i}`,label:`Dato ${i+1}`,required:true}));
function Form(){
 const [values,setValues]=useState<Record<string,{value:string}>>({});
 return <OfficeFields questions={questions} values={values} renderQuestion={q=><label key={q.key}>{q.label}<input aria-label={q.label} value={values[q.key]?.value||''} onChange={event=>setValues(old=>({...old,[q.key]:{value:event.target.value}}))}/></label>}/>;
}
it('chiede un dato per volta senza perdere i valori andando avanti e indietro',()=>{
 render(<Form/>);
 expect(screen.getAllByRole('textbox')).toHaveLength(2);
 fireEvent.change(screen.getByLabelText('Dato 1'),{target:{value:'Impresa di prova'}});
 fireEvent.click(screen.getByRole('button',{name:'Avanti'}));
 expect(screen.queryByLabelText('Dato 1')).not.toBeInTheDocument();
 expect(screen.getByLabelText('Dato 2')).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Indietro'}));
 expect(screen.getByLabelText('Dato 1')).toHaveValue('Impresa di prova');
 expect(screen.getByText('1 di 17 compilati · 16 obbligatori da completare')).toBeVisible();
});
it('trova direttamente un campo e distingue obbligatori vuoti da campi già compilati',()=>{
 render(<Form/>);
 fireEvent.change(screen.getByLabelText('Dato 1'),{target:{value:'Confermato'}});
 fireEvent.change(screen.getByLabelText('Cerca un campo del modello'),{target:{value:'Dato 17'}});
 expect(screen.getByLabelText('Dato 17')).toBeVisible();
 fireEvent.change(screen.getByLabelText('Cerca un campo del modello'),{target:{value:''}});
 fireEvent.change(screen.getByLabelText('Campi da mostrare'),{target:{value:'missing'}});
 expect(screen.queryByLabelText('Dato 1')).not.toBeInTheDocument();
 expect(screen.getByLabelText('Dato 2')).toBeVisible();
});
it('il dato aperto resta al suo posto anche quando si mostrano solo gli obbligatori vuoti',()=>{
 render(<Form/>);
 fireEvent.change(screen.getByLabelText('Campi da mostrare'),{target:{value:'missing'}});
 fireEvent.change(screen.getByLabelText('Dato 1'),{target:{value:'Prima lettera'}});
 expect(screen.getByLabelText('Dato 1')).toHaveValue('Prima lettera');
 fireEvent.click(screen.getByRole('button',{name:'Tutti insieme'}));
 expect(screen.getAllByRole('textbox')).toHaveLength(18);
});
