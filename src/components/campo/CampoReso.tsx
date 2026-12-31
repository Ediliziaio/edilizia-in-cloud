/**
 * Il materiale avanzato torna in magazzino, direttamente dal cantiere (31/12/2026).
 *
 * L'elenco contiene solo ciò che è uscito per quel cantiere e non è già rientrato né consumato nei rapportini:
 * lo calcola il server, che ricontrolla le quantità all'invio. Passa dalla coda del telefono, quindi parte anche
 * registrato senza rete. Con la conferma del magazzino attiva è una richiesta, altrimenti rientra subito.
 */
import { useState } from "react";
import { Loader2, PackageCheck, Plus, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { formatoInputQuantita, QuantitaMateriale } from "@/components/campo/QuantitaMateriale";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useCampoDaRendere } from "@/hooks/campo/useCampoPrelievo";
import { useCodaCampo } from "@/hooks/campo/useCodaCampo";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { formatoQuantitaMagazzino, quantitaPrelievo } from "@/lib/campo/magazzino";
import type { ResoInCoda } from "@/lib/campo/resoInCoda";
import { PILLOLA } from "@/lib/campo/stileCampo";
import { syncQueue } from "@/lib/campo/sync-queue";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props { companyId: string; userId: string; orderId: string; nomeCantiere: string; conferma: boolean }

export function CampoReso(props: Props) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  return (
    <>
      <button type="button" className={cn(PILLOLA, "w-full text-primary")} onClick={() => setAperto(true)}>
        <Undo2 aria-hidden="true" className="size-4" />{t("Riporta in magazzino")}
      </button>
      <Sheet open={aperto} onOpenChange={setAperto}>
        <SheetContent side="bottom" className="mx-auto flex max-h-[calc(100dvh-env(safe-area-inset-top)-0.5rem)] max-w-2xl flex-col gap-0 overflow-hidden rounded-t-2xl px-0 pb-0 pt-3.5 sm:max-h-[88dvh]">
          <SheetHeader className="shrink-0 space-y-0.5 px-3 pb-2 pr-12 text-left sm:px-4">
            <SheetTitle className="text-base sm:text-lg">{t("Riporta in magazzino")}</SheetTitle>
            <SheetDescription className="break-words text-xs leading-snug">
              {props.nomeCantiere && <span className="block font-medium text-foreground">{props.nomeCantiere}</span>}
              {props.conferma ? t("Il magazzino conferma quando riceve il materiale.") : t("Il materiale torna subito disponibile in magazzino.")}
            </SheetDescription>
          </SheetHeader>
          {aperto && <ModuloReso {...props} chiudi={() => setAperto(false)} />}
        </SheetContent>
      </Sheet>
    </>
  );
}

function ModuloReso({ companyId, userId, orderId, nomeCantiere, conferma, chiudi }: Props & { chiudi: () => void }) {
  const t = useT();
  const online = useOnlineStatus();
  const elenco = useCampoDaRendere(companyId, orderId, true);
  const coda = useCodaCampo(companyId, userId, "reso");
  const [scelte, setScelte] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [invio, setInvio] = useState(false);

  // Ciò che aspetta sul telefono non è ancora arrivato al server: si toglie qui.
  const inCoda = new Map<string, number>();
  for (const voce of coda) if (voce.payload.order_id === orderId && voce.status !== "failed") {
    for (const riga of voce.payload.righe) inCoda.set(riga.stock_item_id, (inCoda.get(riga.stock_item_id) ?? 0) + riga.quantita);
  }
  const materiali = (elenco.data ?? [])
    .map(m => ({ ...m, rendibile: Number((Number(m.rendibile) - (inCoda.get(m.stock_item_id) ?? 0)).toPrecision(15)) }))
    .filter(m => m.rendibile > 0);
  const scelti = materiali.filter(m => scelte[m.stock_item_id] !== undefined);
  const erroreDi = (m: typeof materiali[number]) => {
    const quantita = quantitaPrelievo(scelte[m.stock_item_id] ?? "");
    if (!(quantita > 0)) return t("Inserisci una quantità maggiore di zero.");
    if (quantita > m.rendibile) return t("In cantiere ne restano {quantita}.", { quantita: `${formatoQuantitaMagazzino.format(m.rendibile)}${m.unita_misura ? ` ${m.unita_misura}` : ""}` });
  };
  const pronto = scelti.length > 0 && scelti.length <= 100 && !scelti.some(erroreDi) && !invio;
  const imposta = (id: string, valore: string) => setScelte(prima => ({ ...prima, [id]: valore }));
  const togli = (id: string) => setScelte(prima => Object.fromEntries(Object.entries(prima).filter(([chiave]) => chiave !== id)));

  const registra = async () => {
    if (!pronto) return;
    setInvio(true);
    try {
      const operationId = crypto.randomUUID();
      await syncQueue.enqueue<ResoInCoda>({
        type: "reso", operationId, dedupKey: operationId,
        payload: {
          company_id: companyId, user_id: userId, order_id: orderId, nomeCantiere, note: note.trim(),
          righe: scelti.map(m => ({ stock_item_id: m.stock_item_id, name: m.nome, unita: m.unita_misura, quantita: quantitaPrelievo(scelte[m.stock_item_id]) })),
        },
      });
      if (!online) toast.success(t("Reso in coda"));
      chiudi();
    } catch {
      toast.error(t("Non riesco a salvare il reso sul telefono. Riprova."));
      setInvio(false);
    }
  };

  return (
    <>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain border-t px-3 py-2 sm:px-4 sm:py-3">
        {elenco.data === undefined && !elenco.isError && (elenco.isPaused
          ? <p role="status" className="py-4 text-sm text-muted-foreground">{t("L’elenco del materiale non è sul telefono. Riprova quando torna la rete.")}</p>
          : <p role="status" className="flex items-center gap-2 py-4 text-sm text-muted-foreground"><Loader2 aria-hidden="true" className="size-4 animate-spin" />{t("Carico i materiali…")}</p>)}
        {elenco.isError && ((elenco.error as { code?: string }).code === "42501" ? (
          <p role="alert" className="py-4 text-sm text-muted-foreground">{t("Non lavori più su questo cantiere: il reso lo registra l’ufficio.")}</p>
        ) : (
          <div role="alert" className="flex items-center justify-between gap-2 text-sm">
            <span>{t("Impossibile aggiornare i materiali.")}</span>
            <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => void elenco.refetch()}>{t("Riprova")}</Button>
          </div>
        ))}
        {elenco.data !== undefined && materiali.length === 0 && (
          <div className="flex flex-col items-center gap-1 py-6 text-center text-sm text-muted-foreground">
            <PackageCheck aria-hidden="true" className="size-7 opacity-50" />
            <p>{t("Non c’è materiale da riportare per questo cantiere.")}</p>
          </div>
        )}
        <ul className="space-y-1.5">
          {materiali.map(m => {
            const id = m.stock_item_id;
            const scelto = scelte[id] !== undefined;
            const unita = m.unita_misura ? ` ${m.unita_misura}` : "";
            return (
              <li key={id} className={cn("rounded-xl border bg-card px-2.5 py-1.5", scelto && "border-primary")}>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-semibold leading-snug">{m.nome}</p>
                    <p className="mt-0.5 break-words text-xs text-muted-foreground">
                      {[t("Rimasti {quantita}", { quantita: `${formatoQuantitaMagazzino.format(m.rendibile)}${unita}` }), m.magazzino].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {scelto ? (
                    <Button type="button" variant="ghost" className="min-h-11 shrink-0 px-2 text-primary" disabled={invio}
                      aria-label={t("Riporta tutto: {nome}", { nome: m.nome })} onClick={() => imposta(id, formatoInputQuantita.format(m.rendibile))}>{t("Tutto")}</Button>
                  ) : (
                    <Button type="button" variant="outline" className="min-h-11 shrink-0 gap-1 px-2" disabled={invio}
                      aria-label={t("Riporta {nome}", { nome: m.nome })} onClick={() => imposta(id, formatoInputQuantita.format(Math.min(1, m.rendibile)))}>
                      <Plus aria-hidden="true" className="size-4" />{t("Aggiungi")}
                    </Button>
                  )}
                </div>
                {scelto && (
                  <div className="mt-1.5 rounded-lg bg-primary/5 p-1">
                    <QuantitaMateriale id={`reso-${id}`} articolo={{ name: m.nome, unita_misura: m.unita_misura }} valore={scelte[id]}
                      disponibile={m.rendibile} errore={erroreDi(m)} bloccata={invio} onChange={valore => imposta(id, valore)} onRemove={() => togli(id)} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {scelti.length > 0 && (
          <div className="space-y-1 pt-1">
            <Label htmlFor="reso-note" className="text-xs">{t("Note facoltative")}</Label>
            <Textarea id="reso-note" rows={2} value={note} disabled={invio} onChange={event => setNote(event.target.value)} className="min-h-14 text-base sm:text-sm" />
          </div>
        )}
      </div>
      <div className="shrink-0 space-y-1.5 border-t bg-background px-3 pb-[calc(.5rem+env(safe-area-inset-bottom))] pt-2 sm:px-4">
        {!online && scelti.length > 0 && <p role="status" className="text-xs text-muted-foreground">{t("Il reso parte quando torna la rete.")}</p>}
        <Button type="button" className="min-h-11 w-full gap-1.5" disabled={!pronto} onClick={() => void registra()}>
          {invio ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <Undo2 aria-hidden="true" className="size-4" />}
          {!online ? t("Metti in coda") : conferma ? t("Invia il reso") : t("Registra il reso")}
        </Button>
      </div>
    </>
  );
}
