import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { Blob as NodeBlob } from 'node:buffer';
import { createStore } from 'idb-keyval';
import { readQuotePhotos, quotePhotoEvidence, type QuotePhotoAttachment } from '@/lib/preventivi/quotePhotoAttachments';
import { createWizardAiMemory } from '@/lib/preventivi/wizardAiMemory';
import { QuotePhotoGallery } from '@/components/quotes/dev/QuotePhotoGallery';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { localSnapshot } from './localPlanFixtures';
const photo = (): QuotePhotoAttachment => ({ id: 'a'.repeat(64), name: 'bagno.jpg', role: 'current', blob: new Blob(['jpeg'], { type: 'image/jpeg' }) });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe('foto del progetto', () => {
  it('valida limite, duplicati, ruolo e presenza originale', () => {
    expect(readQuotePhotos(undefined)).toEqual([]);
    expect(readQuotePhotos([photo()])).toHaveLength(1);
    expect(() => readQuotePhotos([photo(), photo()])).toThrow();
    expect(() => readQuotePhotos(Array.from({ length: 5 }, photo))).toThrow('Massimo 4');
    expect(() => readQuotePhotos([{ ...photo(), role: 'other' }])).toThrow();
    expect(() => readQuotePhotos([{ ...photo(), blob: null }])).toThrow();
  });
  it('distingue stato attuale, idea e disegno senza attribuire misure', () => {
    const evidence = quotePhotoEvidence([photo(), { ...photo(), role: 'desired' }, { ...photo(), role: 'drawing' }]);
    expect(evidence).toContain('Situazione attuale'); expect(evidence).toContain('Risultato desiderato'); expect(evidence).toContain('Disegno di riferimento');
    expect(evidence).toContain('Non inferire impianti nascosti'); expect(evidence).toContain('soltanto nel turno Analizza immagini');
  });
  it('mostra anteprima, cambia tipo e analizza soltanto con azione esplicita', async () => {
    const analyze = vi.fn(), role = vi.fn(), remove = vi.fn();
    render(<QuotePhotoGallery photos={[photo()]} disabled={false} persistent onRole={role} onRemove={remove} onAnalyze={analyze} />);
    await screen.findByRole('img', { name: 'bagno.jpg' }); expect(analyze).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'desired' } }); expect(role).toHaveBeenCalledWith('a'.repeat(64), 'desired');
    fireEvent.click(screen.getByRole('button', { name: 'Analizza immagini con Silvio' })); expect(analyze).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Rimuovi foto bagno.jpg' })); expect(remove).toHaveBeenCalledWith('a'.repeat(64));
  });
  it('riduce la galleria senza perdere i comandi e blocca modifiche durante l’analisi', () => {
    const analyze = vi.fn(), role = vi.fn(), remove = vi.fn();
    const { rerender } = render(<QuotePhotoGallery photos={[photo()]} disabled={false} persistent onRole={role} onRemove={remove} onAnalyze={analyze} />);
    fireEvent.click(screen.getByRole('button', { name: 'Nascondi foto e idee' }));
    expect(screen.getByRole('button', { name: 'Mostra foto e idee' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Analizza immagini con Silvio' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Mostra foto e idee' }));
    rerender(<QuotePhotoGallery photos={[photo()]} disabled persistent onRole={role} onRemove={remove} onAnalyze={analyze} />);
    expect(screen.getByRole('combobox')).toBeDisabled(); expect(screen.getByRole('button', { name: 'Rimuovi foto bagno.jpg' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Analizza immagini con Silvio' })).toBeDisabled();
    expect(analyze).not.toHaveBeenCalled();
  });
  it('agrandisce la foto senza analizzarla o cambiare il ruolo e ripristina il focus', async () => {
    const analyze = vi.fn(), role = vi.fn(), remove = vi.fn();
    render(<QuotePhotoGallery photos={[{ ...photo(), role: 'desired' }]} disabled={false} persistent onRole={role} onRemove={remove} onAnalyze={analyze} />);
    const trigger = screen.getByRole('button', { name: 'Ingrandisci foto bagno.jpg' }); trigger.focus(); fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: 'bagno.jpg' });
    expect(within(dialog).getByText('Risultato desiderato')).toBeVisible(); expect(within(dialog).getByRole('img', { name: 'bagno.jpg' })).toBeVisible();
    expect(analyze).not.toHaveBeenCalled(); expect(role).not.toHaveBeenCalled(); expect(remove).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chiudi' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });
  it('Escape chiude solo l’anteprima annidata, lasciando aperta la chat del preventivo', async () => {
    const parentChange = vi.fn();
    render(<Dialog open onOpenChange={parentChange}><DialogContent><DialogTitle>Silvio preventivo</DialogTitle><QuotePhotoGallery photos={[photo()]} disabled={false} persistent onRole={vi.fn()} onRemove={vi.fn()} onAnalyze={vi.fn()} /></DialogContent></Dialog>);
    fireEvent.click(screen.getByRole('button', { name: 'Ingrandisci foto bagno.jpg' }));
    const preview = await screen.findByRole('dialog', { name: 'bagno.jpg' });
    fireEvent.keyDown(preview, { key: 'Escape', code: 'Escape', bubbles: true });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'bagno.jpg' })).not.toBeInTheDocument());
    expect(screen.getByRole('dialog', { name: 'Silvio preventivo' })).toBeVisible();
    expect(parentChange).not.toHaveBeenCalledWith(false);
  });
  it('rimuovere l’ultima foto chiude l’anteprima e libera gli URL locali', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const create = vi.spyOn(URL, 'createObjectURL').mockImplementationOnce(() => 'blob:thumbnail-last').mockImplementationOnce(() => 'blob:preview-last');
    const props = { disabled: false, persistent: true, onRole: vi.fn(), onRemove: vi.fn(), onAnalyze: vi.fn() };
    try {
      const { rerender } = render(<QuotePhotoGallery {...props} photos={[photo()]} />);
      fireEvent.click(screen.getByRole('button', { name: 'Ingrandisci foto bagno.jpg' }));
      await screen.findByRole('dialog', { name: 'bagno.jpg' });
      expect(create).toHaveBeenCalledTimes(2);
      rerender(<QuotePhotoGallery {...props} photos={[]} />);
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(screen.queryByRole('region', { name: 'Foto e idee del progetto' })).not.toBeInTheDocument();
      expect(revoke).toHaveBeenCalledWith('blob:thumbnail-last'); expect(revoke).toHaveBeenCalledWith('blob:preview-last');
    } finally { create.mockRestore(); revoke.mockRestore(); }
  });
  it('aggiunge foto soltanto su richiesta e rispetta limite e operazione in corso', () => {
    const add = vi.fn(), props = { persistent: true, onRole: vi.fn(), onRemove: vi.fn(), onAnalyze: vi.fn(), onAdd: add };
    const { rerender } = render(<QuotePhotoGallery {...props} photos={[photo()]} disabled={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Aggiungi foto' })); expect(add).toHaveBeenCalledOnce();
    rerender(<QuotePhotoGallery {...props} photos={[photo()]} disabled />); expect(screen.getByRole('button', { name: 'Aggiungi foto' })).toBeDisabled();
    rerender(<QuotePhotoGallery {...props} photos={Array.from({ length: 4 }, (_, i) => ({ ...photo(), id: String(i).repeat(64) }))} disabled={false} />);
    expect(screen.getByRole('button', { name: 'Aggiungi foto' })).toBeDisabled(); expect(screen.getByRole('button', { name: 'Aggiungi foto' })).toHaveAttribute('title', expect.stringContaining('4 foto su 4'));
  });
  it('conserva ruolo e blob atomicamente con la chat e isola azienda', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory()); vi.stubGlobal('Blob', NodeBlob);
    const memory = createWizardAiMemory(createStore('photos-' + crypto.randomUUID(), 'drafts'));
    const scope = { ownerId: 'owner', companyId: 'demo', path: 'chat:test' }, snapshot = localSnapshot(); snapshot.plan = null; snapshot.rectangle = null; snapshot.rooms = []; snapshot.selectedRoom = null;
    const saved = await memory.save(scope, null, 'scope', { snapshot, blob: null, photoAttachments: [{ ...photo(), role: 'desired' }] }, {});
    const loaded = await memory.load(scope); expect(loaded?.photoAttachments?.[0].role).toBe('desired'); expect(await loaded?.photoAttachments?.[0].blob.text()).toBe('jpeg');
    expect(await memory.load({ ...scope, companyId: 'other' })).toBeNull();
    await expect(memory.save(scope, saved.revision, 'scope', { snapshot, blob: null, photoAttachments: [{ ...photo(), blob: null as unknown as Blob }] }, {})).rejects.toThrow();
    expect((await memory.load(scope))?.revision).toBe(saved.revision);
  });
});
