import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  PhoneMissed,
  ClipboardCheck,
  Headset,
} from "lucide-react";
import { WebCallButton } from "./WebCallButton";
import { useCentralinoCalls, useCallStats } from "@/hooks/useCentralinoCalls";
import { usePermissions } from "@/hooks/usePermissions";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { closedCallbackStatuses,useFishCallbacks } from "@/lib/fishCallbacks";
import { useFishAssistanceActivities } from "@/lib/fishAssistanceActivities";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  RichiamiCentralino,
} from "./RichiamiCentralino";
import { ASSISTANCE_REASON_LABELS } from "../../../shared/fish/assistance";
import { needsOffice } from "@/components/silvio/SilvioAssistanceActivitiesView";

export function CentralinoQueue() {
  const t = useT();
  const company = useEffectiveCompanyId();
  const permissions = usePermissions();
  const canTasks = permissions.isAdmin || permissions.canViewOrders;
  const tickets = useFishAssistanceActivities(permissions.canViewTickets);
  const { statuses } = useTaskStatuses(canTasks ? company : undefined);
  const tasks = useFishCallbacks(
    company,
    { closedStatuses: closedCallbackStatuses(statuses) },
    canTasks,
  );
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Rome",
  }).format(new Date());
  const late = tasks.data?.filter(
    (task) => task.due_date && task.due_date.slice(0, 10) < today,
  );
  const cases = tickets.data?.filter(needsOffice);
  const stats = useCallStats({});
  const unanswered = useCentralinoCalls({ outcome: "missed", today: true });
  const cards = [
    ...(canTasks
      ? [
          {
            title: "Richiami scaduti",
            value: late?.length,
            icon: ClipboardCheck,
            path: "?tab=richiami",
            caption: "Fra i primi 100 aperti",
          },
        ]
      : []),
    {
      title: "Senza risposta",
      value: stats.data?.missed,
      icon: PhoneMissed,
      path: "?tab=chiamate&esito=missed&oggi=1",
      caption: "Oggi · include occupato",
    },
    ...(permissions.canViewTickets
      ? [
          {
            title: "Pratiche da seguire",
            value: cases?.length,
            icon: Headset,
            path: "?tab=attivita",
            caption: "Fra le ultime 100 pratiche",
          },
        ]
      : []),
  ];
  return (
    <div className="space-y-5">
      <div className="centralino-totals flex flex-wrap gap-3">
        {cards.map(({ title, value, icon: Icon, path, caption }) => (
          <Link
            key={title}
            to={path}
            className="min-w-[155px] flex-1 rounded-xl border bg-card p-4 shadow-sm transition-colors hover:border-primary"
          >
            <div className="flex items-center justify-between gap-2 text-sm">
              <Icon className="size-4 text-primary" />
              <span className="flex-1 font-medium">{t(title)}</span>
              <ArrowUpRight className="size-4" />
            </div>
            <div className="mt-2 text-3xl font-semibold tabular-nums">
              {value ?? "—"}
            </div>
            <p className="text-xs text-muted-foreground">{t(caption)}</p>
          </Link>
        ))}
      </div>
      {stats.isError && (
        <p role="alert">{t("Conteggio chiamate non disponibile.")}</p>
      )}
      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className={canTasks ? "min-w-0 xl:col-span-2" : "hidden"}>
          {canTasks && <RichiamiCentralino />}
        </div>
        <div className="min-w-0 space-y-4">
          <section className="space-y-3 rounded-xl border bg-card p-4">
            <h2 className="font-semibold">{t("Senza risposta")}</h2>
            {unanswered.isError ? (
              <p role="alert">
                {t("Storico chiamate non disponibile. Riprova.")}
              </p>
            ) : unanswered.isPending ? (
              <p>{t("Caricamento…")}</p>
            ) : !unanswered.data?.length ? (
              <p className="text-sm text-muted-foreground">
                {t("Nessuna chiamata per questa selezione.")}
              </p>
            ) : (
              unanswered.data.slice(0, 5).map((c) => (
                <div
                  key={c.kind + c.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-t pt-3"
                >
                  <div className="min-w-0 text-sm">
                    <strong className="break-all">
                      {c.name || c.number || t("Numero privato")}
                    </strong>
                    <p className="text-xs text-muted-foreground">
                      {new Date(c.date).toLocaleTimeString("it-IT", {
                        hour: "2-digit",
                        minute: "2-digit",
                        timeZone: "Europe/Rome",
                      })}{" "}
                      ·{" "}
                      {t(
                        c.direction === "inbound" ? "In entrata" : "In uscita",
                      )}
                    </p>
                  </div>
                  {c.direction === "inbound" &&
                    c.number &&
                    !permissions.solaLettura && (
                      <WebCallButton
                        phone={c.number}
                        name={c.name}
                        contactId={c.contactId}
                        label="Richiama"
                      />
                    )}
                </div>
              ))
            )}
            <Link
              className="inline-flex min-h-11 items-center text-sm font-medium underline"
              to="?tab=chiamate&esito=missed&oggi=1"
            >
              {t("Storico chiamate")}
            </Link>
          </section>
          {permissions.canViewTickets && (
            <section className="min-w-0 space-y-3 rounded-xl border bg-card p-4">
              <h2 className="text-base font-semibold">
                {t("Da seguire in ufficio")}
              </h2>
              {tickets.isError ? (
                <p role="alert">{t("Pratiche non disponibili")}</p>
              ) : tickets.isPending ? (
                <p>{t("Caricamento…")}</p>
              ) : !cases?.length ? (
                <p className="text-sm text-muted-foreground">
                  {t("Nessuna pratica recente richiede il tuo intervento.")}
                </p>
              ) : (
                cases.slice(0, 6).map((c) => (
                  <Link
                    key={c.id}
                    to={
                      c.ticket_id
                        ? "/azienda/assistenza/" + c.ticket_id
                        : "?tab=attivita"
                    }
                    className="block break-words border-t py-3 text-sm hover:underline"
                  >
                    <strong>
                      {c.customerName || t("Cliente da verificare")}
                    </strong>
                    <p>{c.problem}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {c.reason
                        ? t(ASSISTANCE_REASON_LABELS[c.reason])
                        : t("Verifica l’appuntamento")}
                    </p>
                  </Link>
                ))
              )}
              <Link
                className="inline-flex min-h-11 items-center text-sm font-medium underline"
                to="?tab=attivita"
              >
                {t("Apri assistenza")}
              </Link>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
