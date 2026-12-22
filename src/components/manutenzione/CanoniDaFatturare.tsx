// src/components/manutenzione/CanoniDaFatturare.tsx
// I canoni maturati e non ancora fatturati. «Fattura» prepara la bozza col periodo già scritto:
// la manda sempre una persona. «Già fatturato» serve a chi l'ha fatta altrove.
import { useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CreaFatturaAssistenzaDialog } from "@/components/tickets/CreaFatturaAssistenzaDialog";
import { useAggiornaContratti, useGiaFatturato } from "@/hooks/useContrattoManutenzione";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { dataIt, type CanoneDaFatturare } from "@/lib/manutenzione/contratto";
import { formattaEuro } from "@/lib/orders/commesseGenerali";

/** `conCliente`: nell'elenco di tutti i contratti si dice di chi è. */
export function CanoniDaFatturare({ canoni, conCliente = false, primi = 3 }: { canoni: CanoneDaFatturare[]; conCliente?: boolean; primi?: number }) {
  const t = useT();
  const { solaLettura } = usePermissions();
  const aggiorna = useAggiornaContratti();
  const segna = useGiaFatturato();
  const [tutti, setTutti] = useState(false);
  const [scelto, setScelto] = useState<CanoneDaFatturare | null>(null);
  if (canoni.length === 0) return null;
  // Più contratti nella stessa pagina: si dice di quale è ogni canone.
  const conNome = new Set(canoni.map((c) => c.contratto_id)).size > 1 || canoni.some((c) => c.impianto_id);
  const visti = tutti ? canoni : canoni.slice(0, primi);

  const errore = (e: Error) => { toast.error(e.message || t("Salvataggio non riuscito")); };
  const giaFatturato = (c: CanoneDaFatturare) => segna.mutate({ contrattoId: c.contratto_id, fino: c.al }, {
    onSuccess: (prima) => {
      toast.success(t("Tolto dall'elenco"), { action: { label: t("Annulla"), onClick: () => segna.mutate({ contrattoId: c.contratto_id, fino: prima }, { onError: errore }) } });
    },
    onError: errore,
  });

  return (
    <>
      <ul aria-label={t("Canoni da fatturare")} className="divide-y">
        {visti.map((c) => {
          const periodo = `${dataIt(c.dal)} – ${dataIt(c.al)}`;
          return (
            <li key={`${c.contratto_id}-${c.dal}`} className="flex items-center gap-2 px-4 py-2 text-sm max-sm:px-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate">{conCliente ? c.cliente ?? c.nome_contratto : conNome ? c.nome_contratto : t("Canone da fatturare")}</span>
                <span className="block truncate text-xs text-muted-foreground">{conCliente ? `${periodo} · ${c.nome_contratto}` : periodo}</span>
              </span>
              <span className="shrink-0 font-medium tabular-nums">{formattaEuro(c.importo)}</span>
              {!solaLettura && <>
                <Button size="sm" variant="outline" className="h-8 shrink-0" aria-label={t("Fattura il canone {periodo}", { periodo })} onClick={() => setScelto(c)}>{t("Fattura")}</Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label={t("Altre azioni")}><MoreHorizontal className="h-4 w-4" aria-hidden="true" /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem disabled={segna.isPending} onSelect={() => giaFatturato(c)}>{t("Già fatturato, fino a questo compreso")}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>}
            </li>
          );
        })}
        {canoni.length > visti.length && (
          <li><button type="button" className="w-full px-4 py-2 text-left text-xs text-muted-foreground hover:underline max-sm:px-3" onClick={() => setTutti(true)}>{t("Mostra gli altri {n}", { n: canoni.length - visti.length })}</button></li>
        )}
      </ul>
      {scelto && (
        <CreaFatturaAssistenzaDialog
          open
          onOpenChange={(o) => { if (!o) setScelto(null); }}
          contrattoId={scelto.contratto_id}
          periodo={{ dal: scelto.dal, al: scelto.al }}
          customerId={scelto.cliente_id}
          customerName={scelto.cliente ?? t("Cliente")}
          defaultDescrizione={`Canone manutenzione — ${scelto.nome_contratto}`}
          defaultImporto={scelto.importo}
          defaultNota={`Rif. contratto ${scelto.nome_contratto}`}
          onCreated={aggiorna}
        />
      )}
    </>
  );
}
