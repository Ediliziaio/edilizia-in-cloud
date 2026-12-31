/**
 * Cruscotto → Call center (/azienda/call-center): chi chiamare adesso, gli appuntamenti fissati e
 * com'è andata nel periodo.
 *
 * Rifatta il 23/12/2026 sullo scheletro delle altre dashboard: titolo, schede, periodo e operatore
 * stanno nella cornice (`CorniceCruscotti`), qui restano i riquadri. Prima aveva un periodo suo e
 * otto percentuali tutte uguali; cinque sono rimaste, ognuna accanto al numero a cui si riferisce.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, CalendarPlus, Filter, Headphones, Lock, PhoneCall, PhoneForwarded, PhoneOutgoing, Timer, UserPlus } from "lucide-react";
import { AppointmentDialog, type AppointmentData } from "@/components/appointments/AppointmentDialog";
import { AppuntamentiInArrivo } from "@/components/cruscotto/callcenter/AppuntamentiInArrivo";
import { CodaChiamate, nomeInCoda } from "@/components/cruscotto/callcenter/CodaChiamate";
import { FiltroMenu } from "@/components/dashboard/FiltroMenu";
import { alPosto, type PropsArea } from "@/components/dashboard/areaPronta";
import { PaginaCruscotto } from "@/components/dashboard/PaginaCruscotto";
import { ApriDettaglio, ApriPagina, Attesa, AvvisoDati, BarreConfronto, DatoNonLetto, NumeroChiave, PaginaVuota, Pannello, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { SenzaAzienda } from "@/components/dashboard/SenzaAzienda";
import { TabellaPersone, type ColonnaPersone } from "@/components/dashboard/TabellaPersone";
import { tempo } from "@/components/marketing/dashboard/PercorsoLead";
import { fmt } from "@/components/marketing/dashboard/utils";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { useAppuntamentiCallCenter, useCodaCallCenter, useLeadDiNessuno, useNumeriCallCenter, useNumeriOperatori, useOperatoriCallCenter, type NumeriCallCenter, type RigaCoda } from "@/hooks/useCallCenterDashboard";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { accessoNegato } from "@/hooks/useMarketingDashboard";
import { usePermissions } from "@/hooks/usePermissions";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { intervalloInParole, periodoPrima, urlReportistica, usePeriodoCruscotti } from "@/lib/cruscotto/periodoCruscotti";
import { TINTA_DI } from "@/lib/cruscotto/tinte";
import { variazionePercentuale } from "@/lib/kpi/definizioniComuni";
import { indicatori } from "@/lib/reporting/callCenterNumeri";

export default function CallCenterDashboard() {
  return <AreaCallCenter>{(area) => <PaginaCruscotto scheda="call-center" area={area} />}</AreaCallCenter>;
}

export function AreaCallCenter(props: PropsArea) {
  const companyId = useEffectiveCompanyId();
  if (!companyId) return <>{props.children(alPosto(<SenzaAzienda />))}</>;
  // Cambiando azienda si riparte da capo: l'operatore scelto è di quella di prima.
  return <CruscottoCallCenter key={companyId} companyId={companyId} {...props} />;
}

const giorno = (d: Date) => format(d, "yyyy-MM-dd");
const minuti = (m: number | null) => tempo(m === null ? null : m / 60);
/** «58%», solo se vuol dire qualcosa: chi fissa un appuntamento senza registrare la telefonata supererebbe il 100%. */
const quota = (parte: number, totale: number) => (parte > 0 && parte <= totale ? Math.round((parte / totale) * 100) : null);

interface RigaOperatore { id: string; nome: string; numeri: NumeriCallCenter | undefined }

function CruscottoCallCenter({ companyId, incorporata, children }: PropsArea & { companyId: string }) {
  const t = useT();
  const telefono = useIsMobile();
  const { user } = useAuth();
  const p = usePermissions();
  const queryClient = useQueryClient();
  const periodo = usePeriodoCruscotti();
  const [operatore, setOperatore] = useState<string | null>(null);
  const [daFissare, setDaFissare] = useState<RigaCoda | null>(null);

  const operatori = useOperatoriCallCenter();
  const squadra = operatori.data ?? [];
  const conTabella = squadra.length > 1 && !operatore && !telefono;

  const [da, a, oggi] = [giorno(periodo.da), giorno(periodo.a), giorno(new Date())];
  const giorniPrima = periodoPrima(periodo.da, periodo.a);
  const coda = useCodaCallCenter(operatore);
  const appuntamenti = useAppuntamentiCallCenter(operatore);
  const diOggi = useNumeriCallCenter(operatore, oggi, oggi);
  const numeri = useNumeriCallCenter(operatore, da, a);
  const prima = useNumeriCallCenter(operatore, giorno(giorniPrima.da), giorno(giorniPrima.a));
  const aTesta = useNumeriOperatori(conTabella ? squadra.map((o) => o.operatore_id) : [], da, a);
  const diNessuno = useLeadDiNessuno(p.isAdmin);

  if (accessoNegato(numeri.error)) return <>{children(alPosto(<PaginaVuota icona={Lock}>{t("Non hai accesso a questi numeri.")}</PaginaVuota>))}</>;
  if (!incorporata && p.isAdmin && operatori.data?.length === 0) {
    return (
      <>
        {children(alPosto(
          <PaginaVuota icona={Headphones} azione={<Button asChild size="sm"><Link to="/azienda/impostazioni/persone?tab=utenti">{t("Scegli chi telefona")}</Link></Button>}>
            {t("Nessuno ha ancora il ruolo Call center. Dallo a chi telefona ai clienti: qui vedrai chi deve chiamare e come sta andando.")}
          </PaginaVuota>,
        ))}
      </>
    );
  }

  // ── Un avviso solo per tutto quello che non si è letto ────────────────
  const letture = [
    { nome: "i numeri del call center", q: numeri },
    { nome: "chi chiamare", q: coda },
    { nome: "gli appuntamenti in arrivo", q: appuntamenti },
    { nome: "i nomi degli operatori", q: operatori },
    { nome: "i numeri di oggi", q: diOggi },
    { nome: "il periodo precedente", q: prima },
    { nome: "i lead senza operatore", q: diNessuno },
    ...aTesta.map((q) => ({ nome: "i numeri dei singoli operatori", q })),
  ].filter(({ q }) => q.error && !q.data && q.data !== 0);

  const nomi = new Map(squadra.map((o) => [o.operatore_id, o.nome || t("Senza nome")]));
  const nomePeriodo = periodo.preset === "custom" ? intervalloInParole(periodo.da, periodo.a) : t(periodo.nome);
  const n = numeri.data;
  const i = n && indicatori(n);
  const nonLetto = { valore: "—", nota: t("dato non disponibile") };
  const nota = (...parti: Array<string | null | false>) => [nomePeriodo, ...parti].filter(Boolean).join(" · ");
  const sulPrima = (ora: number, era: number | undefined) => ({ pct: variazionePercentuale(ora, era), nota: t("Rispetto al periodo precedente: {importo}", { importo: fmt(era ?? 0) }), prima: era === undefined ? undefined : fmt(era) });
  // La Reportistica conta tutto il team: con un operatore scelto porterebbe a numeri diversi.
  const urlChiamate = p.isAdmin && !operatore ? urlReportistica("calls", periodo) : undefined;
  const erano = prima.data && indicatori(prima.data).presenza;
  const conEsito = n ? n.svolti_presentati + n.svolti_assenti : 0;
  const senzaEsito = n ? n.svolti_totale - conEsito : 0;
  const raggiunti = n ? quota(n.contatti_raggiunti, n.contatti_chiamati) : null;
  const fissati = n ? quota(n.appuntamenti_fissati, n.contatti_raggiunti) : null;
  const subito = n ? quota(n.entro_5_min, n.lead_chiamati) : null;

  const righe: RigaOperatore[] = squadra
    .map((o, k) => ({ id: o.operatore_id, nome: o.nome || t("Senza nome"), numeri: aTesta[k]?.data }))
    .sort((x, y) => (y.numeri?.chiamate ?? -1) - (x.numeri?.chiamate ?? -1));
  const cella = (leggi: (x: NumeriCallCenter) => string) => (r: RigaOperatore) => (r.numeri ? leggi(r.numeri) : "—");
  const colonne: ColonnaPersone<RigaOperatore>[] = [
    { id: "chiamate", nome: t("Chiamate"), spiega: t("Chiamate registrate nel periodo"), cella: cella((x) => fmt(x.chiamate)) },
    { id: "raggiunti", nome: t("Raggiunti"), spiega: t("Contatti che hanno risposto almeno una volta"), cella: cella((x) => fmt(x.contatti_raggiunti)) },
    { id: "appuntamenti", nome: t("Appuntamenti"), spiega: t("Fissati nel periodo, senza quelli annullati"), cella: (r) => <strong className="font-bold">{cella((x) => fmt(x.appuntamenti_fissati))(r)}</strong> },
    { id: "presenti", nome: t("Presenti"), spiega: t("Clienti che si sono presentati, sugli appuntamenti con un esito"), cella: cella((x) => { const v = indicatori(x).presenza; return v === null ? "—" : `${Math.round(v)}%`; }) },
    { id: "lead", nome: t("Lead ricevuti"), spiega: t("Lead arrivati nel periodo e assegnati a questa persona"), cella: cella((x) => fmt(x.lead_assegnati)) },
    { id: "prima", nome: t("Prima chiamata"), spiega: t("Metà dei suoi lead è stata chiamata entro questo tempo"), cella: cella((x) => minuti(x.mediana_minuti)) },
  ];

  const aggiorna = () => queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("callcenter-") });
  const nuovoAppuntamento: AppointmentData | null = daFissare && {
    title: t("Appuntamento {nome}", { nome: nomeInCoda(daFissare) }), description: null, appointment_date: "", appointment_time: null,
    appointment_type: "generico", assigned_to: null, order_id: null, is_completed: false, contact_id: daFissare.contact_id,
  };

  // L'arretrato aspetta il suo turno anche nella coda: qui conta chi va chiamato adesso.
  const inCoda = coda.data?.conteggi;
  const arretrato = inCoda?.arretrato ?? 0;
  const daChiamare = (inCoda?.richiamo ?? 0) + (inCoda?.nuovo ?? 0) + (inCoda?.ritentare ?? 0);

  return (
    <>
      {children({
        filtri: squadra.length > 1 && (
          <FiltroMenu
            unica
            tutti={p.isAdmin ? t("Tutto il team") : t("I miei numeri")}
            voci={squadra.filter((o) => p.isAdmin || o.operatore_id !== user?.id).map((o) => ({ id: o.operatore_id, nome: nomi.get(o.operatore_id)! }))}
            scelte={operatore ? [operatore] : []}
            onCambia={([scelto]) => setOperatore(scelto ?? null)}
          />
        ),
        avviso: letture.length > 0 && (
          <AvvisoDati grave onRiprova={() => { for (const { q } of letture) void q.refetch(); }}>
            {t("Non riesco a leggere {cosa}.", { cosa: [...new Set(letture.map((l) => t(l.nome)))].join(", ") })}
          </AvvisoDati>
        ),
        numeri: {
          chiamate: (
            <NumeroChiave
              icona={PhoneOutgoing} tinta={TINTA_DI.chiamate} nome={t("Chiamate")} attesa={numeri.isLoading} to={urlChiamate}
              {...(!n || !i ? nonLetto : {
                valore: fmt(n.chiamate),
                nota: nota(n.chiamate === 0 ? t("nessuna registrata") : n.giorni_attivi > 1 && t("{n} al giorno", { n: (i.chiamateAlGiorno ?? 0).toLocaleString(intlCampo()) })),
                variazione: sulPrima(n.chiamate, prima.data?.chiamate),
              })}
            />
          ),
          raggiunti: (
            <NumeroChiave
              icona={PhoneCall} tinta={TINTA_DI.contatti} nome={t("Contatti raggiunti")} attesa={numeri.isLoading} to={urlChiamate}
              {...(!n ? nonLetto : {
                valore: fmt(n.contatti_raggiunti),
                nota: nota(raggiunti !== null ? t("{n}% dei {totale} chiamati", { n: raggiunti, totale: fmt(n.contatti_chiamati) }) : n.contatti_chiamati > 0 && t("su {n} chiamati", { n: fmt(n.contatti_chiamati) })),
                variazione: sulPrima(n.contatti_raggiunti, prima.data?.contatti_raggiunti),
              })}
            />
          ),
          appuntamenti: (
            <NumeroChiave
              icona={CalendarPlus} tinta={TINTA_DI.appuntamenti} nome={t("Appuntamenti fissati")} attesa={numeri.isLoading} to={p.isAdmin || p.canViewMarketingAppointments ? "/azienda/marketing/calendario" : undefined}
              {...(!n ? nonLetto : {
                valore: fmt(n.appuntamenti_fissati),
                nota: nota(fissati !== null && t("{n}% dei raggiunti", { n: fissati })),
                variazione: sulPrima(n.appuntamenti_fissati, prima.data?.appuntamenti_fissati),
              })}
            />
          ),
          presenti: (
            <NumeroChiave
              icona={CalendarCheck} tinta={TINTA_DI.presenti} nome={t("Clienti presenti")} attesa={numeri.isLoading}
              {...(!n || !i ? nonLetto : i.presenza !== null ? {
                valore: `${Math.round(i.presenza)}%`, nota: nota(t("{n} su {totale} con un esito", { n: fmt(n.svolti_presentati), totale: fmt(conEsito) }), erano != null && t("prima {valore}", { valore: `${Math.round(erano)}%` })),
              } : {
                // Se per quasi nessuno è scritto com'è andata, la percentuale non si dice: si dice quanti mancano.
                valore: "—", nota: nota(senzaEsito > 0 ? t(senzaEsito === 1 ? "{n} appuntamento senza esito" : "{n} appuntamenti senza esito", { n: fmt(senzaEsito) }) : t("nessun appuntamento svolto")),
              })}
            />
          ),
          "da-chiamare": (
            <NumeroChiave
              icona={PhoneForwarded} tinta={TINTA_DI.daFare} nome={t("Da chiamare adesso")} attesa={coda.isLoading}
              {...(!inCoda ? nonLetto : { valore: fmt(daChiamare), nota: arretrato > 0 ? t("più {n} di arretrato", { n: fmt(arretrato) }) : t("A oggi") })}
            />
          ),
          ricevuti: (
            <NumeroChiave
              icona={UserPlus} tinta={TINTA_DI.lead} nome={t("Lead ricevuti")} attesa={numeri.isLoading}
              {...(!n ? nonLetto : {
                valore: fmt(n.lead_assegnati), nota: nota(n.lead_assegnati > 0 && t("{n} già chiamati", { n: fmt(n.lead_chiamati) })),
                variazione: sulPrima(n.lead_assegnati, prima.data?.lead_assegnati),
              })}
            />
          ),
          "prima-chiamata": (
            <NumeroChiave
              icona={Timer} tinta={TINTA_DI.chiamate} nome={t("Prima chiamata")} attesa={numeri.isLoading} to={urlChiamate}
              {...(!n ? nonLetto : n.mediana_minuti === null
                ? { valore: "—", nota: nota(t("nessun lead chiamato")) }
                : { valore: minuti(n.mediana_minuti), nota: nota(t("metà dei lead, entro questo tempo")),
                  variazione: prima.data?.mediana_minuti == null ? undefined : { pct: variazionePercentuale(n.mediana_minuti, prima.data.mediana_minuti), piuEMeglio: false, nota: t("Rispetto al periodo precedente: {importo}", { importo: minuti(prima.data.mediana_minuti) }) } })}
            />
          ),
        },
        pannelli: {
          coda: (
            <CodaChiamate
              key={companyId + (operatore ?? "tutti")} filtro={operatore}
              coda={coda.data} attesa={coda.isLoading} oggi={diOggi.data} operatori={nomi} companyId={companyId} userId={user?.id}
              apreIContatti={p.isAdmin || p.canViewMarketingContacts} registra={!p.solaLettura} diNessuno={diNessuno.data ?? 0}
              onFissa={setDaFissare} onRegistrata={aggiorna}
            />
          ),
          appuntamenti: <AppuntamentiInArrivo appuntamenti={appuntamenti.data} attesa={appuntamenti.isLoading} apreIlCalendario={p.isAdmin || p.canViewMarketingAppointments} />,
          percorso: (
            <Pannello
              icona={Filter} tinta={TINTA_DI.lead} titolo={t("Dal lead all'appuntamento")} nota={nomePeriodo}
              azione={(
                <ApriDettaglio nome={t("Come si contano")}>
                  {t("Sono i lead arrivati nel periodo e assegnati al call center, seguiti fino a oggi. Per questo gli appuntamenti possono essere meno di quelli fissati nel periodo, che vengono anche da lead più vecchi. La prima chiamata è il tempo entro cui è stata chiamata metà dei lead.")}
                </ApriDettaglio>
              )}
            >
              {numeri.isLoading ? <Attesa righe={3} /> : !n ? (
                <DatoNonLetto giaDetto testo={t("Il percorso dei lead non è stato letto.")} />
              ) : n.lead_assegnati === 0 ? (
                <Vuoto>{t("Nessun lead ricevuto nel periodo.")}</Vuoto>
              ) : (
                <div className="flex flex-1 flex-col justify-between gap-3">
                  <BarreConfronto
                    massimo={n.lead_assegnati}
                    righe={[
                      { id: "ricevuti", tinta: TINTA_DI.lead, nome: t("Lead ricevuti"), valore: n.lead_assegnati },
                      { id: "chiamati", tinta: TINTA_DI.chiamate, nome: t("Chiamati"), valore: n.lead_chiamati },
                      { id: "appuntamento", tinta: TINTA_DI.appuntamenti, nome: t("Con un appuntamento"), valore: n.lead_con_appuntamento },
                    ].map((r, k) => {
                      const q = k > 0 ? quota(r.valore, n.lead_assegnati) : null;
                      return { ...r, testo: fmt(r.valore), nota: q === null ? undefined : `${q}%` };
                    })}
                  />
                  {n.mediana_minuti !== null && (
                    <p className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                      <span>{t("Prima chiamata dopo {tempo}", { tempo: minuti(n.mediana_minuti) })}</span>
                      <span>{subito === null ? t("nessuna entro 5 minuti") : t("{n}% entro 5 minuti", { n: subito })}</span>
                    </p>
                  )}
                </div>
              )}
            </Pannello>
          ),
          operatori: conTabella && (
            <Pannello icona={Headphones} tinta={TINTA_DI.squadra} titolo={t("Gli operatori")} nota={nomePeriodo} azione={(p.isAdmin || p.canViewMarketingReports || p.canViewSalesOs) && <ApriPagina to={urlReportistica("calls", periodo)}>{t("Reportistica")}</ApriPagina>}>
              <TabellaPersone chi={t("Operatore")} righe={righe} colonne={colonne} attesa={aTesta.some((q) => q.isLoading)} vuoto={t("Nessuna chiamata registrata nel periodo.")} onScegli={incorporata ? undefined : setOperatore} />
            </Pannello>
          ),
        },
        finestre: (
          <AppointmentDialog
            open={!!daFissare}
            onOpenChange={(aperto) => !aperto && setDaFissare(null)}
            initialData={nuovoAppuntamento}
            onSaved={() => { setDaFissare(null); void aggiorna(); }}
          />
        ),
      })}
    </>
  );
}
