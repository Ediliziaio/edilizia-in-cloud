/**
 * «Completa al 34 %» con «Completa con Silvio» sulla pagina della commessa (31/10/2026,
 * fase 2, lotto 2.1). Il punteggio viene da `commesse_da_completare` (una chiamata, solo
 * questa commessa); se la funzione non c'è ancora resta il pulsante, senza il numero.
 * 23/12/2026 (richiesta dell'utente): non è più una riga a sé ma una pillola nella testata, accanto a
 * «Modifica»; cosa manca, «Completa con Silvio» e le impostazioni si aprono al clic.
 * Non si vede a commessa completa, chiusa, senza permesso o con l'interruttore spento.
 */
import { Suspense, useState } from "react";
import { lazyWithRetry as lazy } from "@/lib/lazyWithRetry";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ChevronDown, Settings, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { Cerchio } from "@/components/orders/RiquadroNumero";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { cosaManca, leggiDaCompletare, type CommessaDaCompletare } from "@/lib/silvio-commessa/daCompletare";
import { useCreaConSilvioAttivo } from "./useCreaConSilvioAttivo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const CreaConSilvioDialog = lazy(() => import("./CreaConSilvioDialog"));

export function CompletaConSilvio({ orderId, companyId, orderCode, puoModificare, chiusa, leggi = leggiDaCompletare }: {
  orderId: string;
  companyId: string | null | undefined;
  orderCode?: string | null;
  puoModificare: boolean;
  /** Commessa completata o annullata: niente da completare. */
  chiusa?: boolean;
  leggi?: (companyId: string, opz: { orderId: string }) => Promise<CommessaDaCompletare[]>;
}) {
  const t = useT();
  const { user } = useAuth();
  const permessi = usePermissions();
  const attivo = useCreaConSilvioAttivo(companyId) && puoModificare && !chiusa;
  const [aperto, setAperto] = useState(false);
  const [dettagli, setDettagli] = useState(false);
  const punteggio = useQuery({
    queryKey: ["silvio-commessa", "da-completare", companyId, orderId],
    enabled: attivo && !!companyId,
    retry: false,
    staleTime: 30_000,
    queryFn: async () => (await leggi(companyId!, { orderId }))[0] ?? null,
  });
  if (!attivo || !companyId || !user?.id) return null;
  const c = punteggio.data;
  if (c && c.punteggio >= 100) return null;

  const manca = c && c.mancano.length > 0 ? t("manca: {cosa}", { cosa: String(cosaManca(c.mancano) ?? "") }) : undefined;

  return (
    <>
      <Popover open={dettagli} onOpenChange={setDettagli}>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" size="sm" title={manca} aria-label={c ? t("Completa al {n} %", { n: c.punteggio }) : t("Completa con Silvio")} className="group h-8 gap-1.5 px-2.5 text-xs font-semibold text-[color:var(--blu)]">
            {c ? <Cerchio valore={c.punteggio} testo="" nome={t("Completezza della commessa")} colore="arancione" className="!h-[1.125rem] !w-[1.125rem]" />
              : <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden />}
            {/* Tablet: resta il numero, il titolo della commessa ha bisogno del posto. */}
            <span className="max-lg:hidden">{c ? t("Completa al {n} %", { n: c.punteggio }) : t("Completa con Silvio")}</span>
            {c && <span className="tabular-nums lg:hidden">{c.punteggio}%</span>}
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" role="region" aria-label={t("Completezza della commessa")} className="w-80 space-y-3 p-3 text-sm">
          {c ? (
            <div className="space-y-1.5">
              <p className="font-semibold text-foreground">{t("Completa al {n} %", { n: c.punteggio })}</p>
              <Progress value={c.punteggio} className="h-1.5" aria-hidden />
              {manca && <p className="text-xs text-muted-foreground">{manca}</p>}
            </div>
          ) : (
            <p className="text-muted-foreground">{t("Silvio può aggiungere quello che manca a questa commessa.")}</p>
          )}
          <Button type="button" size="sm" className="h-8 w-full gap-1" onClick={() => { setDettagli(false); setAperto(true); }}>
            <Sparkles className="h-4 w-4" aria-hidden />{t("Completa con Silvio")}
          </Button>
          {(permessi.isAdmin || permessi.canViewSettingsOrders) && (
            <Link to="/azienda/impostazioni/silvio-commesse" className="flex items-center justify-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
              <Settings className="h-3.5 w-3.5" aria-hidden />{t("Cosa fa Silvio da solo")}
            </Link>
          )}
        </PopoverContent>
      </Popover>
      {aperto && (
        <Suspense fallback={null}>
          <CreaConSilvioDialog open onOpenChange={setAperto} companyId={companyId} userId={user.id}
            orderId={orderId} etichettaCommessa={orderCode ?? null} />
        </Suspense>
      )}
    </>
  );
}
