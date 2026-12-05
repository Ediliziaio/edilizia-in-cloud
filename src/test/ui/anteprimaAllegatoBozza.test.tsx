import { cleanup,fireEvent,render,screen } from '@testing-library/react';
import { afterEach,expect,it,vi } from 'vitest';
import { QueryClient,QueryClientProvider } from '@tanstack/react-query';
import { AnteprimaAllegatoBozza } from '@/components/conversazioni/AnteprimaAllegatoBozza';
import { contestoBozza } from '@/lib/conversazioni/bozzaEmail';
afterEach(()=>{cleanup();vi.restoreAllMocks();});
it('apre il contenuto di un file locale senza upload e libera la risorsa alla chiusura',async()=>{const create=vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:local-demo');const revoke=vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});const file=new File(['Testo locale'],'allegato.txt',{type:'text/plain'});render(<QueryClientProvider client={new QueryClient()}><AnteprimaAllegatoBozza file={file}/></QueryClientProvider>);fireEvent.click(screen.getByRole('button',{name:'Apri allegato allegato.txt'}));expect(await screen.findByText('Testo locale')).toBeVisible();expect(create).toHaveBeenCalledWith(file);fireEvent.click(screen.getByRole('button',{name:'Chiudi'}));expect(revoke).toHaveBeenCalledWith('blob:local-demo');});
it('conserva gli a capo tra barra e popup anche se il vecchio HTML aveva spazi diversi',()=>{const context=contestoBozza({subject:'Prova',body:'Prima riga\n\nSeconda riga',bodyHtml:'<p>Prima riga</p><p>Seconda riga</p>'},{mode:'new'},[],'local');expect(context.initialBodyHtml).toBe('<p>Prima riga<br/><br/>Seconda riga</p>');expect(context.initialBody).toBe('Prima riga\n\nSeconda riga');});
