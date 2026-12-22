import { useEffect, useState } from "react";
import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { usePortaNelPreventivatore } from "@/hooks/usePortaNelPreventivatore";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { lazyWithRetry as lazy } from "@/lib/lazyWithRetry";
import { idComputoValido } from "@/lib/computo/percorsiComputo";

const QuoteBuilder = lazy(
  () => import("@/pages/azienda/marketing/QuoteBuilder"),
);

export function ModificaPreventivoStorico() {
  const { id } = useParams();
  return id && idComputoValido(id) ? (
    <ApriNelPreventivatore key={id} id={id} />
  ) : (
    <NuovoPreventivoUnificato />
  );
}

/**
 * «Modifica» apre il preventivatore nuovo. Il vecchio editor resta solo per i preventivi che il nuovo non
 * riproduce al centesimo (totali scritti che non tornano con le voci): meglio quello che un totale diverso.
 */
function ApriNelPreventivatore({ id }: { id: string }) {
  const t = useT();
  const navigate = useNavigate();
  const { pronto, porta } = usePortaNelPreventivatore();
  const [vecchioEditor, setVecchioEditor] = useState(false);

  useEffect(() => {
    if (!pronto) return;
    let attivo = true;
    void (async () => {
      const { ImportiNonRiproducibili } = await import("@/lib/quotes/copiaInComputo");
      try {
        const { percorso, pagamentiDaRifare } = await porta(id);
        if (!attivo) return;
        if (pagamentiDaRifare) toast.warning(t("Controlla i pagamenti: le rate vanno reinserite nel preventivatore."), { duration: 10000 });
        navigate(percorso, { replace: true });
      } catch (e) {
        if (!attivo) return;
        if (e instanceof ImportiNonRiproducibili) { setVecchioEditor(true); return; }
        toast.error(t("Non riesco ad aprire il preventivo"), { description: messaggioErrore(e) });
        navigate(`/azienda/marketing/preventivi/${id}`, { replace: true });
      }
    })();
    return () => { attivo = false; };
    // Si apre una volta sola, quando permessi e funzioni sono pronti.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, pronto]);

  if (vecchioEditor) return <QuoteBuilder />;
  return (
    <div role="status" className="flex min-h-60 items-center justify-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {t("Apro il preventivo…")}
    </div>
  );
}

export function NuovoPreventivoUnificato() {
  const { search } = useLocation();
  return (
    <Navigate
      replace
      to={{ pathname: "/azienda/marketing/preventivi/nuovo", search }}
    />
  );
}
