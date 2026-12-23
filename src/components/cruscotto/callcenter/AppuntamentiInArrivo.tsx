/** Gli appuntamenti già fissati dal call center, dal più vicino: ognuno si apre nel calendario (23/12/2026). */
import { useState } from "react";
import { Link } from "react-router-dom";
import { format, parseISO } from "date-fns";
import { CalendarDays, ChevronRight } from "lucide-react";
import { ApriPagina, Attesa, DatoNonLetto, Pannello, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import type { AppuntamentoCallCenter } from "@/hooks/useCallCenterDashboard";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { TINTA_DI } from "@/lib/cruscotto/tinte";

export function AppuntamentiInArrivo({ appuntamenti, attesa, apreIlCalendario }: {
  appuntamenti: readonly AppuntamentoCallCenter[] | undefined;
  attesa: boolean;
  apreIlCalendario: boolean;
}) {
  const t = useT();
  const inVista = useIsMobile() ? 3 : 5;
  const [tutti, setTutti] = useState(false);

  const riga = (a: AppuntamentoCallCenter) => (
    <>
      <span className="w-28 shrink-0 text-xs font-semibold tabular-nums text-muted-foreground">
        {format(parseISO(a.data), "EEE d MMM", { locale: dateFnsCampo() })}{a.ora && `, ${a.ora.slice(0, 5)}`}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold leading-snug text-foreground">{a.contatto || a.titolo || t("Appuntamento")}</span>
        {a.assegnato_a && <span className="block truncate text-xs leading-4 text-muted-foreground">{t("con {nome}", { nome: a.assegnato_a })}</span>}
      </span>
    </>
  );

  return (
    <Pannello icona={CalendarDays} tinta={TINTA_DI.appuntamenti} titolo={t("Appuntamenti in arrivo")} azione={apreIlCalendario && <ApriPagina to="/azienda/marketing/calendario">{t("Calendario")}</ApriPagina>}>
      {attesa ? <Attesa righe={3} /> : !appuntamenti ? (
        <DatoNonLetto giaDetto testo={t("Gli appuntamenti non sono stati letti.")} />
      ) : appuntamenti.length === 0 ? (
        <Vuoto>{t("Nessun appuntamento in arrivo.")}</Vuoto>
      ) : (
        <>
          <ul className="-mx-1.5 divide-y divide-border/60">
            {appuntamenti.slice(0, tutti ? undefined : inVista).map((a) => (
              <li key={a.id}>
                {apreIlCalendario ? (
                  <Link to={`/azienda/marketing/calendario?appuntamento=${a.id}&giorno=${a.data.slice(0, 10)}`} className="flex items-center gap-2 rounded-lg px-1.5 py-2 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                    {riga(a)}
                    <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground/60" />
                  </Link>
                ) : <div className="flex items-center gap-2 px-1.5 py-2">{riga(a)}</div>}
              </li>
            ))}
          </ul>
          {appuntamenti.length > inVista && (
            <Button type="button" variant="ghost" size="sm" className="mt-1 self-center text-xs print:hidden" onClick={() => setTutti(!tutti)}>
              {tutti ? t("Mostra meno") : t("Mostra tutti ({n})", { n: appuntamenti.length })}
            </Button>
          )}
        </>
      )}
    </Pannello>
  );
}
