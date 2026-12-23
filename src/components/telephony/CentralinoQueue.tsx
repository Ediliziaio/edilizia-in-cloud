import { ContenutoNumero } from "@/components/ui/riquadro-numero";
import { useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { queryKeys } from "@/lib/queryKeys";
import { Link, useSearchParams } from "react-router-dom";
import { Check, CheckCircle2, ChevronRight, Headset, PhoneOutgoing, PhoneMissed, PlugZap, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useCentralinoCalls } from "@/hooks/useCentralinoCalls";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { useVoiceLines } from "@/lib/centralinoLines";
import { callStatus } from "@/lib/centralinoCalls";
import { chiamatePerse, GIORNI_CHIAMATE_PERSE, numeroPulito, quandoChiamata, scadenzaRichiamo } from "@/lib/centralinoCoda";
import { annullaSentita, segnaSentita, useAttivitaPerse, type AttivitaPersa } from "@/lib/chiamatePerseAttivita";
import { closedCallbackStatuses, phoneForFishCallback, useFishCallbacks } from "@/lib/fishCallbacks";
import { useFishAssistanceActivities } from "@/lib/fishAssistanceActivities";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { needsOffice } from "@/components/silvio/SilvioAssistanceActivitiesView";
import { ASSISTANCE_REASON_LABELS } from "../../../shared/fish/assistance";
import { RichiamiCentralino } from "./RichiamiCentralino";
import { WebCallButton } from "./WebCallButton";

type Vista = "richiami" | "perse" | "assistenza";
/** Tetto di lettura per i tre giorni; se si raggiunge, il contatore lo dice con un «+». */
const MASSIMO_CHIAMATE = 1000;
const VISTE: Vista[] = ["richiami", "perse", "assistenza"];

function notaAttivita(aperte: AttivitaPersa[], io?: string) {
  if (!aperte.length) return null;
  if (aperte.some(a => a.assegnata === io)) return " · Attività assegnata a te";
  return aperte.some(a => a.assegnata) ? " · Attività assegnata a un collega" : " · Attività da assegnare";
}

/** Tutto quello che aspetta una persona: i contatori in alto sono anche i filtri dell'elenco. */
export function CentralinoQueue() {
  const t = useT();
  const company = useEffectiveCompanyId();
  const { user } = useAuth();
  const permissions = usePermissions();
  const [params, setParams] = useSearchParams();
  const vista = params.get("tab") === "richiami" ? "richiami" : VISTE.find(v => v === params.get("vista"));
  const vedeRichiami = permissions.isAdmin || permissions.canViewOrders;
  const vedeAssistenza = permissions.canViewTickets;

  const { statuses } = useTaskStatuses(vedeRichiami ? company : undefined);
  const chiusi = closedCallbackStatuses(statuses);
  const richiami = useFishCallbacks(company, { closedStatuses: chiusi }, vedeRichiami);
  const attivita = useAttivitaPerse(company, chiusi, vedeRichiami, { isAdmin: permissions.isAdmin, id: user?.id });
  const chiamate = useCentralinoCalls({ outcome: "all", days: GIORNI_CHIAMATE_PERSE }, MASSIMO_CHIAMATE, 30_000);
  const assistenza = useFishAssistanceActivities(vedeAssistenza);
  const linee = useVoiceLines(!permissions.solaLettura);

  // Finché non si sa chi ha già un richiamo, l'elenco sarebbe più lungo del vero.
  // Dopo un errore ogni nuovo tentativo torna «in attesa»: l'elenco resta, con l'avviso.
  const fallita = (q: { isError: boolean; isPending: boolean; errorUpdateCount: number }) => q.isError || (q.isPending && q.errorUpdateCount > 0);
  const incerte = vedeRichiami && (fallita(richiami) || fallita(attivita));
  const inAttesa = vedeRichiami && !incerte && [richiami, attivita].some(q => q.isPending && !fallita(q));
  const alTetto = (chiamate.data?.length ?? 0) >= MASSIMO_CHIAMATE;
  const perse = chiamate.data && !inAttesa ? chiamatePerse(
    chiamate.data, richiami.data?.map(r => phoneForFishCallback(r.notes)) ?? [], attivita.data?.filter(a => a.chiusa) ?? [],
  ) : undefined;
  const modificabili = (numero: string | null) => aperte(numero).filter(a => a.modificabile);
  const aperte = (numero: string | null) => attivita.data?.filter(a => a.daRegola && !a.chiusa && a.numero === numeroPulito(numero)) ?? [];

  // Attività della regola rimaste aperte senza una riga qui sopra: sentite al telefono, già fra i richiami o vecchie.
  const inElenco = new Set(perse?.map(p => numeroPulito(p.call.number)));
  const inCoda = new Set(richiami.data?.map(r => numeroPulito(phoneForFishCallback(r.notes))));
  const daChiudere = !perse ? [] : [...new Map(
    attivita.data?.filter(a => a.daRegola && !a.chiusa && a.modificabile && !inElenco.has(a.numero)).map(a => [a.numero, a]),
  ).values()].map(a => {
    const sentito = chiamate.data?.some(c => numeroPulito(c.number) === a.numero && callStatus(c.status) === "Completata" && c.date > a.creata)
      || attivita.data?.some(b => b.chiusa && b.numero === a.numero && b.quando > Date.parse(a.creata));
    return { ...a, nome: chiamate.data?.find(c => c.name && numeroPulito(c.number) === a.numero)?.name,
      motivo: sentito ? "Cliente già sentito" : inCoda.has(a.numero) ? "C’è già un richiamo in elenco" : `Persa: ${quandoChiamata(a.creata, intlCampo())}` };
  });

  const cache = useQueryClient();
  const aggiorna = () => {
    void cache.invalidateQueries({ queryKey: queryKeys.tasks.all });
    return cache.invalidateQueries({ queryKey: ["fish-callbacks", company] });
  };
  const segnando = useRef(false);
  const sentita = useMutation({
    meta: { silent: true },
    mutationFn: ({ numero }: { numero: string; testo: string }) => segnaSentita(company!, numeroPulito(numero), modificabili(numero).map(({ id, stato }) => ({ id, stato }))),
    onSuccess: (fatta, { testo }) => {
      toast.success(testo, { duration: 10_000, action: { label: "Annulla", onClick: () => {
        void annullaSentita(fatta).catch((errore: Error) => toast.error(errore.message)).finally(aggiorna);
      } } });
    },
    onError: (errore: Error) => toast.error(errore.message),
    onSettled: async () => { await aggiorna(); segnando.current = false; },
  });
  function segna(numero: string, testo = "Segnato come già sentito") {
    if (segnando.current) return;
    segnando.current = true;
    sentita.mutate({ numero, testo });
  }
  const puoSegnare = !permissions.solaLettura && (permissions.isAdmin || (permissions.canEditOrders && vedeRichiami));
  const pratiche = assistenza.data?.filter(needsOffice);
  const scaduti = richiami.data?.filter(r => scadenzaRichiamo(r.due_date)?.tono === "scaduto").length ?? 0;
  const oltre = (numero?: number, letti = 0) => numero === undefined ? undefined : `${numero}${letti >= 100 ? "+" : ""}`;

  const contatori: { id: Vista; titolo: string; nota: string; valore?: string; errore: boolean; icon: LucideIcon; tono: string; urgente?: boolean }[] = [
    ...(vedeRichiami ? [{
      id: "richiami" as const, titolo: "Richiami", icon: PhoneOutgoing, tono: "blu", urgente: scaduti > 0, errore: richiami.isError,
      nota: scaduti ? (scaduti === 1 ? "1 scaduto" : `${scaduti} scaduti`) : "promessi ai clienti",
      valore: oltre(richiami.data?.length, richiami.data?.length),
    }] : []),
    {
      id: "perse", titolo: "Chiamate perse", icon: PhoneMissed, tono: "arancio", urgente: true, errore: chiamate.isError,
      nota: daChiudere.length ? `+ ${daChiudere.length} da chiudere` : `ultimi ${GIORNI_CHIAMATE_PERSE} giorni`, valore: perse && `${perse.length}${alTetto ? "+" : ""}`,
    },
    ...(vedeAssistenza ? [{
      id: "assistenza" as const, titolo: "Assistenza", icon: Headset, tono: "blu", errore: assistenza.isError,
      nota: "per l’ufficio", valore: oltre(pratiche?.length, assistenza.data?.length),
    }] : []),
  ];

  function scegli(id: Vista) {
    setParams(prima => {
      const dopo = new URLSearchParams(prima);
      dopo.set("tab", "oggi");
      dopo.delete("richiamo");
      if (vista === id) dopo.delete("vista"); else dopo.set("vista", id);
      return dopo;
    }, { replace: true });
  }

  const mostra = (id: Vista) => !vista || vista === id;
  const tuttoFatto = !vista && perse?.length === 0 && !daChiudere.length && !alTetto && !incerte
    && (!vedeRichiami || richiami.data?.length === 0) && (!vedeAssistenza || pratiche?.length === 0);

  return (
    <div className="space-y-4">
      {linee.data?.length === 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-950 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-100">
          <PlugZap aria-hidden="true" className="size-4 shrink-0" />
          <p className="min-w-0 flex-1 basis-60">Nessun numero di telefono è collegato: le chiamate non arrivano ancora qui.<span className="md:hidden"> Si collega dal computer.</span></p>
          <Button asChild size="sm" className="max-md:hidden"><Link to="?tab=linee">Collega un numero</Link></Button>
        </div>
      )}

      <div role="group" aria-label="Filtra le cose da gestire" className="centralino-contatori">
        {contatori.map(({ id, titolo, nota, valore, errore, icon: Icon, tono, urgente }) => (
          <button key={id} type="button" className="eic-numero" data-colore={tono} data-cifra={urgente && valore && valore !== "0" ? "urgente" : undefined} aria-pressed={vista === id} onClick={() => scegli(id)}>
            <ContenutoNumero icon={Icon} valore={errore ? "!" : valore ?? "…"} etichetta={titolo} nota={errore ? "non disponibile" : nota} />
          </button>
        ))}
      </div>

      {/* Senza un numero collegato non è «tutto in ordine»: basta l'avviso in alto. */}
      {tuttoFatto && linee.data?.length === 0 ? null : tuttoFatto ? (
        <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-5 text-sm text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100">
          <CheckCircle2 aria-hidden="true" className="size-5 shrink-0" />
          <p><strong className="block">Tutto in ordine</strong>Nessuno aspetta di essere richiamato.</p>
        </div>
      ) : (
        <>
          {vedeRichiami && mostra("richiami") && <RichiamiCentralino mioId={user?.id} />}

          {mostra("perse") && (
            <section aria-labelledby="titolo-perse" className="space-y-2">
              <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
                <h2 id="titolo-perse" className="text-base font-semibold">Chiamate perse</h2>
                <Link to="?tab=chiamate&esito=missed" className="text-sm centralino-link underline underline-offset-4">Vedi nello storico</Link>
              </div>
              {incerte && perse && <p role="status" className="text-xs text-muted-foreground">Non riesco a leggere i richiami: alcune di queste chiamate potrebbero essere già seguite.</p>}
              {alTetto && <p role="status" className="text-xs text-muted-foreground">Ci sono moltissime chiamate: qui guardo le ultime {MASSIMO_CHIAMATE}. Per le altre apri lo storico.</p>}
              {chiamate.isError ? (
                <Avviso testo={t("Storico chiamate non disponibile. Riprova.")} riprova={() => void chiamate.refetch()} />
              ) : !perse ? (
                <p role="status" className="text-sm text-muted-foreground">{t("Caricamento…")}</p>
              ) : !perse.length ? !alTetto && (
                <p className="rounded-xl border bg-card px-3 py-3 text-sm text-muted-foreground">Nessuna chiamata persa da richiamare negli ultimi {GIORNI_CHIAMATE_PERSE} giorni.</p>
              ) : (
                <ul className="centralino-righe">
                  {perse.map(({ call, volte }, i) => (
                    <li key={call.kind + call.id} data-tono="arancio" className="centralino-riga centralino-riga-persa">
                      <PhoneMissed aria-hidden="true" className="size-4 shrink-0" />
                      <p className="centralino-chi">
                        <strong className="truncate">{call.name || call.number || t("Numero privato")}</strong>
                        {call.name && call.number && <span className="tabular-nums text-muted-foreground">{call.number}</span>}
                      </p>
                      <p className="centralino-nota text-muted-foreground">
                        {quandoChiamata(call.date, intlCampo())}{volte > 1 && ` · ${volte} tentativi`}
                        {notaAttivita(aperte(call.number), user?.id)}
                      </p>
                      <div className="centralino-azioni">
                        {call.number && !permissions.solaLettura && (
                          <WebCallButton phone={call.number} name={call.name} contactId={call.contactId} label="Richiama" {...(i === 0 && (!scaduti || vista === "perse") ? { variant: "default" as const } : { className: "centralino-richiama" })} ariaLabel={`Richiama ${call.name || call.number}`} />
                        )}
                        {call.number && puoSegnare && (
                          <Button size="sm" variant="outline" disabled={sentita.isPending} aria-label={`Già sentito ${call.name || call.number}`}
                            onClick={() => segna(call.number!)}>
                            <Check aria-hidden="true" className="mr-1.5 size-4" />Già sentito
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {daChiudere.length > 0 && (
                <>
                  <h3 className="pt-1 text-sm font-medium">Attività da chiudere</h3>
                  <ul className="centralino-righe">
                    {daChiudere.map(a => (
                      <li key={a.id} className="centralino-riga centralino-riga-persa">
                        <Check aria-hidden="true" className="size-4 shrink-0" />
                        <p className="centralino-chi">
                          <strong className="truncate">{a.nome || a.numero}</strong>
                          {a.nome && <span className="tabular-nums text-muted-foreground">{a.numero}</span>}
                        </p>
                        <p className="centralino-nota text-muted-foreground">{a.motivo}{notaAttivita(aperte(a.numero), user?.id)}</p>
                        <div className="centralino-azioni">
                          {puoSegnare && (
                            <Button size="sm" variant="outline" disabled={sentita.isPending} aria-label={`Chiudi l’attività di ${a.nome || a.numero}`} onClick={() => segna(a.numero, "Attività chiusa")}>
                              <Check aria-hidden="true" className="mr-1.5 size-4" />Chiudi attività
                            </Button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}

          {vedeAssistenza && mostra("assistenza") && (
            <section aria-labelledby="titolo-assistenza" className="space-y-2">
              <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
                <h2 id="titolo-assistenza" className="text-base font-semibold">{t("Da seguire in ufficio")}</h2>
                <Link to="?tab=attivita" className="text-sm centralino-link underline underline-offset-4">{t("Apri assistenza")}</Link>
              </div>
              {assistenza.isError ? (
                <Avviso testo={t("Pratiche non disponibili")} riprova={() => void assistenza.refetch()} />
              ) : !pratiche ? (
                <p role="status" className="text-sm text-muted-foreground">{t("Caricamento…")}</p>
              ) : !pratiche.length ? (
                <p className="rounded-xl border bg-card px-3 py-3 text-sm text-muted-foreground">{t("Nessuna pratica recente richiede il tuo intervento.")}</p>
              ) : (
                <ul className="centralino-righe">
                  {pratiche.map(c => (
                    <li key={c.id} data-tono="azzurro">
                      <Link to={c.ticket_id ? `/azienda/assistenza/${c.ticket_id}` : "?tab=attivita"} className="centralino-riga centralino-riga-pratica">
                        <Headset aria-hidden="true" className="size-4 shrink-0" />
                        <span className="centralino-chi">
                          <strong className="truncate">{c.customerName || t("Cliente da verificare")}</strong>
                          {c.problem && <span className="line-clamp-1 text-muted-foreground">{c.problem}</span>}
                        </span>
                        <span className="centralino-nota">{c.reason ? t(ASSISTANCE_REASON_LABELS[c.reason]) : t("Verifica l’appuntamento")}</span>
                        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground max-sm:hidden" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}

function Avviso({ testo, riprova }: { testo: string; riprova: () => void }) {
  const t = useT();
  return (
    <p role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
      {testo}<Button size="sm" variant="outline" onClick={riprova}>{t("Riprova")}</Button>
    </p>
  );
}
