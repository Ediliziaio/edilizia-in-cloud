import { WHATSAPP_MEDIA_TYPES, whatsappAttachmentError } from "@/lib/companyWhatsappMedia";
import { useId, useRef, useState } from "react";
import { Bold, Italic, Paperclip, Send, X, Eye, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";


/** WhatsApp sends text with its own markup, never HTML from a rich-text editor. */
export function CompanyWhatsappEditor({ text, onTextChange, file, onFileChange, onSend, busy, disabled,
  label = "Messaggio", sendLabel = "Invia con WhatsApp Locale", documentAction,
}: {
  text: string; onTextChange: (text: string) => void; file: File | null;
  onFileChange: (file: File | null) => void; onSend: () => void;
  busy: boolean; disabled: boolean; label?: string; sendLabel?: string;
  documentAction?: React.ReactNode;
}) {
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState(false);
  const limit = file ? 1024 : 4096;
  const tooLong = text.length > limit;
  const format = (marker: string) => {
    const el = input.current;
    if (!el) return;
    const start = el.selectionStart, end = el.selectionEnd;
    const selection = text.slice(start, end) || "testo";
    const next = text.slice(0, start) + marker + selection + marker + text.slice(end);
    if (next.length > limit) return;
    onTextChange(next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + 1, start + 1 + selection.length); });
  };
  return <div className="space-y-2">
    <div className="overflow-hidden rounded-xl border bg-background shadow-sm">
      <div className="flex items-center gap-1 border-b bg-muted/25 px-2 py-1">
        <label htmlFor={id} className="mr-auto px-1 text-xs font-medium text-muted-foreground">{label}</label>
        <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="Grassetto" disabled={busy || preview} onClick={() => format("*")}><Bold className="h-4 w-4" /></Button>
        <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="Corsivo" disabled={busy || preview} onClick={() => format("_")}><Italic className="h-4 w-4" /></Button>
        <Button type="button" size="sm" variant={preview ? "secondary" : "ghost"} aria-pressed={preview} className="h-8 gap-1.5 text-xs" onClick={() => setPreview(!preview)}><Eye className="h-3.5 w-3.5" />Anteprima testo</Button>
      </div>
      {preview ? <div className="min-h-40 bg-emerald-50/40 p-4"><div className="ml-auto max-w-[90%] whitespace-pre-wrap break-words rounded-xl rounded-tr-sm border bg-background p-3 text-sm">{text || "Il tuo messaggio apparirà qui."}</div><p className="mt-3 text-xs text-muted-foreground">Il testo viene inviato con la sintassi WhatsApp: *grassetto*, _corsivo_.</p></div> :
        <Textarea ref={input} id={id} aria-label={label} placeholder="Scrivi il messaggio…" value={text} disabled={busy} maxLength={Math.max(limit, text.length)}
          className="min-h-40 resize-y border-0 p-3 shadow-none focus-visible:ring-inset focus-visible:ring-1"
          onChange={e => onTextChange(e.target.value)} onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); if (!disabled && !busy && !tooLong && (text.trim() || file)) onSend(); } }} />}
      {file && <div className="mx-3 mb-2 flex items-center gap-2 rounded-lg border bg-muted/30 p-2 text-xs"><Paperclip className="h-4 w-4 shrink-0" /><span className="min-w-0 flex-1 truncate"><span>Allegato: {file.name}</span> · {(file.size / 1024).toFixed(0)} KB</span><Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label="Rimuovi allegato" disabled={busy} onClick={() => onFileChange(null)}><X className="h-4 w-4" /></Button></div>}
      <div className="flex flex-wrap items-center gap-2 border-t px-2 py-2">
        <input ref={upload} className="sr-only" type="file" aria-label="Foto o PDF, massimo 8 MB" accept={WHATSAPP_MEDIA_TYPES.join(",")} disabled={busy} onChange={e => {
          const next = e.target.files?.[0]; e.target.value = "";
          if (!next) return;
          const error = whatsappAttachmentError(next);
          if (error) { toast.error(error); return; }
          onFileChange(next);
        }} />
        <Button type="button" size="sm" variant="ghost" className="gap-1.5" disabled={busy} onClick={() => upload.current?.click()}><Paperclip className="h-4 w-4" />Allega</Button>
        {documentAction}
        <span className={`ml-auto text-xs tabular-nums ${tooLong ? "text-destructive" : "text-muted-foreground"}`}>{text.length}/{limit}</span>
        <Button type="button" size="sm" aria-label={busy ? "Invio in corso…" : sendLabel} className="gap-2" disabled={busy || disabled || tooLong || (!text.trim() && !file)} onClick={onSend}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{busy ? "Invio in corso…" : "Invia"}</Button>
      </div>
    </div>
    {tooLong && <p role="alert" className="text-xs text-destructive">Con un allegato il messaggio può contenere al massimo 1024 caratteri. Accorcia il testo o rimuovi l’allegato.</p>}
    <p className="text-[11px] text-muted-foreground">Foto e PDF fino a 8 MB · ⌘/Ctrl + Invio per inviare</p>
  </div>;
}
