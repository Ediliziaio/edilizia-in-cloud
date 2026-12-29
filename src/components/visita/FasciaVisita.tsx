import { useEffect, useState, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import { useLocation } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { esciDallaVisita } from "@/lib/visita/rete";
import { CHIAVE_PULIZIA, paginaPersonale, visitaInCorso } from "@/lib/visita/visita";
import { chiudiVisitaRimasta, esitoVisita, pulisciDopoVisita } from "@/lib/visita/dopo";

let inLinea = 0;
const cambiata = new EventTarget();

function Barra({ className }: { className?: string }) {
  const visita = visitaInCorso()!;
  return (
    <div role="status" className={cn("flex min-h-9 items-center gap-2 bg-amber-100 px-3 py-0.5 text-sm text-amber-950", className)}>
      <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate max-md:text-xs">
        <strong className="font-semibold">{visita.testi.fascia}</strong>
        <span className="ml-2 max-md:hidden">{visita.testi.fino}</span>
      </span>
      <Button size="sm" variant="outline" onClick={() => esciDallaVisita()}
        className="h-7 shrink-0 border-amber-400 bg-white px-3 text-xs text-amber-950 hover:bg-amber-50 hover:text-amber-950">
        {visita.testi.esci}
      </Button>
    </div>
  );
}

/** Una riga in cima al gestionale e all'app Lavori: niente riquadri sopra le pagine. */
export function FasciaVisita() {
  const attiva = !!visitaInCorso();
  useEffect(() => {
    if (!attiva) return;
    inLinea++; cambiata.dispatchEvent(new Event("x"));
    return () => { inLinea--; cambiata.dispatchEvent(new Event("x")); };
  }, [attiva]);
  return attiva ? <Barra className="z-50 shrink-0 border-b border-amber-300 md:sticky md:top-0" /> : null;
}

/** Dove la pagina non ha la sua testata (editor a tutto schermo, caricamenti) la fascia sta in fondo. */
export function FasciaVisitaDiRiserva() {
  const [serve, setServe] = useState(true);
  useEffect(() => {
    const aggiorna = () => setServe(inLinea === 0);
    aggiorna();
    cambiata.addEventListener("x", aggiorna);
    return () => cambiata.removeEventListener("x", aggiorna);
  }, []);
  if (!visitaInCorso() || !serve) return null;
  return <Barra className="fixed inset-x-0 bottom-0 z-[9998] border-t border-amber-300 pb-[env(safe-area-inset-bottom)]" />;
}

/** Al posto di posta, chat e Silvio una frase: sono cose della persona, non del suo lavoro in azienda. */
export function SenzaPartiPersonali({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const visita = visitaInCorso();
  if (!visita || !paginaPersonale(pathname)) return <>{children}</>;
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-2 px-4 py-16 text-center">
      <EyeOff className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
      <p className="font-semibold">{visita.testi.personaleTitolo}</p>
      <p className="text-sm text-muted-foreground">{visita.testi.personale}</p>
    </div>
  );
}

/** Al ritorno: dice perché si è usciti e butta ciò che la visita ha lasciato sul disco. */
export function RitornoDallaVisita(): null {
  const t = useT();
  useEffect(() => {
    if (visitaInCorso()) return;
    void Promise.resolve().then(chiudiVisitaRimasta).catch((): void => undefined);
    try {
      if (localStorage.getItem(CHIAVE_PULIZIA)) void pulisciDopoVisita().catch((): void => undefined);
    } catch { /* memoria negata: non c'è niente da pulire */ }
    const esito = esitoVisita();
    if (esito === "scaduta") toast.info(t("La visita è finita. Stai di nuovo usando il tuo accesso."));
    else if (esito === "non_riuscita") toast.error(t("«Vedi come» non è disponibile in questo momento. Stai usando il tuo accesso."));
    else if (esito) toast.success(t("Sei tornato al tuo accesso."));
    // Solo all'apertura della pagina: la lingua può arrivare dopo, l'esito si legge una volta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
