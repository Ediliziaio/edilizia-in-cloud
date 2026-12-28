import { VoiceDraft, VoicePreview } from "./VoiceDraft";
import { WHATSAPP_MEDIA_TYPES, whatsappAttachmentError } from "@/lib/companyWhatsappMedia";
import { useLayoutEffect, useId, useRef, useState } from "react";
import { Bold, Italic, Paperclip, Send, X, Eye, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";


/** WhatsApp sends text with its own markup, never HTML from a rich-text editor. */
export function CompanyWhatsappEditor({ text, onTextChange, file, onFileChange, onSend, busy, disabled,
  label = "Messaggio", sendLabel = "Invia con WhatsApp QR Code", documentAction, compact=false, onRecording,
}: {
  text: string; onTextChange: (text: string) => void; file: File | null;
  onFileChange: (file: File | null) => void; onSend: () => void;
  busy: boolean; disabled: boolean; label?: string; sendLabel?: string;
  onRecording?:(v:boolean)=>void; compact?: boolean; documentAction?: React.ReactNode;
}) {
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState(false);
  const [recording,setRecording]=useState(false);
  const [tools,setTools]=useState(false);
  useLayoutEffect(()=>{
    const el=input.current;
    if(!el) return;
    el.style.height="auto";
    el.style.height=Math.min(el.scrollHeight,compact?200:420)+"px";
  },[text,compact,preview]);
  const attach=(files:FileList)=>{
    if(!files.length || busy || recording) return;
    if(files.length>1 || file) return toast.error("Allega un file alla volta. Rimuovi prima quello presente.");
    const error=whatsappAttachmentError(files[0]);
    if(error) return toast.error(error);
    onFileChange(files[0]);
  };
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
  return <div className="space-y-2" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();attach(e.dataTransfer.files)}} onPaste={e=>{if(e.clipboardData.files?.length){e.preventDefault();attach(e.clipboardData.files)}}}>
    <div className={"overflow-hidden rounded-xl border bg-background shadow-sm "+(compact?"flex flex-wrap items-center p-1":"")}>
      {compact && <Button type="button" size="icon" variant="ghost" aria-label="Formattazione e risposte rapide" aria-expanded={tools} onClick={()=>{setTools(!tools);setPreview(false)}}>Aa</Button>}
      <div className={compact && !tools?"hidden":"order-first flex w-full flex-wrap items-center gap-1 border-b bg-muted/25 px-2 py-1"}>
        <label htmlFor={id} className={compact?"sr-only":"mr-auto px-1 text-xs font-medium text-muted-foreground"}>{label}</label>
        <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="Grassetto" disabled={busy || preview} onClick={() => format("*")}><Bold className="h-4 w-4" /></Button>
        <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="Corsivo" disabled={busy || preview} onClick={() => format("_")}><Italic className="h-4 w-4" /></Button>
        <Button type="button" size="sm" variant={preview ? "secondary" : "ghost"} aria-pressed={preview} className="h-8 gap-1.5 text-xs" onClick={() => setPreview(!preview)}><Eye className="h-3.5 w-3.5" />Anteprima testo</Button>
      </div>
      {compact && (tools || text==="/") && !preview && <div className="order-first flex w-full flex-wrap gap-2 p-2 text-xs">
        {["👍","😊","Grazie, abbiamo ricevuto il documento.","Mi confermi l’orario del sopralluogo?"].map(reply=><button type="button" key={reply} disabled={busy || (text!=="/" && text.length+reply.length>limit)} className="rounded-lg bg-muted px-2 py-1" onClick={()=>{onTextChange((text==="/"?"":text)+reply);setTools(false);input.current?.focus()}}>{reply}</button>)}
      </div>}
      {preview ? <div className="w-full max-h-40 overflow-auto bg-emerald-50/40 p-4"><div className="ml-auto max-w-[90%] whitespace-pre-wrap break-words rounded-xl rounded-tr-sm border bg-background p-3 text-sm">{text || "Il tuo messaggio apparirà qui."}</div><p className="mt-3 text-xs text-muted-foreground">Il testo viene inviato con la sintassi WhatsApp: *grassetto*, _corsivo_.</p></div> :
        <Textarea ref={input} id={id} aria-label={label} placeholder="Scrivi il messaggio…" value={text} disabled={busy} maxLength={Math.max(limit, text.length)}
          rows={compact?1:5} className={(compact?"min-h-10 min-w-0 flex-1 resize-none px-2 py-2.5 ":"min-h-40 resize-none p-3 ")+"border-0 shadow-none focus-visible:ring-inset focus-visible:ring-1"}
          onChange={e => onTextChange(e.target.value)} onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); if (!disabled && !recording && !busy && !tooLong && (text.trim() || file)) onSend(); } }} />}
      {compact && !file && <VoiceDraft disabled={disabled || busy} lock={v=>{setRecording(v);onRecording?.(v)}} attach={onFileChange}/>}
      {file?.type==="audio/wav" && <VoicePreview file={file}/>}
      {file && <div className="order-first mx-3 mb-2 flex w-full items-center gap-2 rounded-lg border bg-muted/30 p-2 text-xs"><Paperclip className="h-4 w-4 shrink-0" /><span className="min-w-0 flex-1 truncate"><span>Allegato: {file.name}</span> · {(file.size / 1024).toFixed(0)} KB</span><Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label="Rimuovi allegato" disabled={busy} onClick={() => onFileChange(null)}><X className="h-4 w-4" /></Button></div>}
      <div className={compact?"flex items-center gap-1":"flex flex-wrap items-center gap-2 border-t px-2 py-2"}>
        <input ref={upload} className="sr-only" type="file" aria-label="Foto o PDF, massimo 8 MB" accept={WHATSAPP_MEDIA_TYPES.join(",")} disabled={busy||recording} onChange={e => {
          const next = e.target.files?.[0]; e.target.value = "";
          if (!next) return;
          const error = whatsappAttachmentError(next);
          if (error) { toast.error(error); return; }
          onFileChange(next);
        }} />
        <Button type="button" size="sm" variant="ghost" aria-label="Allega" className={compact?"w-9 p-0":"gap-1.5"} disabled={busy||recording} onClick={() => upload.current?.click()}><Paperclip className="h-4 w-4" />{!compact && "Allega"}</Button>
        {documentAction}
        <span className={`${compact && text.length<limit-100?"sr-only":""} ml-auto text-xs tabular-nums ${tooLong ? "text-destructive" : "text-muted-foreground"}`}>{text.length}/{limit}</span>
        <Button type="button" size="sm" aria-label={busy ? "Invio in corso…" : sendLabel} className={compact?"w-9 bg-emerald-700 p-0 hover:bg-emerald-800":"gap-2"} disabled={recording || busy || disabled || tooLong || (!text.trim() && !file)} onClick={onSend}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{!compact && (busy ? "Invio in corso…" : "Invia")}</Button>
      </div>
    </div>
    {tooLong && <p role="alert" className="text-xs text-destructive">Con un allegato il messaggio può contenere al massimo 1024 caratteri. Accorcia il testo o rimuovi l’allegato.</p>}
    <p className={compact?"sr-only":"text-[11px] text-muted-foreground"}>Foto e PDF fino a 8 MB · ⌘/Ctrl + Invio per inviare</p>
  </div>;
}
