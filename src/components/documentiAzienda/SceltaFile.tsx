import { useRef } from 'react';
import { toast } from 'sonner';
import { Paperclip, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MASSIMO_MB, motivoRifiuto, TIPI_AMMESSI } from '@/lib/documentiAzienda/regole';
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Il file si può caricare? Se no lo dice subito, prima che la barra parta. */
// eslint-disable-next-line react-refresh/only-export-components
export function fileVaBene(file: File, t: (testo: string, valori?: Record<string, string | number>) => string): boolean {
  const motivo = motivoRifiuto(file);
  if (motivo === 'tipo') toast.error(t("Questo file non si può caricare: servono PDF, foto o Word."));
  if (motivo === 'peso') {
    toast.error(t("«{name}» pesa troppo", { name: file.name }) + t(": oltre {mb} MB non si carica. Riscansionali più leggeri.", { mb: MASSIMO_MB }));
  }
  return motivo === null;
}

/**
 * Il campo «scegli un file».
 *
 * Il controllo del browser («Scegli file — Nessun file selezionato») è grigio, piccolo e parla
 * la lingua del sistema operativo, non la nostra. Qui resta nascosto: si vede un bottone e il
 * nome del file, con la crocetta per toglierlo.
 */
export default function SceltaFile({ id, etichetta, file, nomeAttuale, onFile }: {
  id: string;
  /** Per chi non vede lo schermo, dove i bottoni «Scegli il file» sono tanti: di quale carta. */
  etichetta?: string;
  file: File | null;
  nomeAttuale?: string | null;
  onFile: (f: File | null) => void;
}) {
  const t = useT();
  const campo = useRef<HTMLInputElement>(null);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        ref={campo}
        id={id}
        type="file"
        className="hidden"
        accept={TIPI_AMMESSI}
        onChange={(e) => {
          const scelto = e.target.files?.[0];
          e.target.value = '';
          if (scelto && fileVaBene(scelto, t)) onFile(scelto);
        }}
      />
      <Button type="button" variant="outline" size="sm" aria-label={etichetta} onClick={() => campo.current?.click()}>
        <Upload className="mr-2 h-4 w-4" />
        {file ?? nomeAttuale ? t("Cambia il file") : t("Scegli il file")}
      </Button>
      {file ? (
        <span className="flex min-w-0 items-center gap-1 text-sm">
          <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{file.name}</span>
          <button
            type="button"
            aria-label={t("Togli il file")}
            className="shrink-0 text-muted-foreground hover:text-foreground"
            onClick={() => onFile(null)}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </span>
      ) : nomeAttuale ? (
        <span className="min-w-0 truncate text-sm text-muted-foreground">{t("Ora c’è {nomeAttuale}", { nomeAttuale: String(nomeAttuale ?? "") })}</span>
      ) : (
        <span className="text-sm text-muted-foreground">{t("PDF o foto")}</span>
      )}
    </div>
  );
}
