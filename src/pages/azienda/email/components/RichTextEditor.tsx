/**
 * RichTextEditor — editor minimal per email compose
 *
 * No-dependency: usa contentEditable + document.execCommand per
 * formattazione base (bold/italic/underline/list/link/heading).
 * Sufficiente per email; per uso più ricco si può migrare a TipTap.
 *
 * Output: chiama onChange(html, text) ad ogni modifica (debounced 100ms).
 */
import { useEffect, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { testoDaHtmlEmail } from "@/lib/conversazioni/testoEmail";
import { Button } from "@/components/ui/button";
import {
  Bold, Italic, Underline, List, ListOrdered, Link as LinkIcon,
  Quote, Heading1, Heading2, Undo, Redo, AlignLeft,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface RichTextEditorProps {
  value: string;             // HTML iniziale
  onChange: (html: string, text: string) => void;
  placeholder?: string;
  className?: string;
  rows?: number;
  ariaLabel?: string;
}

export function RichTextEditor({
  value, onChange, placeholder, className, rows = 12, ariaLabel,
}: RichTextEditorProps) {
  const t = useT();
  const editorRef = useRef<HTMLDivElement>(null);
  const [isFocused, setIsFocused] = useState(false);

  // Inizializza/aggiorna content solo se diverso (evita perdita cursore)
  useEffect(() => {
    const safeHtml = DOMPurify.sanitize(value || "");
    if (editorRef.current && editorRef.current.innerHTML !== safeHtml) {
      editorRef.current.innerHTML = safeHtml;
    }
  }, [value]);

  const exec = (command: string, arg?: string) => {
    document.execCommand(command, false, arg);
    editorRef.current?.focus();
    handleInput();
  };

  const handleInput = () => {
    if (!editorRef.current) return;
    const html = DOMPurify.sanitize(editorRef.current.innerHTML);
    if (editorRef.current.innerHTML !== html) editorRef.current.innerHTML = html;
    const text = testoDaHtmlEmail(html);
    onChange(html, text);
  };

  const handleLink = () => {
    const url = window.prompt("URL link:", "https://");
    if (url) exec("createLink", url);
  };

  const isEmpty = !value || value === "<br>" || value.replace(/<[^>]+>/g, "").trim() === "";

  return (
    <div className={cn("rounded-md border bg-white dark:bg-background overflow-hidden", className)}>
      <div className="flex items-center gap-0.5 px-1 py-1 border-b bg-muted/30 flex-wrap">
        <ToolbarBtn icon={Bold} title={t("Grassetto (Ctrl+B)")} onClick={() => exec("bold")} />
        <ToolbarBtn icon={Italic} title={t("Corsivo (Ctrl+I)")} onClick={() => exec("italic")} />
        <ToolbarBtn icon={Underline} title={t("Sottolineato (Ctrl+U)")} onClick={() => exec("underline")} />
        {/* Mobile: una riga sola con grassetto/corsivo/sottolineato, elenchi e
            link. Titoli, citazione e annulla/ripeti restano al desktop. */}
        <Divider />
        <ToolbarBtn icon={Heading1} title={t("Titolo H1")} onClick={() => exec("formatBlock", "<h1>")} className="max-sm:hidden" />
        <ToolbarBtn icon={Heading2} title={t("Titolo H2")} onClick={() => exec("formatBlock", "<h2>")} className="max-sm:hidden" />
        <ToolbarBtn icon={AlignLeft} title={t("Paragrafo")} onClick={() => exec("formatBlock", "<p>")} className="max-sm:hidden" />
        <Divider className="max-sm:hidden" />
        <ToolbarBtn icon={List} title={t("Elenco puntato")} onClick={() => exec("insertUnorderedList")} />
        <ToolbarBtn icon={ListOrdered} title={t("Elenco numerato")} onClick={() => exec("insertOrderedList")} />
        <ToolbarBtn icon={Quote} title={t("Citazione")} onClick={() => exec("formatBlock", "<blockquote>")} className="max-sm:hidden" />
        <Divider />
        <ToolbarBtn icon={LinkIcon} title={t("Inserisci link")} onClick={handleLink} />
        <Divider className="max-sm:hidden" />
        <ToolbarBtn icon={Undo} title={t("Annulla (Ctrl+Z)")} onClick={() => exec("undo")} className="max-sm:hidden" />
        <ToolbarBtn icon={Redo} title={t("Ripeti (Ctrl+Shift+Z)")} onClick={() => exec("redo")} className="max-sm:hidden" />
      </div>

      <div className="relative">
        <div
          ref={editorRef}
          contentEditable
          role="textbox"
          aria-label={ariaLabel ?? t("Messaggio")}
          aria-multiline="true"
          onInput={handleInput}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          className={cn(
            "px-3 py-2.5 text-sm leading-relaxed outline-none focus:ring-2 focus:ring-violet-500/30 prose prose-sm max-w-none",
            "prose-a:text-violet-600 prose-blockquote:border-l-4 prose-blockquote:border-violet-300 prose-blockquote:bg-violet-50/50 prose-blockquote:py-1 prose-blockquote:px-3 prose-blockquote:not-italic",
          )}
          style={{ minHeight: `${rows * 1.5}rem` }}
          suppressContentEditableWarning
        />
        {isEmpty && !isFocused && (
          <div className="absolute top-2.5 left-3 text-sm text-muted-foreground pointer-events-none">
            {placeholder ?? t("Scrivi…")}
          </div>
        )}
      </div>
    </div>
  );
}

function ToolbarBtn({
  icon: Icon, title, onClick, className,
}: { icon: React.ComponentType<{ className?: string }>; title: string; onClick: () => void; className?: string }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onMouseDown={(e) => e.preventDefault()} // non perde focus editor
      onClick={onClick}
      className={cn("tap-compact h-9 w-9 sm:h-7 sm:w-7", className)}
      title={title}
      aria-label={title}
    >
      <Icon className="h-3.5 w-3.5" />
    </Button>
  );
}

function Divider({ className }: { className?: string }) {
  return <span className={cn("w-px h-5 bg-border mx-0.5", className)} />;
}
