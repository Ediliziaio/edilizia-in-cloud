/**
 * CasellaMese — un mese di un cliente (o di un solo contratto): si vede a colpo
 * d'occhio se è pagato, e cliccandola si segna il pagamento senza aprire altro.
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { cn } from "@/lib/utils";
import { conPagamento, statoIncasso, unaTantum, type Casella, type IncassoRegistro, type VoceCasella } from "./contiServizi";
import { cifra, elencoPagamenti, eur, giornoMese, meseBreve, oggiLocale, meseEsteso, type ContrattoRiga, type Servizio } from "./formatoServizi";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const incassi = () => (supabase as any).from("aedix_service_billings");

interface VoceProps<T extends ContrattoRiga> {
  voce: VoceCasella<T>;
  periodo: string;
  servizio?: Servizio;
  onFatto: () => void;
  onDettagli: (c: T) => void;
  onChiudi: () => void;
}

/** Un servizio dentro il mese: quanto manca e il pulsante per segnarlo pagato. */
function VoceMese<T extends ContrattoRiga>({ voce: { contratto, incasso }, periodo, servizio, onFatto, onDettagli, onChiudi }: VoceProps<T>) {
  const dovuto = Number(incasso ? incasso.importo_dovuto : contratto.importo) || 0;
  const manca = Math.max(0, dovuto - (Number(incasso?.importo_incassato) || 0));
  const [importo, setImporto] = useState(String(manca));
  const [data, setData] = useState(oggiLocale);
  const entrato = Number(importo) || 0;
  /** Il giorno del pagamento più recente, anche se è stato registrato prima degli altri. */
  const saldato = incasso?.pagamenti?.map((p) => p.data).sort().at(-1) ?? incasso?.data_incasso;
  // Provvigioni e importi variabili: quanto è dovuto si sa solo mese per mese.
  const daCalcolare = !incasso && (contratto.billing_model === "provvigione" || dovuto === 0);
  // Per un annuale o una una-tantum «questo mese no» sposterebbe tutto l'anno.
  const saltabile = !incasso && !unaTantum(contratto) && (contratto.ricorrenza !== "annuale" || contratto.billing_model === "provvigione");

  // Si annulla solo se nessuno ha toccato il mese dopo: `scritto` è l'incassato lasciato da qui.
  const annulla = async (prima: IncassoRegistro | null, id: string, scritto: number) => {
    const { data: righe, error } = await (prima
      ? incassi().update({ importo_incassato: prima.importo_incassato, data_incasso: prima.data_incasso ?? null, stato: statoIncasso(Number(prima.importo_dovuto) || 0, Number(prima.importo_incassato) || 0), provvigione_importo: prima.provvigione_importo ?? 0 })
      : incassi().delete()).eq("id", id).eq("importo_incassato", scritto).select("id");
    if (error) toast.error("Non sono riuscito ad annullare", { description: messaggioErrore(error) });
    else if (!righe?.length) toast.error("Non annullato: il mese è stato modificato nel frattempo.");
    onFatto();
  };
  const scrivi = useMutation({
    mutationFn: async ({ pagato, esente }: { pagato: number; esente?: boolean }): Promise<string> => {
      const updated_at = new Date().toISOString();
      if (incasso) {
        // La riga letta potrebbe essere vecchia: si scrive solo se l'incassato è ancora quello a schermo.
        const { data: righe, error } = await incassi().update({ ...conPagamento(incasso, pagato, data), updated_at }).eq("id", incasso.id).eq("importo_incassato", incasso.importo_incassato).select("id");
        if (error) throw error;
        if (!righe?.length) throw new Error("Questo mese è stato modificato nel frattempo: riprova con i dati aggiornati.");
        return incasso.id;
      }
      const { data: riga, error } = await incassi().insert({
        service_client_id: contratto.id, periodo, importo_dovuto: esente ? 0 : dovuto, importo_incassato: pagato,
        data_incasso: pagato > 0 ? data : null, stato: statoIncasso(esente ? 0 : dovuto, pagato),
        provvigione_commerciale: contratto.commerciale ?? null, righe_provvigione: [], updated_at,
      }).select("id").single();
      if (error) throw error;
      return (riga as { id: string }).id;
    },
    onSuccess: (id, { pagato, esente }) => {
      onFatto();
      onChiudi();
      const totale = Math.round(((Number(incasso?.importo_incassato) || 0) + pagato) * 100) / 100;
      toast.success(pagato > 0 ? `${eur(pagato)} incassati da ${contratto.cliente_nome}` : `${meseEsteso(periodo)}: ${esente ? "niente da pagare" : "registrato da incassare"}`, {
        // Cliccabile anche col popup del cliente aperto, che spegne tutto il resto.
        style: { pointerEvents: "auto" },
        duration: 10_000,
        action: { label: "Annulla", onClick: () => void annulla(incasso, id, totale) },
      });
    },
    onError: (e: unknown) => { onFatto(); toast.error("Pagamento non salvato", { description: messaggioErrore(e) }); },
  });

  return (
    <div className="space-y-2 py-3 first:pt-0 last:pb-0">
      <div className="flex items-baseline justify-between gap-3">
        <p className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: servizio?.colore ?? "hsl(var(--chart-1))" }} />
          <span className="truncate">{servizio?.nome ?? "Servizio non trovato"}</span>
        </p>
        <span className="shrink-0 text-sm font-semibold tabular-nums">{daCalcolare ? "da calcolare" : eur(dovuto)}</span>
      </div>
      {daCalcolare ? (
        <p className="text-xs text-muted-foreground">{contratto.billing_model === "provvigione" ? "Per la provvigione serve il venduto del mese: scrivilo nel registro." : "L’importo cambia ogni mese: scrivilo nel registro."}</p>
      ) : dovuto === 0 && !Number(incasso?.importo_incassato) ? (
        <p className="text-xs text-muted-foreground">Questo mese non si paga.</p>
      ) : manca === 0 ? (
        <p className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400"><Check className="h-3.5 w-3.5" /> Pagato{saldato ? ` il ${giornoMese(saldato)}` : ""}</p>
      ) : (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); scrivi.mutate({ pagato: entrato }); }}>
          {incasso && Number(incasso.importo_incassato) > 0 && <p className="text-xs text-muted-foreground">Già incassati {eur(Number(incasso.importo_incassato))}, mancano {eur(manca)}.</p>}
          {!incasso && <p className="text-xs text-muted-foreground">Mese non ancora registrato.</p>}
          <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2">
            <Input type="number" inputMode="decimal" min={0} step="0.01" value={importo} onChange={(e) => setImporto(e.target.value)} aria-label="Importo entrato in euro" className="h-9" />
            <Input type="date" value={data} onChange={(e) => setData(e.target.value)} aria-label="Data del pagamento" className="h-9" />
          </div>
          {entrato > manca && <p className="text-xs text-orange-800 dark:text-orange-300">Sono {eur(entrato - manca)} in più di quanto manca.</p>}
          <Button type="submit" size="sm" className="w-full gap-1.5" disabled={entrato <= 0 || !data || scrivi.isPending}>
            {scrivi.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Segna {eur(entrato)} incassati
          </Button>
        </form>
      )}
      {incasso?.pagamenti && incasso.pagamenti.length > 1 && <p className="text-xs text-muted-foreground">{elencoPagamenti(incasso.pagamenti)}</p>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {!incasso && !daCalcolare && <button type="button" disabled={scrivi.isPending} onClick={() => scrivi.mutate({ pagato: 0 })} className="text-xs text-muted-foreground underline-offset-2 hover:underline">Non ha ancora pagato</button>}
        {saltabile && <button type="button" disabled={scrivi.isPending} onClick={() => scrivi.mutate({ pagato: 0, esente: true })} className="text-xs text-muted-foreground underline-offset-2 hover:underline">Questo mese non si paga</button>}
        <button type="button" onClick={() => { onChiudi(); onDettagli(contratto); }} className="ml-auto text-xs text-muted-foreground underline-offset-2 hover:underline">Apri il registro</button>
      </div>
    </div>
  );
}

interface Props<T extends ContrattoRiga> {
  casella: Casella<T>;
  nome: string;
  /** YYYY-MM: prima di questo mese un «dovuto» è in ritardo */
  meseCorrente: string;
  servizi: Map<string, Servizio>;
  onFatto: () => void;
  onDettagli: (c: T) => void;
  /** Mostra il nome del mese dentro la casella (scheda cliente, dove non c'è l'intestazione). */
  conMese?: boolean;
}

const ETICHETTA = { vuoto: "niente da pagare", manca: "da registrare", esente: "niente da pagare", dovuto: "da incassare", parziale: "pagato in parte", incassato: "pagato" } as const;

export function CasellaMese<T extends ContrattoRiga>({ casella, nome, meseCorrente, servizi, onFatto, onDettagli, conMese }: Props<T>) {
  const [aperta, setAperta] = useState(false);
  const { stato, dovuto, periodo, voci } = casella;
  // In parte: si mostra quanto è coperto, senza contare l'eccedenza di un altro servizio.
  const incassato = stato === "parziale" ? dovuto - casella.manca : casella.incassato;
  const tardi = periodo.slice(0, 7) < meseCorrente;
  const mese = conMese && <span className="text-[10px] font-medium uppercase opacity-70">{meseBreve(periodo)}</span>;
  const alta = conMese ? "h-11" : "h-7";
  if (stato === "vuoto") return (
    <div className={cn("flex flex-col items-center justify-center text-muted-foreground/60", alta)} role="img" aria-label={`${meseEsteso(periodo)}: ${ETICHETTA.vuoto}`}>
      {mese}<span className="h-1 w-1 rounded-full bg-muted-foreground/30" />
    </div>
  );
  const quota = dovuto > 0 ? Math.min(100, Math.round((incassato / dovuto) * 100)) : 0;
  return (
    <Popover open={aperta} onOpenChange={setAperta}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${nome}, ${meseEsteso(periodo)}: ${ETICHETTA[stato]}${tardi && (stato === "dovuto" || stato === "parziale") ? " in ritardo" : ""}${stato === "manca" || stato === "esente" ? "" : `, ${cifra(incassato)} di ${cifra(dovuto)} euro`}`}
          style={stato === "parziale" ? { backgroundImage: `linear-gradient(90deg, rgb(16 185 129 / .22) ${quota}%, transparent ${quota}%)` } : undefined}
          className={cn(
            alta, "flex w-full flex-col items-center justify-center rounded-md border border-transparent text-[13px] font-semibold leading-tight tabular-nums transition-shadow hover:ring-2 hover:ring-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
            stato === "incassato" && "bg-emerald-500/[0.14] text-emerald-800 dark:text-emerald-300",
            stato === "manca" && "!border-dashed !border-muted-foreground/40 font-normal text-muted-foreground",
            stato === "esente" && "bg-muted font-normal text-muted-foreground",
            stato === "dovuto" && (tardi ? "!border-red-300 bg-red-100 text-red-900 dark:!border-red-800 dark:bg-red-500/20 dark:text-red-200" : "bg-orange-100 text-orange-900 dark:bg-orange-500/20 dark:text-orange-200"),
            stato === "parziale" && (tardi ? "!border-red-400 text-red-900 dark:text-red-200" : "!border-orange-300 text-orange-900 dark:text-orange-200"),
          )}
        >
          {mese}
          {stato === "manca" ? <span className="whitespace-nowrap text-[10px] xl:text-[11px]">{conMese ? "—" : "da registrare"}</span>
            : stato === "esente" ? <span className="text-[11px]">non dovuto</span>
            : stato === "parziale" ? <span>{cifra(incassato)}<span className="font-normal opacity-90">/{cifra(dovuto)}</span></span>
            : <span className="inline-flex items-center gap-1">{stato === "incassato" && !conMese && <Check className="h-3 w-3" strokeWidth={3} />}{cifra(stato === "incassato" ? incassato : dovuto)}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[19rem] max-w-[calc(100vw-2rem)] p-3.5" collisionPadding={12}>
        <div className="mb-3 border-b pb-2">
          <p className="truncate text-sm font-semibold">{nome}</p>
          <p className="text-xs text-muted-foreground first-letter:uppercase">{meseEsteso(periodo)}</p>
        </div>
        <div className="divide-y">
          {voci.map((v) => (
            <VoceMese key={`${v.contratto.id}-${v.incasso?.importo_incassato ?? "nuovo"}`} voce={v} periodo={periodo} servizio={servizi.get(v.contratto.product_line_id)} onFatto={onFatto} onDettagli={onDettagli} onChiudi={() => setAperta(false)} />
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
