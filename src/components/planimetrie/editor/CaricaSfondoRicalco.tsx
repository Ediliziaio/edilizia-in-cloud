import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { erroreDocumento, mimeDocumento } from "@/lib/planimetrie/documentoImmagine";
import { paginaPdf } from "./generazione";
import { useBlobRef } from "../useBlobRef";

interface Foglio {
  pdf: File;
  numero: number;
  pagine: number;
  immagine: File;
}

export function CaricaSfondoRicalco({ onCarica }: { onCarica: (file: File, signal?: AbortSignal) => Promise<void> }) {
  const t = useT();
  const [foglio, setFoglio] = useState<Foglio>();
  const [occupato, setOccupato] = useState(false);
  const [errore, setErrore] = useState("");
  const operazione = useRef<AbortController | null>(null);
  const immagineRef = useBlobRef<HTMLImageElement>(foglio?.immagine, "src");
  useEffect(() => () => operazione.current?.abort(), []);

  function annulla() {
    operazione.current?.abort();
    setFoglio(undefined);
    setOccupato(false);
    setErrore("");
  }

  async function esegui(lavoro: (signal: AbortSignal) => Promise<void>) {
    operazione.current?.abort();
    const corrente = new AbortController();
    operazione.current = corrente;
    setOccupato(true);
    setErrore("");
    try { await lavoro(corrente.signal); }
    catch (e) {
      if (!corrente.signal.aborted) setErrore(e instanceof Error ? e.message : t("Immagine non caricata."));
    } finally {
      if (!corrente.signal.aborted) setOccupato(false);
    }
  }

  function leggi(file: File, numero: number) {
    setFoglio(undefined);
    return esegui(async signal => {
      if (mimeDocumento(file) !== "application/pdf") {
        await onCarica(file, signal);
        return;
      }
      const problema = erroreDocumento(file);
      if (problema) throw new Error(t(problema));
      signal.throwIfAborted();
      const risultato = await paginaPdf(file, numero).catch(() => {
        throw new Error(t("Impossibile leggere il PDF. Controlla che si apra e che sia senza password."));
      });
      try {
        signal.throwIfAborted();
        const png = await new Promise<Blob | null>(ok => risultato.canvas.toBlob(ok, "image/png"));
        if (!png) throw new Error(t("Impossibile preparare questa pagina."));
        signal.throwIfAborted();
        const nome = file.name.replace(/\.pdf$/i, "") + "-p" + numero + ".png";
        setFoglio({ pdf: file, numero, pagine: risultato.pagine, immagine: new File([png], nome, { type: "image/png" }) });
      } finally {
        risultato.canvas.width = risultato.canvas.height = 1;
      }
    });
  }

  return <div className="space-y-2">
    <Input type="file" accept="application/pdf,.pdf,image/png,image/jpeg,image/webp" aria-label={t("Scegli PDF o immagine da ricalcare")}
      onChange={e => {
        const file = e.currentTarget.files?.[0];
        e.currentTarget.value = "";
        if (file) void leggi(file, 1);
      }}/>
    {foglio && <div className="space-y-2">
      <img ref={immagineRef} alt={t("Anteprima pagina {n}", { n: foglio.numero })} className="h-32 w-full rounded border bg-white object-contain"/>
      <div className="flex items-center justify-between">
        <Button type="button" size="icon" variant="ghost" aria-label={t("Pagina precedente")} disabled={occupato || foglio.numero <= 1}
          onClick={() => void leggi(foglio.pdf, foglio.numero - 1)}><ChevronLeft/></Button>
        <span className="text-xs">{t("Pagina {n} di {tot}", { n: foglio.numero, tot: foglio.pagine })}</span>
        <Button type="button" size="icon" variant="ghost" aria-label={t("Pagina successiva")} disabled={occupato || foglio.numero >= foglio.pagine}
          onClick={() => void leggi(foglio.pdf, foglio.numero + 1)}><ChevronRight/></Button>
      </div>
    </div>}
    {occupato && <p role="status" className="text-xs text-muted-foreground">{t("Caricamento in corso…")}</p>}
    {errore && <p role="alert" className="text-xs text-destructive">{errore}</p>}
    {(foglio || occupato) && <div className="flex items-center justify-end gap-1">
      <Button type="button" size="sm" variant="ghost" onClick={annulla}>{t("Annulla")}</Button>
      {foglio && <Button type="button" size="sm" disabled={occupato} onClick={() => void esegui(async signal => {
        await onCarica(foglio.immagine, signal);
        signal.throwIfAborted();
        setFoglio(undefined);
      })}>{t("Ricalca questa pagina")}</Button>}
    </div>}
  </div>;
}
