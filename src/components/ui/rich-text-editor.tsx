import { UniformSelect } from "@/components/ui/uniform-select";
/**
 * RichTextEditor — editor WYSIWYG basato su TipTap.
 *
 * Toolbar:
 *  - Grassetto / Corsivo / Sottolineato / Barrato
 *  - Dimensione testo (8/10/12/14/16/18/24pt)
 *  - Font family (Sans / Serif / Mono)
 *  - Allineamento (Left / Center / Right / Justify)
 *  - Lista puntata / numerata
 *  - Link
 *  - Reset formattazione
 *
 * Output: HTML stringa (es. `<p style="font-size: 14pt"><strong>...</strong></p>`).
 * Per il PDF: `htmlToPdfNodes` in src/components/serramenti/SerramentoPDF.tsx
 * mappa i tag base ai Text di @react-pdf/renderer.
 *
 * Sicurezza: l'HTML viene sanitizzato in input via DOMPurify (vedi onUpdate).
 * Nessuno script/style/iframe può passare attraverso.
 */
import { StudioWriting } from "./studioWriting";
import { useContext, useEffect, useState, useRef, forwardRef, useImperativeHandle } from "react";
import DOMPurify from "dompurify";
import { useEditor, useEditorState, EditorContent, type Editor } from "@tiptap/react";
import { Extension, Node } from '@tiptap/core';
import { StarterKit } from "@tiptap/starter-kit";
import { Underline } from "@tiptap/extension-underline";
// In TipTap 3.x i sub-pacchetti @tiptap/extension-color e @tiptap/extension-font-family
// sono solo re-export da @tiptap/extension-text-style — consolidare gli import qui
// evita problemi di risoluzione default-export sul bundle cache di Vite.
import { TextStyle, FontSize, FontFamily, Color } from "@tiptap/extension-text-style";
import { TextAlign } from "@tiptap/extension-text-align";
import { Link } from "@tiptap/extension-link";
import {
  Bold, Italic, Underline as UnderlineIcon, Strikethrough,
  AlignLeft, AlignCenter, AlignRight, AlignJustify,
  List, ListOrdered, Link as LinkIcon, Eraser, Type, Palette,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Popover, PopoverContent, PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from "@/components/ui/tooltip";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface RichTextEditorProps {
  /** Valore HTML iniziale. */
  value: string | null | undefined;
  /** Callback con HTML sanitizzato. */
  onChange: (html: string) => void;
  placeholder?: string;
  /** Altezza minima editor in px (default 120). */
  minHeight?: number;
  /** Classe aggiuntiva per il container. */
  className?: string;
  /** Modalità readonly (anteprima). */
  readOnly?: boolean;
  documentMode?: boolean;
  /** Mostra i campi {{…}} come etichette leggibili (22/12/2026). Nel testo salvato restano `{{…}}`. */
  campi?: (tag: string) => string;
  /** Niente scelta di dimensione e carattere: il documento li decide da solo, uguali per tutti. */
  senzaFont?: boolean;
}

/** API imperativa esposta via ref (per inserire variabili al cursore, ecc.). */
export interface RichTextEditorHandle {
  /** Inserisce testo/HTML nel punto del cursore. */
  insertContent: (text: string) => void;
  /** Mette il focus sull'editor. */
  focus: () => void;
}

const FONT_SIZES = [
  { value: "8pt",  label: "8pt — Piccolissimo" },
  { value: "9pt", label: "9pt — Nota" },
  { value: "10pt", label: "10pt — Piccolo (condizioni)" },
  { value: "11pt", label: "11pt — Normale" },
  { value: "12pt", label: "12pt — Leggermente più grande" },
  { value: "14pt", label: "14pt — Grande" },
  { value: "18pt", label: "18pt — Titolo" },
  { value: "24pt", label: "24pt — Titolo grande" },
];

const DocumentSpacing = Extension.create({
  name: 'documentSpacing',
  addGlobalAttributes() { return [{ types: ['paragraph','heading'], attributes: {
    lineHeight: { default:null, parseHTML:el=>el.style.lineHeight||null, renderHTML:a=>a.lineHeight?{style:`line-height:${a.lineHeight}`} : {} },
    spaceAfter: { default:null, parseHTML:el=>el.style.marginBottom||null, renderHTML:a=>a.spaceAfter?{style:`margin-bottom:${a.spaceAfter}`} : {} },
  }}]; },
});
const MergeField = Node.create<{ etichetta: ((tag: string) => string) | null }>({
  addOptions() { return { etichetta: null }; },
  addNodeView() {
    const etichetta = this.options.etichetta;
    if (!etichetta) return null;
    return ({ node }) => {
      const dom = document.createElement('span');
      const tag = String(node.attrs.value);
      dom.textContent = etichetta(tag);
      dom.title = tag;
      dom.contentEditable = 'false';
      dom.className = tag.includes('contratto.')
        ? 'rounded bg-amber-100 px-1 text-amber-900 ring-1 ring-amber-300' : 'rounded bg-sky-50 px-1 text-sky-800 ring-1 ring-sky-200';
      return { dom };
    };
  },
  name:'mergeField', inline:true, group:'inline', atom:true, selectable:true,
  addAttributes() { return { value:{default:'',parseHTML:el=>el.getAttribute('data-merge-field')??el.textContent} }; },
  parseHTML() { return [{tag:'span[data-merge-field]'}]; },
  renderHTML({node}) { return ['span', {'data-merge-field':node.attrs.value,contenteditable:'false',class:'rounded bg-sky-50 px-1 text-sky-800'},node.attrs.value]; },
  renderText({node}) { return node.attrs.value; },
});
function protectFields(html: string): string {
  const doc=new DOMParser().parseFromString(sanitize(html),'text/html');
  const texts:Text[]=[];
  const walker=doc.createTreeWalker(doc.body,4);
  while(walker.nextNode()) if(!(walker.currentNode.parentElement?.closest('[data-merge-field]'))) texts.push(walker.currentNode as Text);
  for(const text of texts) {
    const value=text.textContent??''; const re=/\{\{\s*[a-zA-Z_][\w.]*\s*\}\}/g;
    if(!re.test(value)) continue;
    re.lastIndex=0; const fragment=doc.createDocumentFragment(); let pos=0; let m:RegExpExecArray|null;
    while((m=re.exec(value))) { fragment.append(doc.createTextNode(value.slice(pos,m.index)));const span=doc.createElement('span');span.setAttribute('data-merge-field',m[0]);span.textContent=m[0];fragment.append(span);pos=re.lastIndex; }
    fragment.append(doc.createTextNode(value.slice(pos)));text.replaceWith(fragment);
  }
  return doc.body.innerHTML;
}

/** Nel testo salvato il campo è solo `{{…}}`: l'etichetta serve a chi scrive, non a chi compone il documento. */
const campiInTesto = (html: string): string => html.replace(/<span[^>]*data-merge-field="([^"]*)"[^>]*>[^<]*<\/span>/g, '$1');

const FONT_FAMILIES = [
  { value: "Inter, system-ui, sans-serif",       label: "Sans (predefinito)" },
  { value: "Georgia, 'Times New Roman', serif",   label: "Serif (classico)" },
  { value: "'Courier New', monospace",            label: "Monospace (tecnico)" },
];

/** Pulisce l'HTML rimuovendo script, style, iframe e attributi pericolosi. */
function sanitize(html: string): string {
  const clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ["p", "br", "strong", "b", "em", "i", "u", "s", "strike", "h1", "h2", "h3", "ul", "ol", "li", "a", "span", "div"],
    ALLOWED_ATTR: ["href", "target", "rel", "style", "data-merge-field"],
  });
  // DOMPurify non implementa ALLOWED_CSS_PROPERTIES: filtriamo davvero gli stili,
  // senza installare hook globali che altererebbero gli altri sanitizzatori.
  const allowed = new Set(["color", "font-size", "font-family", "text-align", "font-weight", "font-style", "text-decoration", "line-height", "margin-bottom", "background", "background-color", "padding", "margin", "border", "border-radius", "display"]);
  const container = document.createElement("div");
  container.innerHTML = clean;
  for (const element of container.querySelectorAll<HTMLElement>("[style]")) {
    for (const property of Array.from(element.style)) {
      const value = element.style.getPropertyValue(property);
      if (!allowed.has(property) || /(?:url|expression|var|env)\s*\(|[\\@]/i.test(value)) element.style.removeProperty(property);
    }
    if (!element.style.length) element.removeAttribute("style");
  }
  return container.innerHTML;
}

export const RichTextEditor = forwardRef<RichTextEditorHandle, RichTextEditorProps>(function RichTextEditor({
  value, onChange, placeholder, minHeight = 120, className, readOnly = false, documentMode = false, senzaFont = false, campi,
}, ref) {
  const conCampi = documentMode || !!campi;
  const writing = useContext(StudioWriting) && !documentMode && !readOnly;
  const [expanded, setExpanded] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  // Record the sanitized emission before the parent echoes it back. Merge-field
  // DOM contains presentation attributes deliberately stripped by sanitize(),
  // so comparing getHTML() alone would reset the caret on every keystroke.
  const lastEmitRef = useRef<string>("");
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        // Disabilitato code/codeBlock: non serve nei preventivi, riduce noise toolbar
        code: false,
        codeBlock: false,
        // TipTap 3 include gia' link/underline in StarterKit: usiamo sotto
        // le estensioni custom per evitare warning da nomi duplicati.
        link: false,
        underline: false,
        heading: { levels: [1, 2, 3] },
      }),
      Underline,
      DocumentSpacing,
      ...(conCampi ? [MergeField.configure({ etichetta: campi ?? null })] : []),
      TextStyle,
      FontSize,
      FontFamily.configure({ types: ["textStyle"] }),
      Color.configure({ types: ["textStyle"] }),
      TextAlign.configure({ types: ["heading", "paragraph"], alignments: ["left", "center", "right", "justify"] }),
      Link.configure({
        openOnClick: false,
        HTMLAttributes: { rel: "noopener noreferrer", target: "_blank", class: "text-orange-600 underline" },
      }),
    ],
    content: conCampi ? protectFields(value ?? '') : value ?? "",
    editable: !readOnly,
    onUpdate: ({ editor }) => {
      const html = campi ? campiInTesto(sanitize(editor.getHTML())) : sanitize(editor.getHTML());
      lastEmitRef.current = html;
      onChange(html);
    },
    editorProps: {
      attributes: {
        class: cn(
          "prose prose-sm max-w-none focus:outline-none px-3 py-2",
          "[&_p]:my-1 [&_h1]:text-xl [&_h1]:font-bold [&_h2]:text-lg [&_h2]:font-bold [&_h3]:text-base [&_h3]:font-semibold",
          "[&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5",
          "[&_a]:text-orange-600 [&_a]:underline",
        ),
        style: `min-height: ${minHeight}px;${documentMode?'font-family:Helvetica,Arial,sans-serif;font-size:10pt;line-height:1.5;':''}`,
        "data-placeholder": placeholder ?? "",
      },
    },
  });

  // Sync esterno: se il `value` prop cambia dall'esterno (es. reset form, hydration
  // da server), aggiorniamo l'editor SOLO se HTML differisce. Senza questa guard
  // ogni keystroke ri-setterebbe il content perdendo il caret.
  useEffect(() => {
    // Un editor già smontato (rimontaggio, StrictMode) non ha più la sua vista: getHTML() lì va in crash
    // e porta giù tutta la pagina (07/11/2026, editor dei modelli di «Contratti e condizioni»).
    if (!editor || editor.isDestroyed) return;
    const incoming = value ?? "";
    if (incoming === lastEmitRef.current) return;
    const current = editor.getHTML();
    if (current === incoming) return;
    editor.commands.setContent(conCampi ? protectFields(incoming) : incoming, { emitUpdate: false });
    lastEmitRef.current = incoming;
  }, [value, editor, conCampi]);

  // API imperativa per i wrapper (es. inserimento variabili al cursore).
  useImperativeHandle(ref, () => ({
    insertContent: (text: string) => {
      const campo = conCampi && /^\{\{[^{}]+\}\}$/.test(text);
      editor?.chain().focus().insertContent(campo ? { type: 'mergeField', attrs: { value: text } } : text).run();
    },
    focus: () => { editor?.chain().focus().run(); },
  }), [editor, conCampi]);

  if (!editor) {
    return (
      <div
        className={cn("rounded-md border border-slate-200 bg-slate-50", className)}
        style={{ minHeight }}
      />
    );
  }

  return (
    <TooltipProvider delayDuration={300}>
      <div data-expanded={writing && expanded} className={cn("rounded-md border border-slate-200 bg-white overflow-hidden", writing && "studio-writing", documentMode&&'max-h-[65vh] overflow-y-auto', className)}>
        {!readOnly && (
          <Toolbar editor={editor} linkUrl={linkUrl} setLinkUrl={setLinkUrl} documentMode={documentMode} senzaFont={senzaFont} />
        )}
        <EditorContent editor={editor} data-writing-body={writing || undefined} />
        {writing && <WritingTools editor={editor} expanded={expanded} toggle={() => setExpanded(open => !open)} />}
      </div>
    </TooltipProvider>
  );
});

/* ─── Toolbar ─────────────────────────────────────────────────────────────── */

function WritingTools({ editor, expanded, toggle }: { editor: Editor; expanded: boolean; toggle: () => void }) {
  const t = useT();
  const count = useEditorState({
    editor,
    selector: ({ editor }) => Array.from(editor.getText({ blockSeparator: "\n" })).length,
  });
  return <div className="flex items-center justify-between border-t bg-slate-50 px-3 py-1 text-xs text-slate-600">
    <span className="tabular-nums">{t("{n} caratteri", { n: count })}</span>
    <button type="button" aria-expanded={expanded} onClick={() => {
      toggle();
      editor.commands.focus();
    }} className="rounded px-2 py-2 font-medium text-teal-800 hover:bg-teal-100">
      {expanded ? t("Riduci") : t("Espandi")}
    </button>
  </div>;
}

function Toolbar({
  editor, linkUrl, setLinkUrl, documentMode = false, senzaFont = false,
}: { editor: Editor; linkUrl: string; setLinkUrl: (v: string) => void; documentMode?: boolean; senzaFont?: boolean }) {
  const t = useT();
  const currentSize = editor.getAttributes("textStyle").fontSize ?? (documentMode?'10pt':'11pt');
  const currentFamily = editor.getAttributes("textStyle").fontFamily ?? FONT_FAMILIES[0].value;

  const setFontSize = (size: string) => {
    // Estensione FontSize di @tiptap/extension-text-style v3+ espone .setFontSize()
    // come command sul chain. Fallback a setMark per compatibilità minor.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const chain = editor.chain().focus() as any;
    if (typeof chain.setFontSize === "function") {
      chain.setFontSize(size).run();
    } else {
      editor.chain().focus().setMark("textStyle", { fontSize: size }).run();
    }
  };
  const setFontFamily = (fam: string) => {
    editor.chain().focus().setFontFamily(fam).run();
  };
  const applyLink = () => {
    const url = linkUrl.trim();
    if (!url) {
      editor.chain().focus().unsetLink().run();
      return;
    }
    const final = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    editor.chain().focus().extendMarkRange("link").setLink({ href: final }).run();
    setLinkUrl("");
  };

  return (
    <div className={cn('flex flex-wrap items-center gap-0.5 px-2 py-1.5 border-b border-slate-200 bg-slate-50',documentMode&&'sticky top-0 z-10')} role="toolbar" aria-label={t("Formattazione del testo")}>
      {documentMode&&<>
        <UniformSelect aria-label={t("Stile del paragrafo")} className="h-8 max-w-36 rounded border bg-white px-2 text-xs" value="" onChange={e=>{
          const v=e.target.value; if(!v)return;
          if(v==='articolo'||v==='titolo') editor.chain().focus().setHeading({level:v==='titolo'?1:2}).setFontSize(v==='titolo'?'14pt':'11pt').run();
          else editor.chain().focus().setParagraph().setFontSize(v==='nota'?'9pt':'10pt').run();
        }}><option value="">{t("Stili del testo")}</option><option value="titolo">{t("Titolo")}</option><option value="articolo">{t("Articolo")}</option><option value="testo">{t("Testo")}</option><option value="nota">{t("Nota piccola")}</option></UniformSelect>
        <UniformSelect aria-label={t("Interlinea")} className="h-8 rounded border bg-white px-2 text-xs" value="" onChange={e=>{if(e.target.value)editor.chain().focus().updateAttributes(editor.isActive('heading')?'heading':'paragraph',{lineHeight:e.target.value}).run();}}><option value="">{t("Interlinea")}</option>{['1.15','1.3','1.5','1.8','2'].map(v=><option key={v} value={v}>{v}</option>)}</UniformSelect>
        <UniformSelect aria-label={t("Spazio dopo il paragrafo")} className="h-8 rounded border bg-white px-2 text-xs" value="" onChange={e=>{if(e.target.value)editor.chain().focus().updateAttributes(editor.isActive('heading')?'heading':'paragraph',{spaceAfter:e.target.value}).run();}}><option value="">{t("Spaziatura")}</option>{['0pt','4pt','8pt','12pt','18pt'].map(v=><option key={v} value={v}>{v}</option>)}</UniformSelect>
        <UniformSelect aria-label={t("Inserisci campo automatico")} className="h-8 max-w-44 rounded border bg-white px-2 text-xs" value="" onChange={e=>{if(e.target.value)editor.chain().focus().insertContent({type:'mergeField',attrs:{value:`{{${e.target.value}}}`}}).run();}}><option value="">{t("Inserisci campo…")}</option>{['cliente.nome_completo','azienda.ragione_sociale','preventivo.numero','preventivo.data','preventivo.totale','preventivo.piano_pagamenti','cantiere.indirizzo'].map(v=><option key={v} value={v}>{v}</option>)}</UniformSelect>
      </>}
      {!senzaFont && <>
      {/* Font size */}
      <Select value={currentSize} onValueChange={setFontSize}>
        <SelectTrigger className="h-7 w-[150px] text-[11px] gap-1">
          <Type className="h-3 w-3 shrink-0" />
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {FONT_SIZES.map((s) => (
            <SelectItem key={s.value} value={s.value} className="text-xs">
              {t(s.label)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {/* Font family */}
      <Select value={currentFamily} onValueChange={setFontFamily}>
        <SelectTrigger className="h-7 w-[150px] text-[11px] gap-1">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {FONT_FAMILIES.map((f) => (
            <SelectItem key={f.value} value={f.value} className="text-xs">
              <span style={{ fontFamily: f.value }}>{t(f.label)}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Divider />
      </>}

      {/* Bold / Italic / Underline / Strike */}
      <ToolButton tip={t("Grassetto (Ctrl+B)")} active={editor.isActive("bold")}
        onClick={() => editor.chain().focus().toggleBold().run()}>
        <Bold className="h-3.5 w-3.5" />
      </ToolButton>
      <ToolButton tip={t("Corsivo (Ctrl+I)")} active={editor.isActive("italic")}
        onClick={() => editor.chain().focus().toggleItalic().run()}>
        <Italic className="h-3.5 w-3.5" />
      </ToolButton>
      <ToolButton tip={t("Sottolineato (Ctrl+U)")} active={editor.isActive("underline")}
        onClick={() => editor.chain().focus().toggleUnderline().run()}>
        <UnderlineIcon className="h-3.5 w-3.5" />
      </ToolButton>
      <ToolButton tip={t("Barrato")} active={editor.isActive("strike")}
        onClick={() => editor.chain().focus().toggleStrike().run()}>
        <Strikethrough className="h-3.5 w-3.5" />
      </ToolButton>

      <Divider />

      {/* Allineamento */}
      <ToolButton tip={t("Allinea a sinistra")} active={editor.isActive({ textAlign: "left" })}
        onClick={() => editor.chain().focus().setTextAlign("left").run()}>
        <AlignLeft className="h-3.5 w-3.5" />
      </ToolButton>
      <ToolButton tip={t("Allinea al centro")} active={editor.isActive({ textAlign: "center" })}
        onClick={() => editor.chain().focus().setTextAlign("center").run()}>
        <AlignCenter className="h-3.5 w-3.5" />
      </ToolButton>
      <ToolButton tip={t("Allinea a destra")} active={editor.isActive({ textAlign: "right" })}
        onClick={() => editor.chain().focus().setTextAlign("right").run()}>
        <AlignRight className="h-3.5 w-3.5" />
      </ToolButton>
      <ToolButton tip={t("Giustifica")} active={editor.isActive({ textAlign: "justify" })}
        onClick={() => editor.chain().focus().setTextAlign("justify").run()}>
        <AlignJustify className="h-3.5 w-3.5" />
      </ToolButton>

      <Divider />

      {/* Liste */}
      <ToolButton tip={t("Lista puntata")} active={editor.isActive("bulletList")}
        onClick={() => editor.chain().focus().toggleBulletList().run()}>
        <List className="h-3.5 w-3.5" />
      </ToolButton>
      <ToolButton tip={t("Lista numerata")} active={editor.isActive("orderedList")}
        onClick={() => editor.chain().focus().toggleOrderedList().run()}>
        <ListOrdered className="h-3.5 w-3.5" />
      </ToolButton>

      <Divider />

      {/* Link */}
      <Popover>
        <PopoverTrigger asChild>
          <Button aria-label={t("Link")} variant={editor.isActive("link") ? "scelta" : "ghost"} size="icon" className="h-7 w-7">
            <LinkIcon className="h-3.5 w-3.5" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-72 p-2" align="start">
          <div className="flex items-center gap-1.5">
            <input
              type="url"
              placeholder="https://..."
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyLink(); } }}
              className="flex-1 h-8 text-xs px-2 rounded border border-slate-200 focus:outline-none focus:ring-1 focus:ring-orange-300"
            />
            <Button size="sm" className="h-8 text-xs" onClick={applyLink}>
              {editor.isActive("link") ? t("Aggiorna") : t("Inserisci")}
            </Button>
          </div>
          {editor.isActive("link") && (
            <Button
              variant="ghost" size="sm" className="h-7 text-xs w-full mt-1"
              onClick={() => editor.chain().focus().unsetLink().run()}
            >
              {t("Rimuovi link")}
            </Button>
          )}
        </PopoverContent>
      </Popover>

      {/* Color */}
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon" className="h-7 w-7" title={t("Colore testo")}>
            <Palette className="h-3.5 w-3.5" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-1.5" align="start">
          <div className="grid grid-cols-7 gap-1">
            {[
              "#000000", "#475569", "#94a3b8", "#dc2626", "#ea580c",
              "#ca8a04", "#16a34a", "#0891b2", "#1d4ed8", "#0f766e",
              "#db2777", "#10b981", "#f97316", "#173b67",
            ].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => editor.chain().focus().setColor(c).run()}
                className="h-5 w-5 rounded border border-slate-200 hover:scale-110 transition-transform"
                style={{ backgroundColor: c }}
                aria-label={t("Colore {c}", { c: String(c ?? "") })}
              />
            ))}
            <button
              type="button"
              onClick={() => editor.chain().focus().unsetColor().run()}
              className="h-5 w-5 rounded border border-slate-300 bg-white text-[9px] flex items-center justify-center hover:bg-slate-100"
              title={t("Rimuovi colore")}
            >
              ✕
            </button>
          </div>
        </PopoverContent>
      </Popover>

      <Divider />

      {/* Reset formattazione */}
      <ToolButton
        tip={t("Pulisci formattazione")}
        onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
      >
        <Eraser className="h-3.5 w-3.5" />
      </ToolButton>
    </div>
  );
}

function ToolButton({
  tip, active, onClick, children,
}: { tip: string; active?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant={active ? "scelta" : "ghost"}
          size="icon"
          className={cn("h-7 w-7", active && "bg-orange-500 hover:bg-orange-600 text-white")}
          onClick={onClick}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="text-[11px]">{tip}</TooltipContent>
    </Tooltip>
  );
}

function Divider() {
  return <span className="inline-block w-px h-5 bg-slate-200 mx-0.5" />;
}
