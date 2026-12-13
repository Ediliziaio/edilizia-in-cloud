import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { QuoteComputoLines } from "@/components/quotes/dev/QuoteLineEditor";
import { computoChatDocument, type NativeComputoRow } from "@/lib/preventivi/wizardAiDraft";
import { useState } from 'react';
import { chatLineIssue, patchChatLine, type ChatDocument } from '@/lib/preventivi/quoteChatDocument';
import { progressioneIniziale } from '@/lib/preventivi/progressioneVoce';
afterEach(cleanup);
it("mostra il titolo breve conservando testo completo, ricerca e modifica", () => {
  const title = "Sostituzione finestre\nSostituzione di finestre.";
  const row: NativeComputoRow = {id:"existing",company_id:"demo",progetto_id:"project",capitolo_nome:"Serramenti",descrizione:title,unita_misura:"cad",quantita:2,prezzo_unitario:300,costo_materiali:0,costo_manodopera:0,sconto_pct:0,importo:600,margine_eur:0,margine_pct:0,listino_voce_id:null,ordine:0};
  const document = computoChatDocument([row], "Bagno"); const patch = vi.fn();
  render(<QuoteComputoLines document={document} original={document} changes={[]} rows={[{id:row.id,title,description:title,quantity:2,price:300,unit:"cad",included:true,issue:null,reference:""}]} onPatch={patch} onReset={vi.fn()} />);
  expect(screen.getByText("Sostituzione finestre", {selector:"strong"})).toBeVisible();
  expect(screen.getByRole("button", {name:"Sostituzione finestre"})).toHaveAttribute("title", title);
  fireEvent.change(screen.getByRole("searchbox", {name:"Cerca nelle voci"}), {target:{value:"Sostituzione di finestre"}});
  expect(screen.getByText("Sostituzione finestre", {selector:"strong"})).toBeVisible();
  fireEvent.click(screen.getByRole("button", {name:"Sostituzione finestre"}));
  expect(screen.getByLabelText("Descrizione voce 1")).toHaveValue(title);
  expect(patch).not.toHaveBeenCalled();
});

const seed = (): ChatDocument => {
  const original: ChatDocument['lines'][number]['original'] = { id: 'one', title: 'Posa piastrelle', description: 'Descrizione estesa', quantity: 2, unit: 'mq', quantityBasis: 'Inserita', referenceId: null };
  return { revision: 0, title: 'Prova', lines: [{ ...original, original, price: 300, included: true, manual: true, reference: null }] };
};
function InlineHarness({ initial = seed(), detrazione = false }: { initial?: ChatDocument; detrazione?: boolean }) {
  const [document, setDocument] = useState(initial);
  return <QuoteComputoLines document={document} original={initial} changes={[]} metadata={{one:{codice:'',capitolo:'Pavimenti',detrazione}}}
    rows={document.lines.map(line => ({ ...line, issue: chatLineIssue(line), reference: '' }))}
    onReset={vi.fn()} onPatch={(id, {approved, ...patch}) => setDocument(doc => patchChatLine(doc, id, {...patch,...(approved === undefined ? {} : {included:approved})}))} />;
}
it('modifica quantità, unità e prezzo dalla riga chiusa e aggiorna l’importo senza duplicare i campi nel dettaglio', () => {
  render(<InlineHarness />);
  expect(screen.getByLabelText('Importo netto voce 1')).toHaveTextContent('600,00');
  fireEvent.change(screen.getByRole('spinbutton',{name:'Quantità voce 1'}),{target:{value:'3'}});
  fireEvent.change(screen.getByRole('spinbutton',{name:'Prezzo voce 1'}),{target:{value:'10.25'}});
  expect(screen.getByLabelText('Importo netto voce 1')).toHaveTextContent('30,75');
  fireEvent.click(screen.getByRole('button',{name:/^Posa piastrelle/}));
  expect(screen.getAllByLabelText('Quantità voce 1')).toHaveLength(1);
  expect(screen.getAllByLabelText('Unità voce 1')).toHaveLength(1);
  expect(screen.getAllByLabelText('Prezzo voce 1')).toHaveLength(1);
  expect(screen.getByLabelText('Descrizione voce 1')).toHaveValue('Descrizione estesa');
  const unit = screen.getByRole('textbox',{name:'Unità voce 1'});
  fireEvent.change(unit,{target:{value:'cad'}});fireEvent.blur(unit);
  expect(screen.getByRole('textbox',{name:'Unità voce 1'})).toHaveValue('cad');
  expect(screen.getByRole('spinbutton',{name:'Quantità voce 1'})).toHaveValue(null);
  expect(screen.getByRole('spinbutton',{name:'Prezzo voce 1'})).toHaveValue(null);
  expect(screen.getByLabelText('Importo netto voce 1')).toHaveTextContent('—');
});
it('distingue importo zero e prezzo mancante anche senza aprire il dettaglio', () => {
  render(<InlineHarness />);
  fireEvent.change(screen.getByRole('spinbutton',{name:'Prezzo voce 1'}),{target:{value:'0'}});
  expect(screen.getByLabelText('Importo netto voce 1')).toHaveTextContent('0,00');
  fireEvent.change(screen.getByRole('spinbutton',{name:'Prezzo voce 1'}),{target:{value:''}});
  expect(screen.getByLabelText('Importo netto voce 1')).toHaveTextContent('—');
});
it.each([
  ['a corpo', 'corpo', 'normale', 8, 400, false, '400,00'],
  ['omaggio', 'misura', 'omaggio', 8, 400, false, '0,00'],
  ['compreso', 'misura', 'compreso', 8, 400, false, '0,00'],
  ['detrazione', 'misura', 'normale', 8, 400, true, '-3.200,00'],
  ['percentuale', 'misura', 'normale', 25, 200, false, '50,00'],
] as const)('calcola correttamente l’importo della riga %s', (type, basePrezzo, trattamento, quantity, price, detrazione, expected) => {
  const initial = seed();
  initial.lines[0] = {...initial.lines[0], quantity, price, unit:type === 'percentuale' ? '%' : 'mq',
    progressione_dati:{...progressioneIniziale({quantita:quantity,vendita:price,basePrezzo}),trattamento}};
  render(<InlineHarness initial={initial} detrazione={detrazione} />);
  expect(screen.getByLabelText('Importo netto voce 1')).toHaveTextContent(expected);
});
