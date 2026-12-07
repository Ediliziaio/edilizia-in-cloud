import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DndContext } from '@dnd-kit/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Elenco } from '@/components/programmazione/ProgrammazioneGiornata';
import type { PersonaGiorno } from '@/lib/programmazione/giornata';

const person: PersonaGiorno = {id:'p',nome:'Luca',cognome:'Rossi',colore:null,mansione:null,operaio:true,ruolo:'operaio',squadraId:null,previstoOrderId:null,assenza:null};
function mount(modificabile=true) {
 const onScegli=vi.fn();
 render(<DndContext><Elenco modificabile={modificabile} persone={[person,{...person,id:'absent',nome:'Anna',assenza:'Ferie'}]} squadre={[]} mezzi={[{id:'m',nome:'Furgone aziendale',targa:'TEST',orderId:null},{id:'a',nome:'Trapano da cantiere',targa:null,orderId:null,attrezzatura:true}]} quanti={{persone:new Map([['p',1]]),mezzi:new Map([['m',2]])}} squadraDellaPersona={new Map()} scelto={null} onScegli={onScegli} trascinando={false} senzaDocumenti={new Set()} esterni={[{id:'e',nome:'Squadra esterna',colore:null,telefono:null}]}/></DndContext>);
 return onScegli;
}
afterEach(cleanup);
describe('Pannello risorse: categorie e ricerca trasversale',()=>{
 it('separa Persone e Mezzi senza perdere lo stato del filtro',()=>{
  mount();expect(screen.getByRole('button',{name:'Persone',exact:true})).toHaveAttribute('aria-pressed','true');
  expect(screen.getByRole('button',{name:/Luca Rossi 1 intervento/})).toBeVisible();expect(screen.getByText('Ferie')).toBeVisible();
  expect(screen.queryByRole('button',{name:/Furgone aziendale/})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Mezzi',exact:true}));
  expect(screen.getByRole('button',{name:'Mezzi',exact:true})).toHaveAttribute('aria-pressed','true');
  expect(screen.getByRole('button',{name:/Furgone aziendale TEST 2 interventi/})).toBeVisible();expect(screen.queryByRole('button',{name:/Luca Rossi/})).toBeNull();
  fireEvent.click(screen.getByRole('checkbox',{name:'Non ancora assegnati'}));expect(screen.queryByRole('button',{name:/Furgone aziendale/})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Persone',exact:true}));expect(screen.getByRole('checkbox',{name:'Non ancora assegnati'})).toBeChecked();expect(screen.queryByRole('button',{name:/Luca Rossi/})).toBeNull();
 });
 it('ricerca anche nei mezzi dalla categoria Persone e apre le attrezzature corrispondenti',()=>{
  mount();const search=screen.getByRole('textbox',{name:'Cerca persona, squadra o mezzo'});
  fireEvent.change(search,{target:{value:'Furgone'}});expect(screen.getByRole('button',{name:/Furgone aziendale/})).toBeVisible();expect(screen.queryByText('Nessuna risorsa trovata.')).toBeNull();
  fireEvent.change(search,{target:{value:'Trapano'}});expect(screen.getByRole('button',{name:'Trapano da cantiere'})).toBeVisible();
  fireEvent.change(search,{target:{value:''}});expect(screen.queryByRole('button',{name:/Furgone aziendale/})).toBeNull();expect(screen.getByRole('button',{name:/Luca Rossi/})).toBeVisible();
 });
 it('ricerca persone, assenze ed esterni anche dalla categoria Mezzi',()=>{
  mount();fireEvent.click(screen.getByRole('button',{name:'Mezzi',exact:true}));const search=screen.getByRole('textbox',{name:'Cerca persona, squadra o mezzo'});
  fireEvent.change(search,{target:{value:'Luca'}});expect(screen.getByRole('button',{name:/Luca Rossi/})).toBeVisible();
  fireEvent.change(search,{target:{value:'Anna'}});expect(screen.getByText('Ferie')).toBeVisible();
  fireEvent.change(search,{target:{value:'esterna'}});expect(screen.getByRole('button',{name:'Squadra esterna'})).toBeVisible();
 });
 it('permette consultazione per categoria in sola lettura ma impedisce selezione e assegnazione',()=>{
  const select=mount(false);const p=screen.getByRole('button',{name:/Luca Rossi/});expect(p).toHaveAttribute('aria-disabled','true');fireEvent.click(p);fireEvent.keyDown(p,{key:'Enter'});
  fireEvent.click(screen.getByRole('button',{name:'Mezzi',exact:true}));const m=screen.getByRole('button',{name:/Furgone aziendale/});expect(m).toHaveAttribute('aria-disabled','true');fireEvent.click(m);fireEvent.keyDown(m,{key:'Enter'});expect(select).not.toHaveBeenCalled();
 });
 it('conserva selezione da tastiera e segnala le assegnazioni senza promettere disponibilità',()=>{
  const select=mount();const p=screen.getByRole('button',{name:/Luca Rossi/});fireEvent.keyDown(p,{key:'Enter'});expect(select).toHaveBeenLastCalledWith({kind:'persona',id:'p',da:null});
  expect(within(p).getByText('1 intervento')).toHaveAttribute('title','Assegnazioni nel piano, non disponibilità verificata');expect(screen.queryByLabelText('Libero')).toBeNull();
 });
});
