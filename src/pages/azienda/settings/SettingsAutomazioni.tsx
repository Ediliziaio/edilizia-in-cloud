/**
 * Impostazioni → Automazioni: tutti gli automatismi dell'azienda in un posto solo.
 * Prima il lavoro che aspetta una persona («Da fare»), poi un riquadro per ogni interruttore vero; gli automatismi che seguono lo stesso interruttore
 * (`segue` nel registro) sono righe sotto il suo, senza un interruttore loro.
 * L'elenco sta in components/settings/automazioni/registroAutomatismi.ts.
 * Gli interruttori li cambia l'amministratore dell'azienda; gli altri li vedono.
 */
import { useState, type ReactNode } from "react";
import { ArrowRight, ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { Switch } from "@/components/ui/switch";
import { AUTOMATISMI, type Automatismo } from "@/components/settings/automazioni/registroAutomatismi";
import { MisuraAutomazioni } from "@/components/settings/automazioni/MisuraAutomazioni";
import { CosaHaFatto } from "@/components/settings/automazioni/CosaHaFatto";
import { DaFareAcquisti } from "@/components/settings/automazioni/DaFareAcquisti";
import { SoglieCollegamentiCard } from "@/components/settings/automazioni/SoglieCollegamenti";
import { EccezioniOperative } from "@/components/operazioni/EccezioniOperative";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

const TONO: Record<string, string> = {
  neutro: "text-muted-foreground",
  ok: "text-emerald-700 dark:text-emerald-400",
  attenzione: "text-orange-700 dark:text-orange-400",
  errore: "text-destructive",
};

/** I ruoli che in /azienda/attivita aprono la pagina con la scheda Eccezioni (AttivitaRouter in companyRoutes). Il commercialista no. */
const RUOLI_ATTIVITA = ["company_admin", "company_staff", "salesperson", "call_center", "employee", "subcontractor"];

const RIGA = "grid gap-x-6 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,1fr)_18rem] md:items-start";

function nessunEsito(): undefined {
  return undefined;
}

function Spiegazione({ a, titolo }: { a: Automatismo; titolo: ReactNode }) {
  const t = useT();
  return (
    <details className="group min-w-0">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-sm [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden />
        {titolo}
      </summary>
      <div className="mt-1.5 max-w-prose space-y-1.5 pl-5 text-sm text-muted-foreground">
        <p>{t(a.cosaFa)}</p>
        <p>{t(a.daSpento)}</p>
      </div>
    </details>
  );
}

function Esito({ a, companyId, puoConfermare }: { a: Automatismo; companyId: string; puoConfermare: boolean }) {
  const t = useT();
  const permessi = usePermissions();
  const esito = (a.useUltimoEsito ?? nessunEsito)(companyId);
  // Quello che aspetta è già in cima alla pagina, col suo pulsante: qui basta dire dov'è.
  const inDaFare = puoConfermare && !!esito?.attesa && esito.tono === "attenzione";
  const aspetta = !inDaFare && !esito?.nonLetto && (esito?.tono === "attenzione" || esito?.tono === "errore");
  return (
    <div className="space-y-1.5 text-sm">
      {inDaFare ? (
        <p className="text-muted-foreground">{t("Aspetta te: è in «Da fare»")}</p>
      ) : esito ? (
        <p className={TONO[esito.tono]}>
          {esito.frase ? t(esito.frase, esito.valori) : esito.testo}
          {esito.quando && (
            <span className="text-xs text-muted-foreground"> · {formatDistanceToNow(new Date(esito.quando), { addSuffix: true, locale: dateFnsCampo() })}</span>
          )}
        </p>
      ) : (
        <p className="text-muted-foreground">{t("Nessun esito registrato")}</p>
      )}
      {aspetta && a.dove && (!a.dove.permesso || permessi[a.dove.permesso]) && (
        <Link to={a.dove.to} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
          {t(a.dove.etichetta)}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      )}
      {a.Azione && <a.Azione companyId={companyId} puoModificare={puoConfermare} />}
    </div>
  );
}

function RiquadroAutomatismo({ a, seguono, companyId, puoModificare, puoConfermare }: {
  a: Automatismo; seguono: Automatismo[]; companyId: string; puoModificare: boolean; puoConfermare: boolean;
}) {
  const t = useT();
  const stato = a.useStato(companyId);
  return (
    <section className="rounded-lg border bg-card" aria-label={t(a.titolo)}>
      <div id={a.id} className={RIGA}>
        <div className="min-w-0 space-y-1.5">
          <div className="flex items-start gap-3">
            <Switch
              className="mt-0.5 shrink-0"
              checked={stato.acceso}
              disabled={!puoModificare || stato.caricamento || stato.salvataggio || stato.errore}
              onCheckedChange={stato.cambia}
              aria-label={t(a.titolo)}
            />
            <div className="min-w-0">
              <h2 className="font-medium leading-snug">
                {t(a.titolo)}
                {!stato.errore && (
                  <span className={`ml-2 whitespace-nowrap text-sm ${stato.acceso ? TONO.ok : "text-muted-foreground"}`}>
                    {stato.caricamento ? "…" : stato.acceso ? t("Acceso") : t("Spento")}
                  </span>
                )}
              </h2>
              {stato.errore && (
                <p role="alert" className="text-sm text-destructive">
                  {t("Non riesco a leggere lo stato.")}{" "}
                  <button type="button" className="underline" onClick={stato.riprova}>{t("Riprova")}</button>
                </p>
              )}
              {a.inBreve && <p className="text-sm text-muted-foreground">{t(a.inBreve)}</p>}
              {seguono.length > 0 && <p className="text-sm text-muted-foreground">{t("Un solo interruttore per tutte le voci qui sotto.")}</p>}
            </div>
          </div>
          <Spiegazione a={a} titolo={<span className="text-muted-foreground">{t("Come funziona")}</span>} />
        </div>
        <Esito a={a} companyId={companyId} puoConfermare={puoConfermare} />
      </div>
      {seguono.length > 0 && (
        <ul className="divide-y border-t">
          {seguono.map((s) => (
            <li key={s.id} id={s.id} className={RIGA}>
              <Spiegazione a={s} titolo={<span className="font-medium">{t(s.titolo)}</span>} />
              <Esito a={s} companyId={companyId} puoConfermare={puoConfermare} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Le cose che si guardano ogni tanto: chiuse, e caricate solo quando si aprono. Richiuse, tengono quanto scritto. */
function Richiudibile({ titolo, children }: { titolo: string; children: ReactNode }) {
  const [visto, setVisto] = useState(false);
  return (
    <details className="group rounded-lg border bg-card" onToggle={(e) => { if (e.currentTarget.open) setVisto(true); }}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden />
        {titolo}
      </summary>
      {visto && <div className="border-t p-4">{children}</div>}
    </details>
  );
}

export default function SettingsAutomazioni() {
  const t = useT();
  const { effectiveCompany, role, isImpersonating } = useAuth();
  const permessi = usePermissions();
  const companyId = effectiveCompany?.id;
  if (!companyId) return null;
  // La scrittura degli interruttori è riservata all'amministratore dalle regole del database.
  const puoModificare = role === "company_admin" || role === "super_admin";
  // Confermare o annullare un collegamento: chi vede i costi o gestisce gli acquisti (regola del database).
  const puoConfermare = puoModificare || !!permessi.canViewCosts || !!permessi.canManagePurchasing;
  // Il lavoro da fare sta in Attività → Eccezioni. Chi non ha quella scheda (stessa regola di AttivitaStaff) lo trova qui.
  const vedeAttivita = (RUOLI_ATTIVITA.includes(role ?? "") || (role === "super_admin" && isImpersonating))
    && (role === "company_admin" || permessi.canViewOrders || permessi.canManageSuppliers || permessi.canManagePayments);
  return (
    <div className="space-y-4">
      {puoConfermare && (
        <DaFareAcquisti companyId={companyId} puoModificare={puoConfermare}>
          {vedeAttivita && (
            <Link to="/azienda/attivita?tab=eccezioni" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
              {t("Fatture e materiali da verificare")}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          )}
        </DaFareAcquisti>
      )}
      {AUTOMATISMI.filter((a) => !a.segue).map((a) => (
        <RiquadroAutomatismo
          key={a.id}
          a={a}
          seguono={AUTOMATISMI.filter((s) => s.segue === a.id)}
          companyId={companyId}
          puoModificare={puoModificare}
          puoConfermare={puoConfermare}
        />
      ))}
      <p className="text-sm text-muted-foreground">
        {t("Messaggi, promemoria e solleciti che crei tu stanno in")}{" "}
        <Link to="/azienda/automazioni" className="font-medium text-primary hover:underline">{t("Automazioni")}</Link>.
      </p>
      {!puoModificare && <p className="text-xs text-muted-foreground">{t("Gli interruttori li cambia l'amministratore dell'azienda.")}</p>}
      <div className="space-y-2">
        {puoConfermare && !vedeAttivita && (
          <Richiudibile titolo={t("Fatture e materiali da verificare")}>
            <EccezioniOperative key={companyId} companyId={companyId} />
          </Richiudibile>
        )}
        {puoConfermare && (
          <Richiudibile titolo={t("Cosa ha fatto da sola · ultime operazioni")}>
            <CosaHaFatto key={companyId} companyId={companyId} puoModificare={puoConfermare} />
          </Richiudibile>
        )}
        <Richiudibile titolo={t("Soglie dei collegamenti")}>
          <SoglieCollegamentiCard key={companyId} companyId={companyId} puoModificare={puoModificare} />
        </Richiudibile>
        <Richiudibile titolo={t("Quanto lavorano da sole · ultimi 30 giorni")}>
          <MisuraAutomazioni companyId={companyId} />
        </Richiudibile>
      </div>
    </div>
  );
}
