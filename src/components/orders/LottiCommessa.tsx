import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/formatters";
import type { ColonnePrevisione } from "@/lib/orders/previsioneAFinire";
import { ArrowUpRight } from "lucide-react";
import { type ReactNode, useState, lazy, Suspense } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { leggiLotti, righeContratti, cent, type Lotto } from "@/lib/subappaltatori/quadroCantiere";
import { TabellaLotti } from "./QuadroCantiere";
import { ConfrontoSubappalto } from "./ConfrontoSubappalto";
const Fattura = lazy(() =>
  import("@/components/fatturazione/RiepilogoFatturaRicevuta").then((m) => ({
    default: m.RiepilogoFatturaRicevuta,
  })),
);
export function LottiCommessa({
  orderId,
  modifica, colonne, voce, celle,
}: {
  orderId: string;
  modifica: boolean;
  colonne: number;
  voce: ColonnePrevisione | null;
  celle: (valori: ColonnePrevisione) => ReactNode;
}) {
  const { user, effectiveCompany } = useAuth();
  const azienda = effectiveCompany?.id;
  const [fattura, apriFattura] = useState<string | null>(null);
  const [attivo, set] = useState<Lotto | null>(null);
  const [mostraSal, setMostraSal] = useState(true);
  const [aperto, apri] = useState(false);
  const q = useQuery({
    queryKey: [
      "order-supplier-payments",
      "lotti-ce",
      azienda,
      orderId,
      user?.id,
    ],
    enabled: !!azienda && !!user,
    queryFn: () => leggiLotti(supabase, azienda!, orderId),
    staleTime: 30000,
    retry: 1,
  });
  if (!azienda || !user) return null;
  const id = [azienda, user.id].join("-");
  const stato = (testo: ReactNode) => (
    <tr><td className="bg-muted/30 py-2 pl-7 text-xs text-muted-foreground" colSpan={colonne}>{testo}</td></tr>
  );
  if (q.isError) return stato(<button type="button" onClick={() => void q.refetch()}>Contratti non disponibili · Riprova</button>);
  if (q.isLoading) return stato(<span role="status">Caricamento contratti…</span>);
  if (!q.data?.length) return voce?.consuntivo ? null : stato("Nessun contratto collegato alla commessa.");
  const righe = righeContratti(q.data);
  const scarto = voce?.consuntivo == null ? null : cent(voce.consuntivo - righe.reduce((s, r) => s + r.valori.consuntivo, 0));
  const preventivi = righe.every(r => r.valori.budget != null);
  const scartoBudget = !preventivi || voce?.budget == null ? null : cent(voce.budget - righe.reduce((s,r) => s + (r.valori.budget ?? 0), 0));
  return (
    <>
      {stato(<div className="flex flex-wrap items-center justify-between gap-2 pr-3">
        <button type="button" className="font-medium text-primary hover:underline" aria-expanded={mostraSal}
          onClick={() => setMostraSal(v=>!v)}>{mostraSal ? "▾" : "▸"} {righe.length === 1 ? "1 contratto" : righe.length+" contratti"} · Budget, SAL e residuo</button>
        <button type="button" className="font-medium text-primary hover:underline" onClick={() => apri(true)}>Offerte e pagamenti</button>
      </div>)}
      {mostraSal && righe.map(({lotto, valori}) => (
        <tr key={lotto.id} data-contratto={lotto.id} className="border-t bg-muted/20 text-xs hover:bg-blue-50/60 dark:hover:bg-muted">
          <th scope="row" className="py-1.5 pl-10 pr-2 text-left font-normal max-md:pl-5">
            <button type="button" className="inline-flex max-w-full items-center gap-1 text-left font-medium text-primary hover:underline"
              onClick={() => set(lotto)}>
              <span className="break-words">{lotto.nome}</span><ArrowUpRight aria-hidden="true" size={13} className="shrink-0"/>
            </button>
            <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] tabular-nums text-muted-foreground">
              <span>Offerta {lotto.offerta == null ? "—" : formatCurrency(lotto.offerta)}</span>
              <span>Contratto {formatCurrency(lotto.contratto)}</span>
              <span>SAL approvati {formatCurrency(lotto.approvato)}</span>
              <span>Fatturato {lotto.fatturato == null ? "—" : formatCurrency(lotto.fatturato)}</span>
              <span>Pagato SAL {formatCurrency(lotto.pagato)}</span>
            </span>
            {lotto.avvisi.length > 0 && <span className="ml-1 text-amber-700" title={lotto.avvisi.join(" · ")}>Da verificare</span>}
          </th>
          {celle(valori)}
        </tr>
      ))}
      {((scarto != null && scarto !== 0) || (scartoBudget != null && scartoBudget !== 0) || !preventivi) &&
        stato(<div role="status" className="text-amber-800">
          {!preventivi && <p>Budget mancante per uno o più contratti.</p>}
          {!!scartoBudget && <p>Budget della voce meno budget dei contratti · {formatCurrency(scartoBudget)}</p>}
          {!!scarto && <p>Costi della voce meno SAL approvati · {formatCurrency(scarto)}. Verifica squadre e fatture collegate.</p>}
        </div>)}
      <tr><td colSpan={colonne} className="p-0">
        <Dialog open={aperto} onOpenChange={apri}>
          <DialogContent className="grid-cols-[minmax(0,1fr)] max-h-[92dvh] w-[96vw] max-w-[1440px] overflow-auto">
            <DialogTitle>Confronto dei contratti</DialogTitle>
            <DialogDescription>Offerte, importi approvati, fatturati e pagati per lavorazione.</DialogDescription>
            <div className="ce23">
              <TabellaLotti key={id} preferenze={id} lotti={q.data} apri={set} fattura={apriFattura} />
            </div>
          </DialogContent>
        </Dialog>
      {fattura &&
        q.data?.some((r) => r.daClassificare.some((x) => x.id === fattura)) && (
          <Suspense fallback={<p role="status">Apertura fattura…</p>}>
            <Fattura
              companyId={azienda}
              fatturaId={fattura}
              onClose={() => {
                apriFattura(null);
                void q.refetch();
              }}
            />
          </Suspense>
        )}
      {attivo && q.data?.some((r) => r.id === attivo.id) && (
        <ConfrontoSubappalto mostraMargine
          titolo={attivo.nome}
          modifica={modifica}
          contrattoId={attivo.id}
          companyId={azienda}
          orderId={orderId}
          chiudi={() => set(null)}
        />
      )}
      </td></tr>
    </>
  );
}
