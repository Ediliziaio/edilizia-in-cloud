/**
 * Il contratto del preventivo come un foglio da scrivere (22/12/2026): titoli, grassetti ed elenchi si
 * vedono come usciranno, senza asterischi. I dati automatici (cliente, importi, azienda) sono pastiglie
 * col valore già dentro: azzurre quando il dato c'è, gialle quando manca.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useEditor, useEditorState, EditorContent, type JSONContent } from "@tiptap/react";
import { Node, nodeInputRule } from "@tiptap/core";
import { StarterKit } from "@tiptap/starter-kit";
import { Bold, Italic, List, ListOrdered, PenLine, Plus, Redo2, Trash2, Underline, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { CAMPO_CONTRATTO } from "@/lib/computo/testoContratto";
import { contrattoDaDoc, contrattoUniforme, docDaContratto } from "@/lib/computo/contrattoEditor";

const SPAZIO = "____________";
const LUNGO = 100000;
const chiaviIn = (testo: string) => [...testo.matchAll(CAMPO_CONTRATTO)].map(m => m[1]);

/** I dati che questo preventivo sa scrivere da solo. */
function useCampi(personali: { chiave: string; etichetta: string }[]) {
  const t = useT();
  return useMemo(() => [
    { gruppo: t("Cliente"), campi: [["cliente.nome_completo", t("Nome del cliente")], ["cliente.codice_fiscale", t("Codice fiscale")], ["cliente.partita_iva", t("Partita IVA")], ["cliente.indirizzo", t("Indirizzo del cliente")], ["cliente.telefono", t("Telefono del cliente")], ["cliente.email", t("Email del cliente")]] },
    { gruppo: t("Preventivo"), campi: [["preventivo.numero", t("Numero preventivo")], ["preventivo.data", t("Data preventivo")], ["cantiere.indirizzo", t("Indirizzo dei lavori")], ["preventivo.totale", t("Totale")], ["preventivo.imponibile", t("Imponibile")], ["preventivo.iva", t("IVA")], ["preventivo.piano_pagamenti", t("Piano dei pagamenti")]] },
    { gruppo: t("Azienda"), campi: [["azienda.ragione_sociale", t("Nome dell'azienda")], ["azienda.partita_iva", t("Partita IVA dell'azienda")], ["azienda.indirizzo", t("Indirizzo dell'azienda")], ["azienda.telefono", t("Telefono dell'azienda")], ["azienda.email", t("Email dell'azienda")], ["data.oggi", t("Data di oggi")]] },
    { gruppo: t("Campi personalizzati"), campi: personali.map(c => [`custom.${c.chiave}`, c.etichetta]) },
  ].filter(g => g.campi.length), [t, personali]);
}

const Campo = Node.create<{ leggi: (chiave: string) => { nome: string; valore: string } }>({
  name: "campo", inline: true, group: "inline", atom: true, selectable: true,
  addOptions: () => ({ leggi: chiave => ({ nome: chiave, valore: "" }) }),
  addAttributes: () => ({ chiave: { default: "", parseHTML: el => el.getAttribute("data-campo") ?? "", renderHTML: a => ({ "data-campo": a.chiave }) } }),
  parseHTML: () => [{ tag: "span[data-campo]" }],
  renderHTML({ node }) {
    const { nome, valore } = this.options.leggi(node.attrs.chiave);
    return ["span", { "data-campo": node.attrs.chiave, title: nome, contenteditable: "false",
      class: cn("cursor-pointer rounded px-1 py-0.5 [box-decoration-break:clone] [&.ProseMirror-selectednode]:ring-2", valore ? "bg-sky-100 text-sky-900 [&.ProseMirror-selectednode]:ring-sky-500" : "bg-allerta-100 text-allerta-900 [&.ProseMirror-selectednode]:ring-allerta-500") }, valore || nome];
  },
  renderText: ({ node }) => `{{${node.attrs.chiave}}}`,
  addInputRules() { return [nodeInputRule({ find: /\{\{\s*([a-zA-Z]\w*(?:\.[a-zA-Z]\w*)?)\s*\}\}$/, type: this.type, getAttributes: m => ({ chiave: m[1] }) })]; },
});

function Tasto({ nome, premuto, spento, onClick, children }: { nome: string; premuto?: boolean; spento?: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" aria-label={nome} title={nome} aria-pressed={premuto} disabled={spento} onMouseDown={e => e.preventDefault()} onClick={onClick}
    className={cn("inline-flex h-10 min-w-10 items-center justify-center rounded-md px-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 disabled:opacity-35 sm:h-8 sm:min-w-8", premuto ? "bg-orange-100 text-orange-900" : "text-slate-700 hover:bg-slate-100")}>{children}</button>;
}

const NESSUNO: { chiave: string; etichetta: string }[] = [];
export default function ComputoContrattoEditor({ testo, onChange, soloLettura = false, leggiValori, campiPersonali = NESSUNO }: {
  testo: string; onChange: (testo: string) => void; soloLettura?: boolean;
  /** Che cosa scriverà il PDF al posto di ogni campo. */
  leggiValori?: (chiavi: string[]) => Record<string, string>;
  campiPersonali?: { chiave: string; etichetta: string }[];
}) {
  const t = useT();
  const gruppi = useCampi(campiPersonali);
  const nomi = useMemo(() => new Map(gruppi.flatMap(g => g.campi) as [string, string][]), [gruppi]);
  const [menu, setMenu] = useState(false);
  const [lungo, setLungo] = useState(false);
  // Calcolati una volta all'apertura: il pop-up copre il preventivo, che nel frattempo non cambia.
  const [valori] = useState(() => leggiValori?.([...new Set([...nomi.keys(), ...chiaviIn(testo)])]) ?? {});
  const leggi = (chiave: string) => ({
    nome: nomi.get(chiave) ?? chiave.split(".").pop()!.replace(/_/g, " "),
    valore: valori[chiave] ?? leggiValori?.([chiave])[chiave] ?? "",
  });
  const scritto = useRef(contrattoUniforme(testo));
  const editor = useEditor({
    extensions: [StarterKit.configure({ code: false, codeBlock: false, blockquote: false, horizontalRule: false, strike: false, link: false, trailingNode: false, heading: { levels: [1, 2, 3] } }), Campo.configure({ leggi })],
    content: docDaContratto(testo), editable: !soloLettura,
    editorProps: { attributes: { role: "textbox", "aria-multiline": "true", "aria-label": t("Condizioni contrattuali"), ...(soloLettura ? { "aria-readonly": "true" } : {}),
      class: cn("min-h-full text-[15px] leading-7 text-slate-800 focus:outline-none",
        "[&_h1]:mb-2 [&_h1]:mt-8 [&_h1]:text-xl [&_h1]:font-bold [&_h1]:text-slate-950 [&_h2]:mb-1 [&_h2]:mt-5 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-slate-950 [&_h3]:mt-4 [&_h3]:font-semibold [&>*:first-child]:mt-0",
        "[&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6") } },
    onUpdate: ({ editor: e }) => {
      const nuovo = contrattoDaDoc(e.getJSON() as JSONContent);
      if (nuovo === scritto.current) return;
      setLungo(nuovo.length > LUNGO);
      if (nuovo.length > LUNGO) return;
      scritto.current = nuovo; onChange(nuovo);
    },
  });
  // Un testo arrivato da fuori («Riprendi quello dell'azienda») prende il posto di quello sul foglio.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const fuori = contrattoUniforme(testo);
    if (fuori === scritto.current) return;
    scritto.current = fuori; setLungo(false);
    editor.commands.setContent(docDaContratto(testo), { emitUpdate: false });
  }, [testo, editor]);

  const stato = useEditorState({ editor, selector: ({ editor: e }) => {
    if (!e) return null;
    const scelto = (e.state.selection as { node?: { type: { name: string }; attrs: Record<string, string> } }).node;
    const chiavi: string[] = [];
    e.state.doc.descendants(n => { if (n.type.name === "campo") chiavi.push(n.attrs.chiave); });
    return { h1: e.isActive("heading", { level: 1 }), h2: e.isActive("heading", { level: 2 }) || e.isActive("heading", { level: 3 }), b: e.isActive("bold"), i: e.isActive("italic"), u: e.isActive("underline"),
      punti: e.isActive("bulletList"), numeri: e.isActive("orderedList"), indietro: e.can().undo(), avanti: e.can().redo(), vuoto: e.isEmpty, campo: scelto?.type.name === "campo" ? scelto.attrs.chiave : null, chiavi: chiavi.join("|") };
  } });
  if (!editor || !stato) return <div className="flex-1 bg-slate-100" />;

  const usa = () => editor.chain().focus();
  const inserisci = (contenuto: JSONContent) => {
    setMenu(false);
    const { $from } = editor.state.selection, prima = $from.nodeBefore;
    const attaccato = !!prima && !/[\s(«"'’]$/.test(prima.isText ? prima.text! : "x");
    usa().insertContent(attaccato ? [{ type: "text", text: " " }, contenuto] : contenuto).run();
  };
  /** La pastiglia diventa testo normale, da correggere a mano. */
  const scriviAMano = () => {
    const { from } = editor.state.selection, nuovo = leggi(stato.campo!).valore.replace(/\s*\n\s*/g, " ") || SPAZIO;
    usa().insertContent({ type: "text", text: nuovo }).setTextSelection({ from, to: from + nuovo.length }).run();
  };
  const usati = [...new Set(stato.chiavi.split("|").filter(Boolean))];
  const mancano = usati.filter(k => !leggi(k).valore);
  const scelto = stato.campo ? leggi(stato.campo) : null;
  const titolo = stato.h1 || stato.h2;

  return <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-slate-100">
    {!soloLettura && <div role="toolbar" aria-label={t("Formattazione del testo")} className="flex flex-wrap items-center gap-x-1 gap-y-1 border-b bg-white px-2 py-1.5">
      <Tasto nome={t("Titolo grande")} premuto={stato.h1} onClick={() => usa().toggleHeading({ level: 1 }).run()}><span className="text-base font-bold">{t("Titolo grande")}</span></Tasto>
      <Tasto nome={t("Titolo")} premuto={stato.h2} onClick={() => usa().toggleHeading({ level: 2 }).run()}><span className="font-semibold">{t("Titolo")}</span></Tasto>
      <Tasto nome={t("Testo")} premuto={!titolo} onClick={() => usa().setParagraph().run()}>{t("Testo")}</Tasto>
      <span aria-hidden="true" className="mx-1 hidden h-5 w-px bg-slate-200 sm:block" />
      <Tasto nome={t("Grassetto")} premuto={stato.b && !titolo} spento={titolo} onClick={() => usa().toggleBold().run()}><Bold className="h-4 w-4" /></Tasto>
      <Tasto nome={t("Corsivo")} premuto={stato.i && !titolo} spento={titolo} onClick={() => usa().toggleItalic().run()}><Italic className="h-4 w-4" /></Tasto>
      <Tasto nome={t("Sottolineato")} premuto={stato.u && !titolo} spento={titolo} onClick={() => usa().toggleUnderline().run()}><Underline className="h-4 w-4" /></Tasto>
      <Tasto nome={t("Elenco puntato")} premuto={stato.punti} onClick={() => usa().toggleBulletList().run()}><List className="h-4 w-4" /></Tasto>
      <Tasto nome={t("Elenco numerato")} premuto={stato.numeri} onClick={() => usa().toggleOrderedList().run()}><ListOrdered className="h-4 w-4" /></Tasto>
      <span aria-hidden="true" className="mx-1 hidden h-5 w-px bg-slate-200 sm:block" />
      <Tasto nome={t("Annulla")} spento={!stato.indietro} onClick={() => usa().undo().run()}><Undo2 className="h-4 w-4" /></Tasto>
      <Tasto nome={t("Ripeti")} spento={!stato.avanti} onClick={() => usa().redo().run()}><Redo2 className="h-4 w-4" /></Tasto>
      <Popover open={menu} onOpenChange={setMenu} modal>
        <PopoverTrigger asChild><Button type="button" size="sm" variant="outline" className="h-10 sm:ml-auto sm:h-8"><Plus className="mr-1 h-4 w-4" />{t("Inserisci un dato")}</Button></PopoverTrigger>
        <PopoverContent align="end" collisionPadding={12} onCloseAutoFocus={e => { e.preventDefault(); editor.commands.focus(); }} className="max-h-[min(60dvh,28rem)] w-[min(92vw,26rem)] overflow-y-auto p-2">
          <button type="button" className="flex h-10 w-full items-center gap-2 rounded px-2 text-left text-sm hover:bg-slate-100 focus-visible:bg-slate-100 focus-visible:outline-none sm:h-9" onClick={() => inserisci({ type: "text", text: SPAZIO })}><PenLine className="h-4 w-4 text-slate-500" />{t("Spazio da riempire a penna")}</button>
          {gruppi.map(g => <div key={g.gruppo} role="group" aria-label={g.gruppo} className="mt-1 border-t pt-1">
            <p className="px-2 py-1 text-xs font-semibold text-slate-500">{g.gruppo}</p>
            {g.campi.map(([chiave, nome]) => { const { valore } = leggi(chiave); return <button key={chiave} type="button" onClick={() => inserisci({ type: "campo", attrs: { chiave } })} className="flex min-h-10 w-full items-center justify-between gap-3 rounded px-2 text-left text-sm hover:bg-slate-100 focus-visible:bg-slate-100 focus-visible:outline-none sm:min-h-8">
              <span className="shrink-0">{nome}</span><span className={cn("min-w-0 truncate text-xs", valore ? "text-slate-500" : "text-allerta-800")}>{valore || t("Manca")}</span></button>; })}
          </div>)}
        </PopoverContent>
      </Popover>
    </div>}
    <div aria-live="polite" className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-b bg-white px-3 py-1 text-xs text-slate-600 sm:min-h-10">
      {lungo ? <p className="font-medium text-red-700">{t("Il testo è troppo lungo: le ultime modifiche non sono salvate.")}</p>
        : scelto && !soloLettura ? <><p className="min-w-0 flex-1"><strong className="font-semibold text-slate-900">{scelto.nome}</strong> · {scelto.valore ? t("Si aggiorna da solo") : t("Manca nel preventivo: nel PDF resta vuoto")}</p>
          <span className="flex gap-1"><Button type="button" size="sm" variant="outline" className="h-9 sm:h-7" onClick={scriviAMano}><PenLine className="mr-1 h-3.5 w-3.5" />{t("Scrivi a mano")}</Button>
            <Button type="button" size="sm" variant="ghost" className="h-9 sm:h-7" onClick={() => usa().deleteSelection().run()}><Trash2 className="mr-1 h-3.5 w-3.5" />{t("Togli")}</Button></span></>
        : usati.length ? <p><span className="rounded bg-sky-100 px-1 text-sky-900">{t("In azzurro")}</span> {t("i dati che si compilano da soli.")}{!!mancano.length && <> <span className="rounded bg-allerta-100 px-1 text-allerta-900">{t("In giallo")}</span> {t("quelli che mancano: {elenco}.", { elenco: mancano.map(k => leggi(k).nome).join(", ") })}</>}</p>
        : <p>{t("Scrivi o incolla qui il testo del contratto.")}</p>}
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto sm:p-5" onMouseDown={e => { if (e.target === e.currentTarget && !soloLettura) { e.preventDefault(); editor.commands.focus("end"); } }}>
      <EditorContent editor={editor} className="mx-auto min-h-full max-w-[50rem] break-words bg-white px-5 py-6 sm:rounded sm:px-14 sm:py-12 sm:shadow-sm" />
    </div>
  </div>;
}
