import { useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { caricaPdfJsBrowser } from "@/lib/pdfjsBrowser";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Search,
} from "lucide-react";
import { campo, type Richiesta, type Scarica } from "./modello";
import { consegne } from "./consegne";

export function Anteprima({
  file,
  chiudi,
}: {
  file: { nome: string; blob: Blob };
  chiudi: () => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [pagina, vai] = useState(1),
    [totale, conta] = useState(0),
    [messaggio, set] = useState("Apertura PDF…");
  const download = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const link = URL.createObjectURL(file.blob);
    if (download.current) download.current.href = link;
    return () => URL.revokeObjectURL(link);
  }, [file]);
  useEffect(() => {
    let vivo = true,
      chiudiPdf: (() => void) | undefined;
    async function mostra() {
      const pdfjs = await caricaPdfJsBrowser();
      if (!vivo) return;
      set("Apertura PDF…");
      const bytes = await file.blob.arrayBuffer();
      if (!vivo) return;
      const task = pdfjs.getDocument({
        data: bytes,
        stopAtErrors: true,
      });
      chiudiPdf = () => {
        void task.destroy();
      };
      const doc = await task.promise;
      if (!vivo) return;
      conta(doc.numPages);
      const foglio = await doc.getPage(pagina);
      if (!vivo || !ref.current) return;
      const canvas = ref.current;
      const area = foglio.getViewport({ scale: 1 });
      const viewport = foglio.getViewport({
        scale: Math.min(1500 / area.width, 2200 / area.height),
      });
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await foglio.render({
        canvas,
        canvasContext: canvas.getContext("2d")!,
        viewport,
      }).promise;
      if (vivo) set("");
    }
    void mostra().catch(() => {
      if (vivo) set("Anteprima non disponibile. Puoi scaricare il file.");
    });
    return () => {
      vivo = false;
      chiudiPdf?.();
    };
  }, [pagina, file]);
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) chiudi();
      }}
    >
      <DialogContent className="flex h-[90dvh] max-w-3xl flex-col gap-3 overflow-hidden p-4">
        <DialogTitle className="break-all pr-9 text-base">
          {file.nome}
        </DialogTitle>
        <DialogDescription className="sr-only">
          Anteprima del documento consegnato
        </DialogDescription>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm">
            <Button
              size="icon"
              variant="outline"
              aria-label="Pagina precedente"
              disabled={pagina === 1}
              onClick={() => vai(pagina - 1)}
            >
              <ChevronLeft />
            </Button>
            {totale ? pagina + " / " + totale : "PDF"}
            <Button
              size="icon"
              variant="outline"
              aria-label="Pagina successiva"
              disabled={pagina >= totale}
              onClick={() => vai(pagina + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
          <Button asChild size="sm" variant="brand">
              <a ref={download} download={file.nome}>
                <Download />
                Scarica PDF
              </a>
          </Button>
        </div>
        <div
          className="min-h-0 flex-1 overflow-auto rounded-lg bg-muted p-2"
          key={pagina}
        >
          {messaggio && (
            <p role="status" className="p-5 text-center text-sm">
              {messaggio}
            </p>
          )}
          <canvas
            aria-label={"Pagina " + pagina}
            className={
              messaggio ? "hidden" : "mx-auto w-full bg-white shadow-sm"
            }
            ref={ref}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
export function Documenti({
  richieste,
  scarica,
  apri,
}: {
  richieste: Richiesta[];
  scarica: Scarica;
  apri: (id: string) => void;
}) {
  const [q, cerca] = useState(""),
    [tipo, filtra] = useState("");
  const tutti = consegne(richieste);
  const elenco = consegne(richieste, q, tipo);
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Documenti consegnati</h2>
        <span role="status" className="text-sm text-muted-foreground">
          {elenco.length} di {tutti.length}
        </span>
      </div>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <div className="relative">
          <Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Cerca documenti"
            className="bg-card pl-10"
            placeholder="File, servizio, pratica o partita IVA"
            value={q}
            onChange={(e) => cerca(e.target.value)}
          />
        </div>
        <select
          className={campo + " bg-card"}
          aria-label="Servizio dei documenti"
          value={tipo}
          onChange={(e) => filtra(e.target.value)}
        >
          <option value="">Tutti i servizi</option>
          {Array.from(
            new Map(tutti.map(({ r }) => [r.servizio, r.titolo])),
          ).map(([id, t]) => (
            <option key={id} value={id}>
              {t}
            </option>
          ))}
        </select>
      </div>
      {!elenco.length && (
        <Card className="p-6 text-center text-sm">
          {tutti.length
            ? "Nessun documento corrisponde alla ricerca."
            : "Qui troverai i documenti consegnati nelle tue pratiche."}
        </Card>
      )}
      {elenco.map(({ e, r }) => (
        <Card
          key={e.documento}
          className="flex flex-wrap items-center gap-3 p-4 text-sm"
        >
          <span className="rounded-xl bg-orange-50 p-3 text-orange-700">
            <FileText className="size-5" />
          </span>
          <div className="min-w-0 flex-auto basis-52">
            <p className="text-xs text-muted-foreground">
              {new Date(e.data).toLocaleDateString("it-IT")} · {e.mittente}
            </p>
            <strong className="break-all">{e.file}</strong>
            <p className="text-muted-foreground">{r.voce}</p>
            <button
              className="mt-1 flex items-center gap-1 text-xs font-medium hover:underline"
              onClick={() => apri(r.id)}
            >
              Pratica #{r.id.slice(0, 8).toUpperCase()}
              <ArrowRight size={13} />
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {/\.pdf$/i.test(e.file || "") && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void scarica(e.documento!, true)}
              >
                <Eye />
                Anteprima
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => void scarica(e.documento!)}
            >
              <Download />
              Scarica
            </Button>
          </div>
        </Card>
      ))}
    </section>
  );
}
