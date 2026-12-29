/**
 * Cruscotto → Operativo (/azienda da computer): cosa succede in cantiere e in magazzino oggi e nei
 * prossimi giorni, e cosa è fermo. Niente soldi: stanno nell'Economico, con le loro regole.
 *
 * Rifatta il 23/12/2026 sullo scheletro delle altre dashboard: titolo, schede e aggiornamento li dà
 * la cornice comune (`CorniceCruscotti`), qui restano quattro riquadri. Prima la settimana era
 * raccontata in tre posti e un cantiere aperto contava solo nel primo giorno.
 * Sul telefono /azienda apre Attività: questa pagina è da scrivania.
 */
import { Link, Navigate } from "react-router-dom";
import { format, parseISO } from "date-fns";
import { CalendarDays, ClipboardCheck, Clock, HardHat, Headset, ListChecks, PackageX, Truck } from "lucide-react";
import { alPosto, type PropsArea } from "@/components/dashboard/areaPronta";
import { PaginaCruscotto } from "@/components/dashboard/PaginaCruscotto";
import { ControlliArretrati } from "@/components/dashboard/ControlliArretrati";
import { AvvisoDati, DaGuardare, DatoNonLetto, NumeroChiave, Pannello } from "@/components/dashboard/PezziCruscotti";
import { SenzaAzienda } from "@/components/dashboard/SenzaAzienda";
import { OnboardingChecklist } from "@/components/onboarding/OnboardingChecklist";
import { SpostaData } from "@/components/regia/AzioniRegia";
import { CommesseDaSeguire } from "@/components/regia/CommesseDaSeguire";
import { ProgrammaOperativo } from "@/components/regia/ProgrammaOperativo";
import { useAuth } from "@/contexts/AuthContext";
import { useAzioniRegia } from "@/hooks/useAzioniRegia";
import { usePermissions } from "@/hooks/usePermissions";
import { useProntezzaOperativa } from "@/hooks/useProntezzaOperativa";
import { useRegiaOperativa } from "@/hooks/useRegiaOperativa";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { COMPANY_APP_HOME } from "@/lib/auth/appHome";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { TINTA_DI } from "@/lib/cruscotto/tinte";
import { oggiRoma } from "@/lib/opportunitaAgenda";
import { daFareAdesso } from "@/lib/regia/daFareAdesso";
import { fonteDisponibile, type FonteRegia } from "@/lib/regia/sourceStatus";

export default function CompanyDashboard() {
  return <AreaOperativo>{(area) => <PaginaCruscotto scheda="operativo" area={area} />}</AreaOperativo>;
}

export function AreaOperativo(props: PropsArea) {
  const { isModuleEnabled, currentPlan, isLoading: planLoading } = useSubscriptionLimits({ includeUsageCounts: false });
  const { effectiveCompany } = useAuth();
  const soloMarketing = !planLoading && !!currentPlan && !isModuleEnabled("orders");
  // Chi ha solo il marketing non ha cantieri: la sua casa è un'altra.
  if (soloMarketing) return <>{props.children(alPosto(props.incorporata ? null : <Navigate to={COMPANY_APP_HOME} replace />))}</>;
  if (!effectiveCompany?.id) return <>{props.children(alPosto(<SenzaAzienda />))}</>;
  return <RegiaOperativa {...props} />;
}

/** Quello che si rilegge con «Riprova», col nome che vede chi usa la pagina. */
const LETTURE = [
  { id: "agenda", nome: "il programma" },
  { id: "approvazioni", nome: "le approvazioni dal cantiere" },
  { id: "merce", nome: "le consegne in ritardo" },
  { id: "commesse", nome: "le commesse" },
  { id: "documenti", nome: "i documenti delle email" },
  { id: "ticket", nome: "le assistenze" },
] as const;
const DA_FARE = ["approvazioni", "merce", "commesse", "documenti", "ticket"] as const;

function RegiaOperativa({ incorporata, children }: PropsArea) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const permessi = usePermissions();
  const r = useRegiaOperativa();
  const azioni = useAzioniRegia();
  const oggi = oggiRoma();
  const { fonti, fontiAgenda } = r;
  const prontezza = useProntezzaOperativa({
    companyId: effectiveCompany?.id ?? null, giorno: oggi,
    orderIds: r.daSeguire.slice(0, 8).map((c) => c.id), enabled: fonteDisponibile(fonti.commesse),
  });
  // le azioni dirette scrivono su commesse e ordini fornitore: stesso permesso dell'elenco commesse
  const puoModificare = (permessi.isAdmin || permessi.canEditOrders) && !permessi.solaLettura && !permessi.isLoading && !permessi.loadError;

  const riprova = (nomi: ReadonlyArray<keyof typeof fonti>) => () => { for (const nome of nomi) void r.aggiornaFonte(nome); };
  const rotta = (nome: (typeof LETTURE)[number]["id"]) => fonti[nome].status === "error"
    || (nome === "agenda" && Object.values(fontiAgenda).some((f) => f.status === "error"))
    || (nome === "commesse" && fonti.dettagli.status === "error");
  const nonLette = LETTURE.filter((x) => rotta(x.id));
  /** Un avviso solo: quello che è già in cima non si ripete, col suo bottone, in ogni riquadro. */
  const riprovaQui = (nomi: ReadonlyArray<(typeof LETTURE)[number]["id"]>) => (nomi.some(rotta) ? undefined : riprova(nomi));
  const soloPronti = <T,>(nome: keyof typeof fonti, valore: T) => (fonti[nome].status === "ready" ? valore : null);

  const settimana = t("prossimi 7 giorni");
  const numeri = [
    { id: "lavori", icona: HardHat, tinta: TINTA_DI.lavori, nome: t("Lavori in programma"), valore: r.numeri.lavori, fonte: fontiAgenda.lavoro, nota: settimana, to: "/azienda/calendario" },
    { id: "consegne", icona: Truck, tinta: TINTA_DI.consegne, nome: t("Consegne in arrivo"), valore: r.numeri.merce, fonte: fontiAgenda.merce, nota: settimana, to: "/azienda/ordini-acquisto" },
    { id: "appuntamenti", icona: CalendarDays, tinta: TINTA_DI.appuntamenti, nome: t("Appuntamenti"), valore: r.numeri.appuntamenti, fonte: fontiAgenda.appuntamento, nota: settimana, to: "/azienda/calendario" },
    { id: "ritardi", icona: Clock, tinta: TINTA_DI.ritardi, nome: t("Cantieri in ritardo"), valore: r.cantieriInRitardo, fonte: fonti.commesse, nota: t("oltre la fine lavori"), to: "/azienda/ordini", male: true },
    { id: "approvazioni", icona: ClipboardCheck, tinta: TINTA_DI.daFare, nome: t("Da approvare dal cantiere"), valore: r.daApprovare, fonte: fonti.approvazioni, nota: t("rapportini, ore e bolle"), to: "/azienda/attivita" },
    { id: "ordini-ritardo", icona: PackageX, tinta: TINTA_DI.ritardi, nome: t("Ordini fornitore in ritardo"), valore: r.merceInRitardo.totale, fonte: fonti.merce, nota: t("oltre la data di arrivo"), to: "/azienda/ordini-acquisto", male: true },
    { id: "assistenze", icona: Headset, tinta: TINTA_DI.squadra, nome: t("Assistenze aperte"), valore: r.numeri.ticket, fonte: fonti.ticket, nota: t("Clienti in attesa di una risposta"), to: "/azienda/assistenza" },
  ].filter((n) => n.fonte.status !== "denied");
  const manca = (f: FonteRegia) => (f.status === "partial" ? t("lettura parziale") : t("dato non disponibile"));

  const inRitardo = soloPronti("merce", r.merceInRitardo);
  const giornoBreve = (g: string) => format(parseISO(g), "d MMM", { locale: dateFnsCampo() });
  const daFare = daFareAdesso({
    approvazioni: soloPronti("approvazioni", r.daApprovare),
    consegneInRitardo: inRitardo?.totale ?? null,
    fornitori: puoModificare ? "" : (inRitardo?.voci ?? []).map((v) => t("{fornitore} (dal {data})", { fornitore: v.suppliers?.name || v.oda_number || t("Fornitore"), data: giornoBreve(v.expected_delivery_date) })).join(" · "),
    cantieriInRitardo: soloPronti("commesse", r.cantieriInRitardo),
    documenti: soloPronti("documenti", r.documentiDaConfermare),
    assistenze: soloPronti("ticket", r.numeri.ticket),
  }, t).map((riga) => riga.id !== "merce" || !puoModificare ? riga : {
    ...riga,
    // Chi può modificare gli ordini sposta la data da qui, senza aprirli uno per uno.
    sotto: (
      <ul className="mb-1.5 ml-[1.625rem] space-y-0.5">
        {(inRitardo?.voci ?? []).map((v) => (
          <li key={v.id} className="flex items-center gap-2 text-xs text-muted-foreground">
            <Link to={`/azienda/ordini-acquisto/${v.id}`} className="min-w-0 flex-1 truncate rounded hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" title={t("Apri l'ordine per registrare l'arrivo")}>
              {v.suppliers?.name || v.oda_number || t("Fornitore")} · {t("atteso il {data}", { data: giornoBreve(v.expected_delivery_date) })}
            </Link>
            <SpostaData
              etichetta={t("Sposta l'arrivo")}
              attuale={v.expected_delivery_date}
              inCorso={azioni.spostaArrivo.isPending && azioni.spostaArrivo.variables?.odaId === v.id}
              onScegli={(giorno) => azioni.spostaArrivo.mutate({ odaId: v.id, giorno })}
            />
          </li>
        ))}
      </ul>
    ),
  });
  // «Niente da sistemare» solo se si è letto tutto: altrimenti si dice cosa manca.
  const controllate = DA_FARE.filter((nome) => fonti[nome].status !== "denied");
  const daRileggere = controllate.filter((nome) => ["error", "partial"].includes(fonti[nome].status));
  const inLettura = controllate.some((nome) => fonti[nome].status === "loading");

  return (
    <>
      {children({
        sopra: !incorporata && <OnboardingChecklist />,
        avviso: nonLette.length > 0 && (
          <AvvisoDati grave onRiprova={riprova(nonLette.map((x) => x.id))}>
            {t("Non riesco a leggere {cosa}.", { cosa: nonLette.map((x) => t(x.nome)).join(", ") })}
          </AvvisoDati>
        ),
        numeri: Object.fromEntries(numeri.map((n) => [n.id, (
          <NumeroChiave
            key={n.id}
            icona={n.icona}
            tinta={n.tinta}
            nome={n.nome}
            valore={n.valore === null ? "—" : String(n.valore)}
            nota={n.valore === null ? manca(n.fonte) : n.nota}
            tono={n.male ? "male" : "neutro"}
            attesa={n.fonte.status === "loading"}
            to={n.to}
          />
        )])),
        pannelli: {
          "da-fare": controllate.length > 0 && (
            <Pannello icona={ListChecks} tinta={TINTA_DI.daFare} titolo={t("Da fare adesso")}>
              {daFare.length === 0 && !inLettura && daRileggere.length > 0 ? (
                <DatoNonLetto testo={t("Non riesco a controllare tutto: potrebbe esserci qualcosa da sistemare.")} onRiprova={riprovaQui(daRileggere)} giaDetto={!riprovaQui(daRileggere)} />
              ) : (
                <DaGuardare
                  voci={daFare}
                  attesa={daFare.length === 0 && inLettura}
                  vuoto={controllate.length === DA_FARE.length ? t("Niente da sistemare adesso.") : t("Niente da sistemare adesso nelle aree che puoi vedere.")}
                />
              )}
            </Pannello>
          ),
          programma: fonti.agenda.status !== "denied" && (
            <ProgrammaOperativo eventi={r.agenda} fonti={fontiAgenda} oggi={oggi} onRiprova={riprovaQui(["agenda"])} />
          ),
          commesse: fonti.commesse.status !== "denied" && (
            <CommesseDaSeguire
              commesse={r.daSeguire}
              fonte={fonti.commesse}
              faseFinale={r.faseFinale}
              prontezza={prontezza}
              puoModificare={puoModificare}
              azioni={azioni}
              onRiprova={riprovaQui(["commesse"])}
            />
          ),
          controlli: permessi.canViewOrders && <ControlliArretrati />,
        },
      })}
    </>
  );
}
