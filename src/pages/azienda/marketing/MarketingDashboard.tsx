import { Ricevuti } from "@/components/portali/Condivisione";
/**
 * Cruscotto → Marketing (/azienda/marketing): quanti lead arrivano, quanti diventano contratti, cosa
 * aspetta una mossa e chi la deve fare.
 *
 * Rifatta il 23/12/2026 sullo scheletro delle altre dashboard: titolo, schede, periodo e filtri stanno
 * nella cornice (`CorniceCruscotti`), qui restano i riquadri. Prima erano sette schede dentro la
 * scheda, con gli stessi lead raccontati in tre avvisi e un «Pipeline in calo» acceso quasi sempre.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { CalendarDays, Coins, FileClock, FileSignature, Filter, KanbanSquare, ListChecks, Lock, Radio, Target, Timer, TrendingUp, UserPlus, UserX, WalletCards } from "lucide-react";
import { CommercialChannelReport } from "@/components/commercial/CommercialChannelReport";
import { AndamentoMarketing } from "@/components/cruscotto/marketing/AndamentoMarketing";
import { CommercialiMarketing } from "@/components/cruscotto/marketing/CommercialiMarketing";
import { FontiLead } from "@/components/cruscotto/marketing/FontiLead";
import { SectionErrorBoundary } from "@/components/cruscotto/SectionErrorBoundary";
import { alPosto, type PropsArea } from "@/components/dashboard/areaPronta";
import { PaginaCruscotto } from "@/components/dashboard/PaginaCruscotto";
import { ApriDettaglio, ApriPagina, Attesa, AvvisoDati, BarreConfronto, DaGuardare, DatoNonLetto, NumeroChiave, PaginaVuota, Pannello, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { SenzaAzienda } from "@/components/dashboard/SenzaAzienda";
import { DashboardFilters } from "@/components/marketing/dashboard/DashboardFilters";
import { tempo, usePercorsoLead } from "@/components/marketing/dashboard/PercorsoLead";
import { fmt } from "@/components/marketing/dashboard/utils";
import { ObiettiviVenditoriDialog } from "@/components/reporting/venditori/ObiettiviVenditoriDialog";
import { UpgradeScopriWall } from "@/components/subscription/UpgradeScopriBanner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { useAndamentoMarketing, useAttivitaTeam, useDaFareMarketing } from "@/hooks/useCruscottoMarketing";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { accessoNegato, useMarketingDashboard } from "@/hooks/useMarketingDashboard";
import { useMetaLeadNotifications } from "@/hooks/useMetaLeadNotifications";
import { useObiettiviVenditori } from "@/hooks/useObiettiviVenditori";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatEuroRiquadro } from "@/lib/controlloGestione/formatCG";
import { canaliInFila, daFareMarketing, fasiInFila, indirizzoLead, passiDelPercorso, righeCommerciali, urlMaiContattati, urlPreventiviInAttesa, type PassoPercorso, type RigaDaFare } from "@/lib/cruscotto/marketing";
import { intervalloInParole, urlReportistica, usePeriodoCruscotti } from "@/lib/cruscotto/periodoCruscotti";
import { TINTA_DI, type Tinta } from "@/lib/cruscotto/tinte";
import { variazionePercentuale } from "@/lib/kpi/definizioniComuni";
import { quotaPresenti } from "@/lib/kpi/presenze";
import { safeNumber } from "@/lib/numberUtils";

export default function MarketingDashboard() {
  return <AreaMarketing>{(area) => <PaginaCruscotto scheda="marketing" area={area} />}</AreaMarketing>;
}

export function AreaMarketing(props: PropsArea) {
  const { isScopriPlan } = useSubscriptionLimits({ includeUsageCounts: false });
  const { effectiveCompany } = useAuth();
  if (isScopriPlan) return <>{props.children(alPosto(<UpgradeScopriWall type="crm_pipeline" inline />))}</>;
  if (!effectiveCompany?.id) return <>{props.children(alPosto(<SenzaAzienda />))}</>;
  return <CruscottoMarketing companyId={effectiveCompany.id} {...props} />;
}

/** Avvisa quando arriva un lead dalle inserzioni, finché questa pagina è aperta. */
function AvvisiNuoviLead(): null {
  useMetaLeadNotifications();
  return null;
}

const PASSI: Record<PassoPercorso["id"], { nome: string; tinta: Tinta }> = {
  arrivati: { nome: "Lead arrivati", tinta: TINTA_DI.lead },
  contattati: { nome: "Contattati", tinta: TINTA_DI.chiamate },
  appuntamento: { nome: "Con un appuntamento", tinta: TINTA_DI.appuntamenti },
  preventivo: { nome: "Con un preventivo", tinta: TINTA_DI.preventivi },
  contratto: { nome: "Contratto firmato", tinta: TINTA_DI.contratti },
};

/** I primi nomi di una riga di «Da fare», da aprire subito. */
function Nomi({ voci }: { voci: RigaDaFare["voci"] }) {
  return (
    <ul className="mb-1.5 ml-[1.625rem] flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
      {voci.map((v) => (
        <li key={v.id} className="min-w-0 max-w-full">
          <Link to={v.url} className="block truncate rounded hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{v.testo}</Link>
        </li>
      ))}
    </ul>
  );
}

function CruscottoMarketing({ companyId, incorporata, children }: PropsArea & { companyId: string }) {
  const t = useT();
  const telefono = useIsMobile();
  const periodo = usePeriodoCruscotti();
  const numeri = useMarketingDashboard();
  const { data: stats, isLoading, filters, updateFilters, fonti, permissions: p, effectiveAssignedIds } = numeri;
  // Presenze e attività sono di tutta la persona: accanto a numeri di una fonte sola non tornerebbero.
  const conAttivita = filters.sources.length === 0 && !filters.pipelineId;
  const percorso = usePercorsoLead(filters, effectiveAssignedIds);
  const daFare = useDaFareMarketing(companyId, effectiveAssignedIds, filters.pipelineId);
  const attivita = useAttivitaTeam(companyId, periodo.da, periodo.a, effectiveAssignedIds, conAttivita);
  const andamento = useAndamentoMarketing(companyId, effectiveAssignedIds, filters, !telefono);
  const { data: staff = [] } = useCompanyStaffUsers(p.onlyAssigned ? null : companyId, "sales");
  const obiettivi = useObiettiviVenditori(periodo.da, periodo.a);
  const [obiettiviAperti, setObiettiviAperti] = useState(false);
  const conConfronto = useFeatureFlags().isFeatureEnabled("crm_channel_analytics");

  if (accessoNegato(numeri.error)) return <>{children(alPosto(<PaginaVuota icona={Lock}>{t("Non hai accesso a questi numeri.")}</PaginaVuota>))}</>;

  // ── Cosa può aprire chi guarda: un numero non porta mai a un «accesso negato» ──
  const apre = {
    lead: p.isAdmin || p.canViewMarketingContacts,
    appuntamenti: p.isAdmin || p.canViewMarketingAppointments,
    preventivi: p.isAdmin || p.canViewPreventivi,
    opportunita: p.isAdmin || p.canViewMarketingOpportunities,
    report: p.isAdmin || p.canViewMarketingReports || p.canViewSalesOs,
  };
  const persone = effectiveAssignedIds ?? [];
  const nomiStaff = staff.map((s) => ({ id: s.id, nome: [s.first_name, s.last_name].filter(Boolean).join(" ") || t("Senza nome") }));
  const nomePeriodo = periodo.preset === "custom" ? intervalloInParole(periodo.da, periodo.a) : t(periodo.nome);

  // ── Un avviso solo per tutto quello che non si è letto ────────────────
  const letture = [
    { nome: "i numeri del marketing", q: numeri },
    { nome: "il percorso dei lead", q: percorso },
    { nome: "le cose da fare", q: daFare },
    { nome: "l'attività dei commerciali", q: attivita },
    { nome: "l'andamento dei 12 mesi", q: andamento },
  ].filter(({ q }) => q.error && !q.data && !accessoNegato(q.error));

  const kpi = stats?.kpi;
  const prima = stats?.kpi_prev;
  const leadNuovi = safeNumber(kpi?.leads_new);
  const contratti = safeNumber(kpi?.contracts_won);
  const senzaEsito = safeNumber(kpi?.appointments_pending);
  const presenti = quotaPresenti({ presentati: safeNumber(kpi?.appointments_done), assenti: safeNumber(kpi?.appointments_no_show), senzaEsito });
  const aperte = safeNumber(kpi?.open_opps_count);

  const senzaFiltri = conAttivita && filters.assignedUserIds.length === 0;
  if (!incorporata && kpi && senzaFiltri && [kpi.leads_total, kpi.leads_new, kpi.appointments_set, kpi.contracts_won, kpi.open_opps_count].every((n) => !safeNumber(n))) {
    return (
      <>
        {children(alPosto(
          <PaginaVuota
            icona={TrendingUp}
            azione={apre.lead && <Button asChild size="sm"><Link to="/azienda/marketing/contatti"><UserPlus aria-hidden="true" className="h-4 w-4" />{t("Aggiungi il primo contatto")}</Link></Button>}
          >
            {t("Qui vedrai i lead che arrivano e quanti diventano contratti.")}
          </PaginaVuota>,
        ))}
      </>
    );
  }

  const nonLetto = { valore: "—", nota: t("dato non disponibile") };
  const sulPrima = (ora: number, era: number | null | undefined) => ({
    pct: variazionePercentuale(ora, era), nota: t("Rispetto al periodo precedente: {importo}", { importo: fmt(safeNumber(era)) }),
    prima: era == null ? undefined : fmt(era),
  });
  // La Reportistica non ha gli stessi filtri: ci si arriva solo quando i due conti riguardano le stesse persone.
  const urlVendite = apre.report && senzaFiltri && !effectiveAssignedIds ? urlReportistica("crm-vendite", periodo) : undefined;
  const urlLead = (fonte: readonly string[]) => (apre.lead ? indirizzoLead({ da: periodo.da, a: periodo.a, persone, fonti: fonte }) : undefined);
  const urlAperte = `/azienda/marketing/opportunita?status=open${persone.length === 1 ? `&assigned_to=${persone[0]}` : ""}${filters.pipelineId ? `&pipeline=${filters.pipelineId}` : ""}`;

  const totale = percorso.data?.totale;
  const passi = totale ? passiDelPercorso(totale) : [];
  const giorniVendita = totale?.giorni_vendita ?? null;
  const righeDaFare = daFare.data
    ? daFareMarketing(daFare.data, apre, t, new Date(), { persone, pipeline: filters.pipelineId })
      .map((r) => ({ ...r, sotto: !telefono && r.voci.length > 0 ? <Nomi voci={r.voci} /> : undefined }))
    : [];
  // La spesa delle campagne è dell'azienda: con un commerciale scelto il costo per lead non si può dire.
  const canali = canaliInFila(stats?.sources ?? [], { conSpesa: !effectiveAssignedIds });
  const fasi = fasiInFila(stats?.funnel ?? [], aperte);
  const righe = stats ? righeCommerciali({
    vendite: stats.sales_performance ?? [], lead: percorso.data?.commerciali, attivita: conAttivita ? attivita.data?.persone : undefined,
    callCenter: new Set(staff.filter((s) => s.roles?.length && s.roles.every((r) => r === "call_center")).map((s) => s.id)),
  }) : [];
  // L'obiettivo è di un mese intero: su altri periodi il confronto non vorrebbe dire niente.
  const daRaggiungere = periodo.preset === "month" && obiettivi.data
    ? new Map([...obiettivi.data].filter(([, o]) => o.fatturato > 0).map(([id, o]) => [id, o.fatturato]))
    : null;

  const aspettano = daFare.data;
  const senzaDaFare = accessoNegato(daFare.error);

  return (
    <>
      {children({
        sopra: !incorporata && <><AvvisiNuoviLead />{p.isAdmin && <Ricevuti azienda={companyId} />}</>,
        filtri: <DashboardFilters companyId={companyId} filters={filters} onUpdate={updateFilters} persone={p.onlyAssigned ? [] : nomiStaff} fonti={fonti} />,
        avviso: letture.length > 0 && (
          <AvvisoDati grave onRiprova={() => { for (const { q } of letture) void q.refetch(); }}>
            {t("Non riesco a leggere {cosa}.", { cosa: letture.map((l) => t(l.nome)).join(", ") })}
          </AvvisoDati>
        ),
        numeri: {
          lead: (
            <NumeroChiave
              icona={UserPlus} tinta={TINTA_DI.lead} nome={t("Lead nuovi")} attesa={isLoading} to={urlLead(filters.sources)}
              {...(!kpi ? nonLetto : { valore: fmt(leadNuovi), nota: nomePeriodo, variazione: sulPrima(leadNuovi, prima?.leads_new) })}
            />
          ),
          appuntamenti: (
            <NumeroChiave
              icona={CalendarDays} tinta={TINTA_DI.appuntamenti} nome={t("Appuntamenti")} attesa={isLoading} to={apre.appuntamenti ? "/azienda/marketing/calendario" : undefined}
              {...(!kpi ? nonLetto : {
                valore: fmt(safeNumber(kpi.appointments_set)),
                // La percentuale solo se quasi tutti hanno un esito: altrimenti si dice quanti mancano.
                nota: [nomePeriodo, presenti !== null ? t("{n}% presenti", { n: Math.round(presenti) }) : senzaEsito > 0 ? t("{n} senza esito", { n: senzaEsito }) : ""].filter(Boolean).join(" · "),
                variazione: sulPrima(safeNumber(kpi.appointments_set), prima?.appointments_set),
              })}
            />
          ),
          contratti: (
            <NumeroChiave
              icona={FileSignature} tinta={TINTA_DI.contratti} nome={t("Contratti firmati")} attesa={isLoading} to={urlVendite}
              {...(!kpi ? nonLetto : {
                valore: fmt(contratti),
                nota: [nomePeriodo, safeNumber(kpi.revenue) > 0 ? t("{importo} IVA esclusa", { importo: formatEuroRiquadro(safeNumber(kpi.revenue)) }) : ""].filter(Boolean).join(" · "),
                variazione: sulPrima(contratti, prima?.contracts_won),
              })}
            />
          ),
          opportunita: (
            <NumeroChiave
              icona={KanbanSquare} tinta={TINTA_DI.opportunita} nome={t("Opportunità aperte")} attesa={isLoading} to={apre.opportunita ? urlAperte : undefined}
              {...(!kpi ? nonLetto : {
                valore: fmt(aperte),
                nota: [t("A oggi"), safeNumber(kpi.pipeline_active_value) > 0 ? t("valgono {importo}", { importo: formatEuroRiquadro(safeNumber(kpi.pipeline_active_value)) }) : ""].filter(Boolean).join(" · "),
              })}
            />
          ),
          "valore-contratti": (
            <NumeroChiave
              icona={Coins} tinta={TINTA_DI.contratti} nome={t("Valore dei contratti")} attesa={isLoading} to={urlVendite}
              {...(!kpi ? nonLetto : {
                valore: formatEuroRiquadro(safeNumber(kpi.revenue)), nota: `${nomePeriodo} · ${t("IVA esclusa")}`,
                variazione: {
                  pct: variazionePercentuale(safeNumber(kpi.revenue), prima?.revenue),
                  nota: t("Rispetto al periodo precedente: {importo}", { importo: formatEuroRiquadro(safeNumber(prima?.revenue)) }),
                  prima: prima ? formatEuroRiquadro(safeNumber(prima.revenue)) : undefined,
                },
              })}
            />
          ),
          "valore-aperte": (
            <NumeroChiave
              icona={WalletCards} tinta={TINTA_DI.opportunita} nome={t("Valore delle opportunità")} attesa={isLoading} to={apre.opportunita ? urlAperte : undefined}
              {...(!kpi ? nonLetto : { valore: formatEuroRiquadro(safeNumber(kpi.pipeline_active_value)), nota: `${t("A oggi")} · ${t(aperte === 1 ? "{n} opportunità aperta" : "{n} opportunità aperte", { n: fmt(aperte) })}` })}
            />
          ),
          "da-contattare": !senzaDaFare && (
            <NumeroChiave
              icona={UserX} tinta={TINTA_DI.daFare} nome={t("Lead mai contattati")} attesa={daFare.isLoading} to={apre.lead ? urlMaiContattati(persone) : undefined}
              {...(!aspettano ? nonLetto : { valore: fmt(aspettano.lead_da_contattare.totale), nota: t("A oggi") })}
            />
          ),
          preventivi: !senzaDaFare && (
            <NumeroChiave
              icona={FileClock} tinta={TINTA_DI.preventivi} nome={t("Preventivi in attesa")} attesa={daFare.isLoading} to={apre.preventivi ? urlPreventiviInAttesa(persone) : undefined}
              {...(!aspettano ? nonLetto : {
                valore: fmt(aspettano.preventivi_in_attesa.totale),
                nota: safeNumber(aspettano.preventivi_in_attesa.valore) > 0
                  ? t("{importo} IVA esclusa", { importo: formatEuroRiquadro(safeNumber(aspettano.preventivi_in_attesa.valore)) })
                  : t("A oggi"),
              })}
            />
          ),
          "primo-contatto": !accessoNegato(percorso.error) && (
            <NumeroChiave
              icona={Timer} tinta={TINTA_DI.chiamate} nome={t("Primo contatto")} attesa={percorso.isLoading}
              {...(!totale ? nonLetto : totale.ore_presa_mediana === null
                ? { valore: "—", nota: `${nomePeriodo} · ${t("nessun lead contattato")}` }
                : { valore: tempo(totale.ore_presa_mediana), nota: `${nomePeriodo} · ${t("metà dei lead, entro questo tempo")}` })}
            />
          ),
        },
        pannelli: {
          percorso: !accessoNegato(percorso.error) && (
            <Pannello
              icona={Filter} tinta={TINTA_DI.contratti} titolo={t("Dal lead al contratto")} nota={nomePeriodo}
              azione={(
                <ApriDettaglio nome={t("Come si contano")}>
                  {t("Sono i lead arrivati nel periodo, seguiti fino a oggi. Per questo i contratti possono essere meno di quelli firmati nel periodo, che vengono anche da lead più vecchi. Il primo contatto è il tempo entro cui è stata sentita metà dei lead; la firma è la media dei giorni dall'arrivo.")}
                </ApriDettaglio>
              )}
            >
              {percorso.isLoading ? <Attesa righe={5} /> : !totale ? (
                <DatoNonLetto giaDetto testo={t("Il percorso dei lead non è stato letto.")} />
              ) : totale.arrivati === 0 ? (
                <Vuoto>{t("Nessun lead arrivato nel periodo.")}</Vuoto>
              ) : (
                <div className="flex flex-1 flex-col justify-between gap-3">
                  <BarreConfronto massimo={totale.arrivati} righe={passi.map((x) => ({ id: x.id, nome: t(PASSI[x.id].nome), tinta: PASSI[x.id].tinta, valore: x.valore, testo: fmt(x.valore), nota: x.quota === null ? undefined : `${x.quota}%` }))} />
                  {(totale.ore_presa_mediana !== null || giorniVendita !== null) && (
                    <p className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                      {totale.ore_presa_mediana !== null && <span>{t("Primo contatto dopo {tempo}", { tempo: tempo(totale.ore_presa_mediana) })}</span>}
                      {giorniVendita !== null && <span>{t(Math.round(giorniVendita) === 1 ? "Firma dopo {n} giorno" : "Firma dopo {n} giorni", { n: Math.round(giorniVendita) })}</span>}
                    </p>
                  )}
                </div>
              )}
            </Pannello>
          ),
          "da-fare": !accessoNegato(daFare.error) && (
            <Pannello icona={ListChecks} tinta={TINTA_DI.daFare} titolo={t("Da fare adesso")} nota={filters.sources.length > 0 ? t("di tutte le fonti") : undefined}>
              {daFare.error && !daFare.data
                ? <DatoNonLetto giaDetto testo={t("Non riesco a controllare tutto: potrebbe esserci qualcosa da sistemare.")} />
                : <DaGuardare voci={righeDaFare} attesa={daFare.isLoading} vuoto={t("Niente da sistemare adesso.")} />}
            </Pannello>
          ),
          canali: (isLoading || stats) && (
            <Pannello icona={Radio} tinta={TINTA_DI.lead} titolo={t("Da dove arrivano i lead")} nota={nomePeriodo} azione={apre.report && <ApriPagina to={urlReportistica("crm-vendite", periodo)}>{t("Reportistica")}</ApriPagina>}>
              {isLoading ? <Attesa righe={4} /> : canali.length === 0 ? <Vuoto>{t("Nessun lead arrivato nel periodo.")}</Vuoto> : (
                <FontiLead righe={canali} url={(fonte) => urlLead([fonte])} />
              )}
            </Pannello>
          ),
          fasi: (isLoading || stats) && (
            <Pannello icona={KanbanSquare} tinta={TINTA_DI.opportunita} titolo={t("Opportunità aperte per fase")} nota={t("a oggi")} azione={apre.opportunita && <ApriPagina to={urlAperte}>{t("Vedi tutte")}</ApriPagina>}>
              {isLoading ? <Attesa righe={4} /> : fasi.length === 0 ? <Vuoto>{t("Nessuna opportunità aperta.")}</Vuoto> : (
                <BarreConfronto
                  righe={fasi.map((f) => ({
                    id: f.id, valore: f.quante, testo: fmt(f.quante), nota: f.valore > 0 ? formatEuroRiquadro(f.valore) : undefined,
                    nome: f.altre ? t("Altre {n} fasi", { n: f.altre }) : f.id === "senza-fase" ? t("Senza fase") : f.nome,
                  }))}
                />
              )}
            </Pannello>
          ),
          andamento: !telefono && !accessoNegato(andamento.error) && (
            <SectionErrorBoundary sectionName={t("Andamento")}>
              <AndamentoMarketing mesi={andamento.data} attesa={andamento.isLoading} errore={!!andamento.error && !andamento.data} apreIContatti={apre.lead} />
            </SectionErrorBoundary>
          ),
          persone: (isLoading || stats) && (
            <SectionErrorBoundary sectionName={t("I commerciali")}>
              <CommercialiMarketing
                righe={righe}
                periodo={nomePeriodo}
                attesa={isLoading || percorso.isLoading || attivita.isLoading}
                conAttivita={conAttivita}
                obiettivi={daRaggiungere?.size ? daRaggiungere : null}
                onScegli={p.onlyAssigned || incorporata ? undefined : (id) => updateFilters({ assignedUserIds: [id] })}
                azione={p.isAdmin && (
                  <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs max-sm:hidden print:hidden" onClick={() => setObiettiviAperti(true)}>
                    <Target aria-hidden="true" className="h-3.5 w-3.5" />{t("Obiettivi")}
                  </Button>
                )}
              />
            </SectionErrorBoundary>
          ),
          confronto: conConfronto && !telefono && (
            <CommercialChannelReport companyId={companyId} periodo={{ da: format(periodo.da, "yyyy-MM-dd"), a: format(periodo.a, "yyyy-MM-dd") }} />
          ),
        },
        finestre: p.isAdmin && <ObiettiviVenditoriDialog aperto={obiettiviAperti} onCambiaApertura={setObiettiviAperti} venditori={nomiStaff} />,
      })}
    </>
  );
}
