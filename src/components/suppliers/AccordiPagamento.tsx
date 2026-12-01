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
import { AlertTriangle, CalendarClock, Check, HandCoins, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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

/** Quante prove ha la proposta, in due parole. */
function Prove({ p }: { p: PropostaAccordo }) {
  if (p.prove === 0)
    return <span className="text-muted-foreground">nessuna prova</span>;
  return (
    <span>
      {p.prove} {p.prove === 1 ? "fattura" : "fatture"}
      {p.azzeccate !== null && p.azzeccate < p.prove && (
        <span className="text-muted-foreground"> · {p.azzeccate} coincidono</span>
      )}
    </span>
  );
}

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
      <Button size="sm" variant="outline" onClick={() => setAperta(true)}>
        <CalendarClock className="mr-1.5 h-4 w-4" />
        Rate senza scadenza: vedi cosa cambierebbe
      </Button>
    );

  const righe = anteprima.data ?? [];
  const r = riepilogoRidatazione(righe);
  return (
    <div className="space-y-2 rounded-lg border p-3">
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
  if (proposte.isLoading)
    return (
      <p className="inline-flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Leggo le scadenze dichiarate dalle fatture di ogni fornitore…
      </p>
    );
  if (proposte.isError)
    return (
      <Alert variant="destructive">
        <AlertDescription>{userErrorMessage(proposte.error)}</AlertDescription>
      </Alert>
    );

  const sceltiRighe = elenco.filter((p) => scelti.includes(p.fornitore_id));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
        <p>
          <HandCoins className="mr-1.5 inline h-4 w-4 text-primary" />
          <span className="font-semibold tabular-nums">{totale.fornitori}</span> fornitori senza
          accordo hanno rate aperte senza scadenza:{" "}
          <span className="font-semibold tabular-nums">{totale.rate}</span> rate per{" "}
          <span className="font-semibold tabular-nums">{formatCurrency(totale.importo)}</span>, che
          non cadono in nessun mese dello scadenzario.
        </p>
        <label className="flex shrink-0 items-center gap-2 text-xs">
          <Checkbox
            checked={soloConRate}
            onCheckedChange={(v) => setSoloConRate(v === true)}
          />
          solo chi ha rate senza scadenza
        </label>
      </div>

      <Ridatazione companyId={companyId} puoModificare={puoModificare} />

      {puoModificare && confermabili.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setScelti(
                scelti.length === confermabili.length
                  ? []
                  : confermabili.map((p) => p.fornitore_id),
              )
            }
          >
            {scelti.length === confermabili.length
              ? "Togli la selezione"
              : `Seleziona i ${confermabili.length} con una proposta`}
          </Button>
          <Button
            size="sm"
            disabled={sceltiRighe.length === 0 || conferma.isPending}
            onClick={() => conferma.mutate(sceltiRighe)}
          >
            {conferma.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            <Check className="mr-1.5 h-4 w-4" />
            Conferma {sceltiRighe.length || ""} {sceltiRighe.length === 1 ? "accordo" : "accordi"}
          </Button>
        </div>
      )}

      {elenco.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nessun fornitore senza accordo da sistemare.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {elenco.map((p) => {
            const pronta = daConfermare(p);
            return (
              <li key={p.fornitore_id} className="flex flex-wrap items-start gap-x-3 gap-y-1 p-2.5 text-sm">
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
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-medium">{p.fornitore}</span>
                    {p.rate_senza_data > 0 && (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {p.rate_senza_data} {p.rate_senza_data === 1 ? "rata" : "rate"} senza
                        scadenza · {formatCurrency(p.importo_senza_data)}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">{p.motivo}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1 text-xs">
                  <Proposta p={p} />
                  <Prove p={p} />
                  {pronta && puoModificare && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2"
                      disabled={conferma.isPending}
                      onClick={() => conferma.mutate([p])}
                    >
                      Conferma
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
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
    <section className="space-y-2 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <HandCoins className="h-4 w-4 text-primary" />
            Accordo di pagamento
          </h3>
          <p className="text-sm">
            {attuale ? (
              <>
                In anagrafica: <span className="font-medium">{attuale}</span>
              </>
            ) : (
              <span className="text-amber-700 dark:text-amber-500">
                Non è compilato: quando l’XML di una fattura non dichiara la scadenza, la rata
                nasce senza data e non cade in nessun mese dello scadenzario.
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
