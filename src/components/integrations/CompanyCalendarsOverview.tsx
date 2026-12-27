/**
 * CompanyCalendarsOverview — Panoramica AZIENDALE dei calendari connessi.
 *
 * Pattern: la gestione dei MIEI calendari personali sta in /azienda/impostazioni/mio-profilo
 * (tab "calendari"). Qui l'admin vede l'elenco di TUTTI gli utenti
 * dell'azienda che hanno collegato Google, Apple o Outlook Calendar — utile per:
 *  - Capire chi ha sync attivo
 *  - Diagnosticare errori token (status != connected)
 *  - Vedere a colpo d'occhio l'ultima sync
 *
 * Tre pezzi (05/10/2026):
 *  - `useCalendariDelTeam`: i dati, usati anche dalla pagina Integrazioni per
 *    lo stato della scheda e il riquadro «Da sistemare»;
 *  - `CalendariDelTeam`: l'elenco senza cornice, nel popup della scheda
 *    Calendari in Integrazioni;
 *  - default export: l'elenco in una Card, nelle impostazioni dei calendari
 *    (marketing e lavori).
 * L'errore non si mostra più com'è salvato («Refresh token failed: { "error":
 * "invalid_grant" … }»): si dice cosa fare e chi deve farlo.
 *
 * Per non-admin la sezione mostra solo un placeholder con CTA al proprio profilo.
 *
 */
import { cn } from "@/lib/utils";
import { useMemo } from "react";
import { useTeamCalendars } from "@/hooks/useTeamCalendars";
import { useNavigate } from "react-router-dom";
import { Calendar as CalendarIcon, ExternalLink, Loader2, User2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useIsCompanyAdmin } from "@/hooks/useIsCompanyAdmin";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PallinoStato, type Tono } from "./StatoCollegamento";
import { usePercorsoMioProfilo } from "./percorsoMioProfilo";
import { useRicollegaCalendario } from "./useRicollegaCalendario";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

export type ProviderCalendario = "google" | "apple" | "outlook";

/** Un calendario collegato, qualunque sia il provider. */
export type CalendarioDelTeam = {
  id: string;
  user_id: string;
  provider: ProviderCalendario;
  account: string | null;
  status: string;
  last_sync_at: string | null;
  last_error: string | null;
  nome: string;
};

const PROVIDER: ProviderCalendario[] = ["google", "apple", "outlook"];
const NOME_PROVIDER: Record<ProviderCalendario, string> = {
  google: "Google Calendar",
  apple: "Apple Calendar",
  outlook: "Microsoft Outlook",
};

/** Collegato ma non funziona più. «disconnected» è una scelta di chi l'ha scollegato, non un guasto. */
export function calendarioDaRicollegare(status: string): boolean {
  return status !== "connected" && status !== "disconnected";
}

function formatRelativeTime(iso: string | null): string {
  if (!iso) return "mai";
  const d = new Date(iso);
  const diff = Date.now() - d.getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "ora";
  if (m < 60) return `${m} min fa`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h fa`;
  const days = Math.floor(h / 24);
  if (days < 30) return `${days} g fa`;
  return d.toLocaleDateString(intlCampo());
}

function statoRiga(status: string): { tono: Tono; label: string } {
  if (status === "connected") return { tono: "ok", label: "Attivo" };
  if (status === "disconnected") return { tono: "spento", label: "Scollegato" };
  return { tono: "errore", label: "Da ricollegare" };
}

/** I calendari collegati da tutta l'azienda (solo per gli amministratori). */
export function useCalendariDelTeam() {
  const isAdmin = useIsCompanyAdmin();
  const result = useTeamCalendars(isAdmin);
  // Sostituisce la vecchia query calendari-per-account anche in Integrazioni.
  const team = result.data;
  const righe = useMemo<CalendarioDelTeam[]>(() => (team?.accounts ?? []).map(a => {
    const p = team?.people.find(persona => persona.id === a.user_id);
    return { ...a, nome: [p?.first_name,p?.last_name].filter(Boolean).join(" ") || a.account || "—", last_error: null as string | null };
  }), [team]);
  const calendariPerAccount = new Map<string,string[]>();
  for (const c of team?.calendars ?? []) {
    const id = c.external_connection_id;
    if (id && c.is_active) calendariPerAccount.set(id,[...(calendariPerAccount.get(id) ?? []),c.name]);
  }
  return {isAdmin, isLoading:result.isLoading, isError:result.isError, righe, calendariPerAccount};
}

function NonAdminPlaceholder() {
  const t = useT();
  const navigate = useNavigate();
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <CalendarIcon className="h-5 w-5 text-muted-foreground" />
          <CardTitle className="text-base">{t("Calendari aziendali")}</CardTitle>
        </div>
        <CardDescription>
          {t("La panoramica calendari aziendali è riservata agli amministratori. Per gestire i tuoi calendari personali (Google / Apple) vai al tuo profilo.")}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="outline" size="sm" onClick={() => navigate("/azienda/impostazioni/mio-profilo")}>
          <User2 className="h-4 w-4 mr-2" />
          {t("Vai al mio profilo")}
        </Button>
      </CardContent>
    </Card>
  );
}

/**
 * L'elenco dei calendari del team, per provider, senza cornice. Con `ricollegaQui` (i popup di Integrazioni) il
 * pulsante apre subito l'accesso; nelle impostazioni dei calendari il collegamento si gestisce già nella stessa pagina.
 */
export function CalendariDelTeam({ ricollegaQui = false }: { ricollegaQui?: boolean }) {
  const t = useT();
  const { user } = useAuth();
  const { isAdmin, isLoading, isError, righe, calendariPerAccount } = useCalendariDelTeam();
  const { ricollega, inCorso } = useRicollegaCalendario();

  if (!isAdmin) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("L'elenco dei calendari di tutta l'azienda lo vedono gli amministratori. I tuoi calendari li colleghi dal tuo profilo.")}
      </p>
    );
  }

  if (isLoading) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }

  if (isError) return <p role="alert">Collegamenti non verificabili.</p>;
  if (righe.length === 0) {
    return (
      <div className="py-6 text-center text-sm text-muted-foreground">
        {t("Nessuno ha ancora collegato un calendario. Ognuno collega il proprio Google, Outlook o Apple Calendar dal suo profilo.")}
      </div>
    );
  }

  // I provider che nessuno usa stanno in una riga sola, non in un titolo con
  // «Nessuna connessione» sotto (prima: due sezioni vuote su tre).
  const usati = PROVIDER.filter((p) => righe.some((r) => r.provider === p));
  const nonUsati = PROVIDER.filter((p) => !usati.includes(p));

  return (
    <div data-guide-id="integrazioni-elenco-calendari" className="space-y-5">
      {usati.map((p) => {
        const delProvider = righe.filter((r) => r.provider === p);
        const attivi = delProvider.filter((r) => r.status === "connected").length;
        return (
          <section key={p} className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">{NOME_PROVIDER[p]}</h3>
              <span className="text-xs text-muted-foreground tabular-nums">
                {delProvider.length === 1
                  ? t("{attivi} di {totale} attivo", { attivi, totale: delProvider.length })
                  : t("{attivi} di {totale} attivi", { attivi, totale: delProvider.length })}
              </span>
            </div>
            <div className="divide-y rounded-lg border">
              {delProvider.map((row) => (
                <CalendarRow
                  key={row.id}
                  riga={row}
                  mio={row.user_id === user?.id}
                  calendariUsati={calendariPerAccount.get(row.id) ?? []}
                  onRicollega={ricollegaQui && p !== "apple" ? () => void ricollega(p, row) : undefined}
                  inCorso={inCorso === p}
                  occupato={inCorso !== null}
                />
              ))}
            </div>
          </section>
        );
      })}
      {nonUsati.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t("Nessuno ha collegato {elenco}.", { elenco: nonUsati.map((p) => NOME_PROVIDER[p]).join(` ${t("o")} `) })}
        </p>
      )}
    </div>
  );
}

export default function CompanyCalendarsOverview() {
  const t = useT();
  const navigate = useNavigate();
  const isAdmin = useIsCompanyAdmin();

  if (!isAdmin) {
    return <NonAdminPlaceholder />;
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <CalendarIcon className="h-5 w-5 text-muted-foreground" />
            <CardTitle className="text-base">{t("Calendari collegati dal team")}</CardTitle>
          </div>
          <CardDescription className="text-xs">
            {t("Ogni persona collega il proprio account dal suo profilo: qui vedi chi l'ha fatto, con quale indirizzo e quali calendari del gestionale ci scrivono dentro. Il tuo lo gestisci qui sopra, o da")}{" "}
            <button
              type="button"
              onClick={() => navigate("/azienda/impostazioni/mio-profilo?tab=calendari")}
              className="underline underline-offset-2 hover:text-foreground"
            >
              {t("Mio Profilo → Calendari")}
            </button>
            .
          </CardDescription>
        </div>
        <Button variant="ghost" size="sm" onClick={() => navigate("/azienda/impostazioni/mio-profilo?tab=calendari")}>
          <ExternalLink className="h-4 w-4 mr-1.5" />
          {t("Mio profilo")}
        </Button>
      </CardHeader>

      <CardContent>
        <CalendariDelTeam />
      </CardContent>
    </Card>
  );
}

function CalendarRow({
  riga,
  mio,
  calendariUsati = [],
  onRicollega,
  inCorso,
  occupato,
}: {
  riga: CalendarioDelTeam;
  mio: boolean;
  calendariUsati?: string[];
  /** Ricollega da qui; senza, si va al proprio profilo. */
  onRicollega?: () => void;
  inCorso: boolean;
  occupato: boolean;
}) {
  const t = useT();
  const navigate = useNavigate();
  const mioProfilo = usePercorsoMioProfilo();
  const stato = statoRiga(riga.status);
  const guasto = calendarioDaRicollegare(riga.status);
  return (
    <div className="flex items-start justify-between gap-3 px-3 py-2.5 text-sm">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-medium truncate">
            {riga.nome}
            {mio && <span className="font-normal text-muted-foreground"> {t("(tu)")}</span>}
          </span>
          <PallinoStato tono={stato.tono}>{t(stato.label)}</PallinoStato>
        </div>
        <div className="text-xs text-muted-foreground truncate">
          {riga.account ?? "—"}
        </div>
        {calendariUsati.length > 0 && (
          <div className="mt-0.5 truncate text-xs text-muted-foreground">{t("Ci scrivono: {calendariUsati}", { calendariUsati: calendariUsati.join(", ") })}</div>
        )}
        {guasto && mio && onRicollega && (
          // Il pulsante per ricollegare non c'è sul telefono: qui si dice dove si fa.
          <div className="mt-0.5 text-xs text-rose-700 md:hidden dark:text-rose-400">Collegamento interrotto: si ricollega da computer.</div>
        )}
        {guasto && (
          // Il testo originale dell'errore resta nel tooltip, per l'assistenza.
          <div className={cn("mt-0.5 text-xs text-rose-700 dark:text-rose-400", mio && onRicollega && "max-md:hidden")} title={riga.last_error ?? undefined}>
            {mio && onRicollega
              ? "L'accesso al calendario si è interrotto: premi «Ricollega» e conferma, ci vuole un minuto."
              : mio
              ? t("L'accesso al calendario si è interrotto: ricollegalo dal tuo profilo, ci vuole un minuto.")
              : t("L'accesso al calendario si è interrotto: deve ricollegarlo {nome} dal suo profilo.", { nome: String(riga.nome ?? "") })}
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <span className="text-xs text-muted-foreground whitespace-nowrap">{t("Ultima sync: {last_sync_at}", { last_sync_at: formatRelativeTime(riga.last_sync_at) })}</span>
        {guasto && mio && (
          <Button
            size="sm"
            variant="outline"
            className="h-7 max-md:hidden"
            onClick={onRicollega ?? (() => navigate(`${mioProfilo}?tab=calendari`))}
            disabled={occupato}
          >
            {inCorso && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            {t("Ricollega")}
          </Button>
        )}
      </div>
    </div>
  );
}
