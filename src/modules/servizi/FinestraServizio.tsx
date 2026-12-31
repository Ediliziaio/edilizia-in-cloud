import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Package } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { eventoServizio, type Apertura } from "./apriServizio";
import type { Bozza } from "./Dettaglio";

const Modulo = lazy(() => import("./ModuloServizio"));
export function FinestraServizio({
  azienda,
  utente,
}: {
  azienda: string;
  utente: string;
}) {
  const [vista, apri] = useState<Apertura>();
  const [bozze, aggiorna] = useState(() => new Map<string, Bozza>());
  const [attesa, blocca] = useState(false);
  const focus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    function mostra(e: Event) {
      const d = (e as CustomEvent<Apertura>).detail;
      if (!d?.url?.startsWith("/azienda/servizi?")) return;
      focus.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      apri(d);
    }
    window.addEventListener(eventoServizio, mostra);
    return () => window.removeEventListener(eventoServizio, mostra);
  }, []);
  if (!vista) return null;
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !attesa) apri(undefined);
      }}
    >
      <DialogContent
        ampiezza="spazio"
        struttura="contenuta"
        overlayClassName="bg-slate-950/55 backdrop-blur-[3px]"
        className="h-[92dvh] sm:rounded-2xl p-0 gap-0 bg-muted"
        onPointerDownOutside={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          focus.current?.focus({ preventScroll: true });
        }}
      >
        <header className="flex items-center gap-3 pl-4 sm:pl-6 pr-14 py-4 border-b bg-card shrink-0">
          <span className="rounded-xl p-2.5 bg-orange-50 text-orange-600 hidden sm:block">
            <Package className="size-5" />
          </span>
          <div className="flex-1 min-w-0">
            <DialogTitle className="text-lg sm:text-xl font-bold tracking-tight">
              {vista.titolo}
            </DialogTitle>
            <DialogDescription className="sr-only">
              Informazioni, richiesta e aggiornamenti del servizio
            </DialogDescription>
          </div>
          <Link
            to="/azienda/servizi"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm flex items-center gap-1 font-medium text-muted-foreground hover:text-foreground shrink-0"
          >
            <span className="hidden sm:inline">Tutti i servizi</span>
            <span className="sm:hidden">Servizi</span>
            <ArrowUpRight className="size-4" />
          </Link>
        </header>
        <Suspense
          fallback={
            <p role="status" className="p-6">
              Apertura servizio…
            </p>
          }
        >
          <Modulo
            azienda={azienda}
            scope={azienda + ":" + utente}
            vista={vista}
            bozza={bozze.get(vista.url)}
            aggiorna={(b) =>
              aggiorna((prev) => {
                const next = new Map(prev);
                if (b) next.set(vista.url, b);
                else next.delete(vista.url);
                return next;
              })
            }
            blocca={blocca}
          />
        </Suspense>
      </DialogContent>
    </Dialog>
  );
}
