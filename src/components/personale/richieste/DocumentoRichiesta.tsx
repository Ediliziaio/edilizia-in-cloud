import { useRef } from "react";
import { Loader2, Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apriDocumento, FILE_AMMESSI, haDocumento, useAllegaDocumento } from "@/hooks/useRichiesteEstese";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { chiedeDocumento } from "@/lib/personale/tipiRichiesta";
import type { HrRichiesta } from "@/types/hr";

type Riga = Pick<HrRichiesta, "id" | "company_id" | "profilo_id" | "tipo" | "stato" | "data_fine" | "allegato_url">;

/** Il certificato arriva spesso il giorno dopo: si aggiunge anche a richiesta già approvata, per due mesi. */
export function siPuoAllegare(r: Riga, oggi = new Date()): boolean {
  if (!r.profilo_id || haDocumento(r) || !chiedeDocumento(r.tipo) || !["in_attesa", "approvata"].includes(r.stato)) return false;
  return new Date(`${r.data_fine}T12:00:00`).getTime() > oggi.getTime() - 60 * 86_400_000;
}

/** Documento di una richiesta: si apre se c'è, si aggiunge se serve. Da montare solo dove le funzioni nuove ci sono. */
export function DocumentoRichiesta({ richiesta: r, puoAggiungere = true }: { richiesta: Riga; puoAggiungere?: boolean }) {
  const t = useT();
  const scelta = useRef<HTMLInputElement>(null);
  const allega = useAllegaDocumento();
  if (haDocumento(r)) return <Button variant="outline" size="sm" className="mt-1.5" onClick={() => void apriDocumento(r.allegato_url!)}><Paperclip className="mr-1.5 size-4" />{t("Apri il documento")}</Button>;
  if (!puoAggiungere || !siPuoAllegare(r)) return null;
  return (
    <>
      <input ref={scelta} type="file" accept={FILE_AMMESSI} className="hidden" aria-label={t("Aggiungi documento")}
        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) allega.mutate({ richiesta: r, file }); }} />
      <Button variant="outline" size="sm" className="mt-1.5" disabled={allega.isPending} onClick={() => scelta.current?.click()}>
        {allega.isPending ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Paperclip className="mr-1.5 size-4" />}{t("Aggiungi documento")}
      </Button>
    </>
  );
}

/** Lo stesso dentro il modulo di una richiesta nuova: il file parte dopo la richiesta. */
export function SceltaDocumento({ file, onFile }: { file: File | null; onFile: (f: File | null) => void }) {
  const t = useT();
  const scelta = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-1">
      <input ref={scelta} type="file" accept={FILE_AMMESSI} className="hidden" aria-label={t("Aggiungi documento")}
        onChange={(e) => { onFile(e.target.files?.[0] ?? null); e.target.value = ""; }} />
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="sm" className="min-h-10 min-w-0" onClick={() => scelta.current?.click()}>
          <Paperclip className="mr-1.5 size-4 shrink-0" /><span className="truncate">{file ? file.name : t("Aggiungi documento")}</span>
        </Button>
        {file && <Button type="button" variant="ghost" size="sm" onClick={() => onFile(null)}>{t("Togli")}</Button>}
      </div>
      <p className="text-xs text-muted-foreground">{t("Foto o PDF. Lo vede solo l'ufficio. Puoi aggiungerlo anche dopo.")}</p>
    </div>
  );
}
