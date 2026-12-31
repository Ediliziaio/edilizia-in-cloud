/** Dove si scrive: testo, file scelti con anteprima, risposta citata. Il testo è una bozza salvata, una per conversazione. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { FileText, Loader2, Mic, Paperclip, Send, Smile, X } from "lucide-react";
import { toast } from "sonner";
import { CampoDettaMessaggio } from "@/components/campo/CampoDettaMessaggio";
import { EmojiPicker } from "@/components/chat/EmojiPicker";
import { Button } from "@/components/ui/button";
import { useAutoSizeTextarea } from "@/hooks/useAutoSizeTextarea";
import { sottoLarghezza } from "@/hooks/useSottoLarghezza";
import { accodaTesto } from "@/lib/campo/dettaTesto";
import { allegatoAmmesso, PESO_MASSIMO_ALLEGATO } from "@/lib/chat/allegatiChat";
import type { BozzaChat } from "@/lib/chat/bozzeChat";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Citazione } from "./Messaggio";
import { eImmagine, type Message } from "./tipi";
import { IsolaRegistrazione } from "@/components/shared/IsolaRegistrazione";
import { useRegistrazioneVocale } from "./useRegistrazioneVocale";

export interface CampoScritturaProps {
  bozza: BozzaChat;
  onBozza: (modifica: Partial<BozzaChat> | ((b: BozzaChat) => Partial<BozzaChat>)) => void;
  risposta: { messaggio: Message; chi: string } | null;
  onInvia: () => void;
  /** Silvio sta rispondendo: si può scrivere, non ancora inviare. */
  occupato: boolean;
  onScrive: () => void;
  areaCampo: boolean;
  /** Presente solo nelle chat con Silvio: lì il file e la voce hanno un altro giro. */
  silvio?: { onFile?: (f: File) => void; caricamento: boolean; onDettato: (testo: string) => void; prima?: ReactNode };
}

export function CampoScrittura({ bozza, onBozza, risposta, onInvia, occupato, onScrive, areaCampo, silvio }: CampoScritturaProps) {
  const t = useT();
  const campo = useAutoSizeTextarea(bozza.testo, { maxRows: 8 });
  const scegliFile = useRef<HTMLInputElement>(null);
  const fileASilvio = silvio?.onFile;

  const voce = useRegistrazioneVocale((testo) => {
    if (silvio) { silvio.onDettato(testo); return; }
    onBozza((b) => ({ testo: accodaTesto(b.testo, testo) }));
    toast.info(t("Trascritto, premi invio per inviare"));
  });

  // Col computer si scrive subito; sul telefono la tastiera non si apre da sola.
  useEffect(() => { if (!sottoLarghezza(1024)) campo.current?.focus({ preventScroll: true }); }, [campo, bozza.rispostaA]);

  const aggiungi = (file: File[]) => {
    const buoni = file.filter((f) => {
      if (f.size > PESO_MASSIMO_ALLEGATO) { toast.error(`${f.name}: ${t("File troppo grande (max 10 MB)")}`); return false; }
      if (!allegatoAmmesso(f)) { toast.error(`${f.name}: ${t("Formato allegato non supportato")}`); return false; }
      return true;
    });
    if (buoni.length) onBozza((b) => ({ file: [...b.file, ...buoni] }));
  };

  const pieno = !!bozza.testo.trim() || bozza.file.length > 0;
  const invia = () => { if (pieno && !occupato) { onInvia(); campo.current?.focus({ preventScroll: true }); } };
  const etichettaFile = fileASilvio ? t("Carica foto cantiere o fattura") : t("Invia allegato");

  return (
    <div className="shrink-0 border-t bg-card px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 md:px-3">
      <div className="mx-auto max-w-4xl">
        {risposta && (
          <div className="mb-2 flex items-center gap-1">
            <div className="min-w-0 flex-1"><Citazione messaggio={risposta.messaggio} chi={t("Rispondi a {nome}", { nome: risposta.chi })} /></div>
            <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={() => onBozza({ rispostaA: null })} aria-label={t("Annulla risposta")}><X className="h-4 w-4" /></Button>
          </div>
        )}
        {bozza.file.length > 0 && (
          <ul className="mb-2 flex gap-2 overflow-x-auto pb-1" aria-label={t("File da inviare")}>
            {bozza.file.map((f, i) => (
              <FileScelto key={`${f.name}-${f.lastModified}-${i}`} file={f} onTogli={() => onBozza((b) => ({ file: b.file.filter((_, j) => j !== i) }))} />
            ))}
          </ul>
        )}
        {voce.registra && (
          // Sopra il campo e non al posto del microfono: scrivendo, quel tasto diventa «Invia».
          <div className="mb-2 flex justify-center">
            <IsolaRegistrazione secondi={voce.secondi} flusso={voce.flusso} onFerma={voce.ferma} onScarta={voce.scarta} />
          </div>
        )}
        <div className="flex items-end gap-1">
          {silvio?.prima}
          <Button type="button" variant="ghost" size="icon" className="h-11 w-11 shrink-0 text-muted-foreground md:h-10 md:w-10" disabled={!!silvio?.caricamento}
            onClick={() => scegliFile.current?.click()} title={etichettaFile} aria-label={etichettaFile}>
            {silvio?.caricamento ? <Loader2 className="h-5 w-5 animate-spin" /> : <Paperclip className="h-5 w-5" />}
          </Button>
          <input ref={scegliFile} type="file" className="hidden" multiple={!fileASilvio}
            accept={fileASilvio ? "image/*,.pdf" : "image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.zip"}
            onChange={(e) => {
              const file = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (fileASilvio) { if (file[0]) fileASilvio(file[0]); } else aggiungi(file);
            }} />
          {/* Sul telefono no: la tastiera ha già le emoji. */}
          <EmojiPicker onPick={(emoji) => onBozza((b) => ({ testo: b.testo + emoji }))}
            trigger={<Button type="button" variant="ghost" size="icon" className="h-10 w-10 shrink-0 text-muted-foreground max-md:hidden" aria-label={t("Inserisci emoji")}><Smile className="h-5 w-5" /></Button>} />
          <textarea ref={campo} value={bozza.testo} rows={1} placeholder={silvio ? t("Scrivi a Silvio...") : t("Scrivi un messaggio")} aria-label={silvio ? t("Scrivi a Silvio...") : t("Scrivi un messaggio")}
            onChange={(e) => { onBozza({ testo: e.target.value }); onScrive(); }}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); invia(); } }}
            onPaste={(e) => { const file = Array.from(e.clipboardData.files); if (file.length && !fileASilvio) { e.preventDefault(); aggiungi(file); } }}
            enterKeyHint="send" autoCapitalize="sentences" autoCorrect="on" spellCheck
            className="block min-h-11 w-full min-w-0 flex-1 resize-none rounded-xl border border-input bg-background px-3 py-2 text-base leading-relaxed focus:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-10 md:py-1.5 md:text-[15px]" />
          {pieno ? (
            // onPointerDown: il campo resta attivo e sul telefono la tastiera non si chiude a ogni invio.
            <Button type="button" size="icon" className="h-11 w-11 shrink-0 md:h-10 md:w-10" onPointerDown={(e) => e.preventDefault()} onClick={invia} disabled={occupato}
              aria-label={silvio ? t("Invia messaggio a Silvio") : t("Invia messaggio")}>
              {occupato ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
            </Button>
          ) : areaCampo ? (
            <CampoDettaMessaggio disabled={occupato} onTesto={(testo) => onBozza((b) => ({ testo: accodaTesto(b.testo, testo) }))} />
          ) : (
            <Button type="button" variant="ghost" size="icon" onClick={voce.inizia} disabled={voce.registra || voce.trascrive || occupato}
              className="h-11 w-11 shrink-0 text-muted-foreground md:h-10 md:w-10"
              title={voce.trascrive ? t("Trascrivendo…") : t("Registra messaggio vocale")}
              aria-label={voce.trascrive ? t("Trascrizione in corso") : t("Registra messaggio vocale")}>
              {voce.trascrive ? <Loader2 className="h-5 w-5 animate-spin" /> : <Mic className="h-5 w-5" />}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function FileScelto({ file, onTogli }: { file: File; onTogli: () => void }) {
  const t = useT();
  const foto = eImmagine(file.name) || file.type.startsWith("image/");
  const [indirizzo, setIndirizzo] = useState<string | null>(null);
  useEffect(() => {
    if (!foto || typeof URL.createObjectURL !== "function") return;
    const url = URL.createObjectURL(file);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- l'indirizzo va creato e liberato insieme: col file cambia anche lui
    setIndirizzo(url);
    return () => URL.revokeObjectURL(url);
  }, [foto, file]);
  return (
    <li className="flex h-14 max-w-60 shrink-0 items-center gap-2 rounded-lg border bg-background pl-1.5 pr-0.5">
      {indirizzo ? <img src={indirizzo} alt="" className="h-11 w-11 rounded object-cover" /> : <FileText className="mx-1 h-6 w-6 shrink-0 text-muted-foreground" />}
      <span className="min-w-0 flex-1 truncate text-xs">{file.name}</span>
      <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={onTogli} aria-label={t("Rimuovi allegato")}><X className="h-4 w-4" /></Button>
    </li>
  );
}
