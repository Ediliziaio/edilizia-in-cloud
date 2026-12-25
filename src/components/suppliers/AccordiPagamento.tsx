/**
 * L'accordo di pagamento del fornitore: la proposta si guarda, la conferma la
 * dà una persona.
 *
 * Due pezzi, la stessa regola:
 *  · `AccordiPagamentoPanel` — l'elenco dei fornitori senza accordo, ordinato
 *    per quanto vale (le rate aperte senza scadenza), con la conferma di uno o
 *    di molti in un gesto;
 *  · `AccordoPagamentoFornitore` — lo stesso, dentro la scheda di un
 *    fornitore, dove si vede anche l'accordo già scritto.
 *
 * Il «perché» è sempre in vista — «mediana 60 giorni su 14 fatture, tutte a
 * fine mese» — e dove le prove sono poche o discordi non c'è niente da
 * confermare: c'è scritto di chiedere al fornitore. Una data finta su una
 * fattura da ottantamila euro è peggio di una rata senza data.
 */
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CalendarClock, Check, Euro, HandCoins, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { ElencoVuoto, PannelloElenco, RigaNumeri, euro } from "@/components/suppliers/ElencoFornitoriPezzi";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { formatCurrency } from "@/lib/formatters";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { invalidaFornitori } from "@/lib/suppliers/cacheFornitori";
import {
  caricaProposte,
  confermaAccordi,
  daConfermare,
  payloadConferma,
  ridataRateSenzaData,
  riepilogoRidatazione,
  testoTermini,
  valoreInGioco,
  type ClientAccordi,
  type PropostaAccordo,
} from "@/lib/suppliers/accordiPagamento";

const db = supabase as unknown as ClientAccordi;

const dataBreve = (iso: string): string => {
  const [a, m, g] = iso.split("-");
  return g ? `${g}/${m}/${a}` : iso;
};

function Proposta({ p }: { p: PropostaAccordo }) {
  if (!daConfermare(p))
    return (
      <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-500">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        chiedi al fornitore
      </span>
    );
  return (
    <span className="font-medium">
      {testoTermini(p.proposta_giorni, p.proposta_fine_mese)}
      {p.proposta_metodo && (
        <span className="font-normal text-muted-foreground"> · {p.proposta_metodo}</span>
      )}
    </span>
  );
}

/** L'anteprima della ridatazione: cosa cambierebbe, prima di cambiarlo. */
function Ridatazione({
  companyId,
  fornitore,
  puoModificare,
}: {
  companyId: string;
  fornitore?: string | null;
  puoModificare: boolean;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [aperta, setAperta] = useState(false);
  const chiave = ["rate-senza-data-anteprima", companyId, fornitore ?? "tutti"];
  const anteprima = useQuery({
    queryKey: chiave,
    enabled: aperta && !!companyId,
    queryFn: () => ridataRateSenzaData(db, companyId, { fornitore, applica: false }),
  });
  const applica = useMutation({
    mutationFn: () => ridataRateSenzaData(db, companyId, { fornitore, applica: true }),
    onSuccess: (righe) => {
      toast({
        title:
          righe.length === 1
            ? "Una rata ha ricevuto la scadenza"
            : `${righe.length} rate hanno ricevuto la scadenza`,
        description: "Il totale dovuto non è cambiato.",
      });
      void queryClient.invalidateQueries({ queryKey: chiave });
      void queryClient.invalidateQueries({ queryKey: ["accordi-fornitori"] });
    },
    onError: (e) =>
      toast({ variant: "destructive", title: "Non ho ridatato niente", description: userErrorMessage(e) }),
  });

  if (!aperta)
    return (
      <Button size="sm" variant="outline" className="max-sm:h-auto max-sm:min-h-8 max-sm:max-w-full max-sm:whitespace-normal max-sm:py-1 max-sm:text-left" onClick={() => setAperta(true)}>
        <CalendarClock className="mr-1.5 h-4 w-4" />
        Rate senza scadenza: vedi cosa cambierebbe
      </Button>
    );

  const righe = anteprima.data ?? [];
  const r = riepilogoRidatazione(righe);
  return (
    <div className="space-y-2 rounded-xl border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">
          {anteprima.isLoading ? (
            <span className="inline-flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Guardo le rate senza scadenza…
            </span>
          ) : righe.length === 0 ? (
            "Nessuna rata senza scadenza da ridatare: niente da fare."
          ) : (
            <>
              {r.rate} {r.rate === 1 ? "rata" : "rate"} · {formatCurrency(r.importo)}
              <span className="font-normal text-muted-foreground">
                {" "}
                — {r.dallaFattura} dalla fattura, {r.dallAccordo} dall’accordo
              </span>
            </>
          )}
        </p>
        {righe.length > 0 && puoModificare && (
          <Button size="sm" disabled={applica.isPending} onClick={() => applica.mutate()}>
            {applica.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Metti queste scadenze
          </Button>
        )}
      </div>
      {anteprima.isError && (
        <Alert variant="destructive">
          <AlertDescription>{userErrorMessage(anteprima.error)}</AlertDescription>
        </Alert>
      )}
      {r.giaPagate > 0 && (
        <Alert>
          <AlertDescription>
            {r.giaPagate === 1
              ? "Una fattura si dichiara già pagata"
              : `${r.giaPagate} fatture si dichiarano già pagate`}
            : la scadenza è la data della fattura, ma il pagamento va verificato e
            registrato. Qui non si segna niente come pagato.
          </AlertDescription>
        </Alert>
      )}
      {righe.length > 0 && (
        <ul className="max-h-64 space-y-1 overflow-y-auto text-xs">
          {righe.map((x) => (
            <li key={`${x.fornitore_id ?? ""}-${x.fattura ?? ""}`} className="flex flex-wrap gap-x-2">
              <span className="font-medium">{x.fornitore ?? "—"}</span>
              <span className="text-muted-foreground">{x.fattura}</span>
              <span>{dataBreve(x.scadenza)}</span>
              <span className="tabular-nums">{formatCurrency(x.importo)}</span>
              {x.rate_prima > x.rate_dopo && (
                <Badge variant="outline">
                  {x.rate_prima} rate riunite in 1
                </Badge>
              )}
              {x.gia_pagata && <Badge variant="outline">dichiarata già pagata</Badge>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** L'elenco dei fornitori senza accordo, ordinato per quanto vale. */
export function AccordiPagamentoPanel({
  companyId,
  puoModificare = true,
}: {
  companyId?: string | null;
  puoModificare?: boolean;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [soloConRate, setSoloConRate] = useState(true);
  const [scelti, setScelti] = useState<string[]>([]);

  const proposte = useQuery({
    queryKey: ["accordi-fornitori", companyId],
    enabled: !!companyId,
    queryFn: () => caricaProposte(db, companyId as string, { soloSenzaAccordo: true }),
  });

  const elenco = useMemo(() => {
    const tutte = proposte.data ?? [];
    return soloConRate ? tutte.filter((p) => p.rate_senza_data > 0) : tutte;
  }, [proposte.data, soloConRate]);
  const confermabili = useMemo(() => elenco.filter(daConfermare), [elenco]);
  const totale = useMemo(() => valoreInGioco(proposte.data ?? []), [proposte.data]);

  const conferma = useMutation({
    mutationFn: (righe: PropostaAccordo[]) =>
      confermaAccordi(db, companyId as string, payloadConferma(righe)),
    onSuccess: (n) => {
      toast({
        title: n === 1 ? "Accordo salvato" : `${n} accordi salvati`,
        description: "Le prossime fatture senza scadenza nell’XML la prenderanno da qui.",
      });
      setScelti([]);
      void queryClient.invalidateQueries({ queryKey: ["accordi-fornitori"] });
      void queryClient.invalidateQueries({ queryKey: ["rate-senza-data-anteprima"] });
      void invalidaFornitori(queryClient);
    },
    onError: (e) =>
      toast({ variant: "destructive", title: "Non ho salvato niente", description: userErrorMessage(e) }),
  });

  if (!companyId) return null;
  if (proposte.isError)
    return (
      <Alert variant="destructive">
        <AlertDescription>{userErrorMessage(proposte.error)}</AlertDescription>
      </Alert>
    );

  const lettura = proposte.isLoading;
  const attesa = (v: string | number) => (lettura ? "…" : v);
  const sceltiRighe = elenco.filter((p) => scelti.includes(p.fornitore_id));
  const tutteScelte = confermabili.length > 0 && sceltiRighe.length === confermabili.length;
  return (
    <div className="space-y-3">
      <RigaNumeri
        numeri={[
          { icon: HandCoins, valore: attesa(totale.fornitori), etichetta: "Senza accordo", attenzione: totale.fornitori > 0 },
          { icon: CalendarClock, valore: attesa(totale.rate), etichetta: "Rate senza data", attenzione: totale.rate > 0 },
          { icon: Euro, valore: attesa(euro(totale.importo)), etichetta: "Importo rate" },
          { icon: Check, valore: attesa((proposte.data ?? []).filter(daConfermare).length), etichetta: "Proposte pronte" },
        ]}
      />

      <PannelloElenco
        titolo="Fornitori senza accordo di pagamento"
        conto={
          lettura ? "Leggo le scadenze dichiarate dalle fatture di ogni fornitore…" : (
            <>
              <strong className="text-foreground">{elenco.length}</strong>{" "}
              {elenco.length === 1 ? "fornitore" : "fornitori"}
              <span className="max-sm:sr-only"> senza accordo</span>
              {puoModificare && confermabili.length > 0 && (
                <button
                  type="button"
                  className="tap-compact -my-2 ml-2 py-2 font-medium text-foreground underline underline-offset-2"
                  onClick={() => setScelti(tutteScelte ? [] : confermabili.map((p) => p.fornitore_id))}
                >
                  {/* Testo corto fino al tablet: la riga non va a capo e l'elenco non si muove. */}
                  {tutteScelte ? "Deseleziona" : `Seleziona ${confermabili.length}`}
                  <span className="max-lg:sr-only">{" "}{confermabili.length === 1 ? "proposta" : "proposte"}</span>
                </button>
              )}
            </>
          )
        }
        azioni={
          <>
            {/* Prima del filtro: quando compare, il filtro non si sposta. Sul telefono ne prende il posto. */}
            {sceltiRighe.length > 0 && (
              <Button
                size="sm"
                disabled={conferma.isPending}
                aria-label={`Conferma ${sceltiRighe.length} ${sceltiRighe.length === 1 ? "accordo" : "accordi"}`}
                onClick={() => conferma.mutate(sceltiRighe)}
              >
                {conferma.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Check className="mr-1.5 h-4 w-4" />}
                <span>Conferma {sceltiRighe.length}<span className="max-sm:hidden"> {sceltiRighe.length === 1 ? "accordo" : "accordi"}</span></span>
              </Button>
            )}
            <Button
              size="sm"
              className={sceltiRighe.length > 0 ? "max-sm:hidden" : undefined}
              variant={soloConRate ? "scelta" : "outline"}
              aria-pressed={soloConRate}
              onClick={() => { setSoloConRate((v) => !v); setScelti([]); }}
            >
              Solo senza data
            </Button>
          </>
        }
      >
        {lettura ? (
          <div className="space-y-2 p-3">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-11 w-full" />)}
          </div>
        ) : elenco.length === 0 ? (
          <ElencoVuoto
            titolo="Nessun accordo da sistemare"
            testo={
              soloConRate && (proposte.data ?? []).length > 0
                ? "Nessun fornitore ha rate aperte senza scadenza."
                : "Tutti i fornitori con fatture hanno i loro termini di pagamento."
            }
          />
        ) : (
        <ul className="divide-y">
          {elenco.map((p) => {
            const pronta = daConfermare(p);
            return (
              <li key={p.fornitore_id}>
              {/* Tutta la riga è l'etichetta della casella: col dito si tocca ovunque. */}
              <label className={`flex items-start gap-x-3 px-3 py-2.5 text-sm ${puoModificare && pronta ? "cursor-pointer hover:bg-muted/40" : ""}`}>
                {puoModificare && (
                  <Checkbox
                    className="mt-0.5"
                    disabled={!pronta}
                    checked={scelti.includes(p.fornitore_id)}
                    aria-label={`Conferma l’accordo di ${p.fornitore}`}
                    onCheckedChange={(v) =>
                      setScelti((s) =>
                        v === true
                          ? [...new Set([...s, p.fornitore_id])]
                          : s.filter((x) => x !== p.fornitore_id),
                      )
                    }
                  />
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-x-4 gap-y-0.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-medium">{p.fornitore}</p>
                    <p className="text-xs text-muted-foreground">
                      {p.motivo}
                      {p.azzeccate !== null && p.azzeccate > 0 && p.azzeccate < p.prove && ` · ${p.azzeccate} su ${p.prove} coincidono`}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-x-6 text-xs max-sm:justify-between">
                    <span className="tabular-nums text-muted-foreground sm:w-44 sm:text-right">
                      {p.rate_senza_data > 0 &&
                        `${p.rate_senza_data} ${p.rate_senza_data === 1 ? "rata" : "rate"} · ${formatCurrency(p.importo_senza_data)}`}
                    </span>
                    <span className="sm:w-44"><Proposta p={p} /></span>
                  </div>
                </div>
              </label>
              </li>
            );
          })}
          </ul>
        )}
      </PannelloElenco>

      {/* Sempre: anche con tutti gli accordi confermati possono restare rate senza data. */}
      <Ridatazione companyId={companyId} puoModificare={puoModificare} />
    </div>
  );
}

/** Lo stesso, dentro la scheda di un fornitore. */
export function AccordoPagamentoFornitore({
  companyId,
  supplierId,
  puoModificare = true,
}: {
  companyId?: string | null;
  supplierId: string;
  puoModificare?: boolean;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const proposta = useQuery({
    queryKey: ["accordi-fornitori", companyId, supplierId],
    enabled: !!companyId && !!supplierId,
    queryFn: async () => {
      const righe = await caricaProposte(db, companyId as string, {
        fornitore: supplierId,
        soloSenzaAccordo: false,
      });
      return righe[0] ?? null;
    },
  });
  const conferma = useMutation({
    mutationFn: (p: PropostaAccordo) =>
      confermaAccordi(db, companyId as string, payloadConferma([p])),
    onSuccess: () => {
      toast({
        title: "Accordo salvato",
        description: "Le prossime fatture senza scadenza nell’XML la prenderanno da qui.",
      });
      void queryClient.invalidateQueries({ queryKey: ["accordi-fornitori"] });
      void invalidaFornitori(queryClient);
    },
    onError: (e) =>
      toast({ variant: "destructive", title: "Non ho salvato niente", description: userErrorMessage(e) }),
  });

  const p = proposta.data;
  if (!companyId || proposta.isLoading || proposta.isError || !p) return null;
  // Con l'accordo già scritto e nessuna rata orfana non c'è niente da dire:
  // i termini si leggono nella scheda, e la proposta sarebbe rumore.
  if (p.termini_giorni !== null && p.rate_senza_data === 0 && !daConfermare(p)) return null;

  const attuale = testoTermini(p.termini_giorni, p.termini_fine_mese);
  return (
    <section className="space-y-2 rounded-xl border bg-card px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-[color:var(--blu)]">
            <HandCoins className="h-4 w-4 text-orange-600 dark:text-orange-400" strokeWidth={1.75} aria-hidden="true" />
            Accordo di pagamento
          </h3>
          <p className="text-sm">
            {attuale ? (
              <>
                In anagrafica: <span className="font-medium">{attuale}</span>
              </>
            ) : (
              <span className="text-muted-foreground">
                Manca: le fatture senza scadenza restano fuori dallo scadenzario.
              </span>
            )}
          </p>
          <p className="text-xs text-muted-foreground">
            Dalle sue fatture: {p.motivo}
          </p>
          {p.rate_senza_data > 0 && (
            <p className="text-xs text-muted-foreground tabular-nums">
              {p.rate_senza_data} {p.rate_senza_data === 1 ? "rata aperta" : "rate aperte"} senza
              scadenza · {formatCurrency(p.importo_senza_data)}
            </p>
          )}
        </div>
        {daConfermare(p) && puoModificare && (
          <Button
            size="sm"
            disabled={conferma.isPending}
            onClick={() => conferma.mutate(p)}
          >
            {conferma.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            <Check className="mr-1.5 h-4 w-4" />
            Conferma {testoTermini(p.proposta_giorni, p.proposta_fine_mese)}
          </Button>
        )}
      </div>
      {p.rate_senza_data > 0 && (
        <Ridatazione
          companyId={companyId}
          fornitore={supplierId}
          puoModificare={puoModificare}
        />
      )}
    </section>
  );
}
