/** /commercialista — da dove si comincia la giornata: scadenze, cose da sistemare, chiusure, posta. I numeri stanno in «Numeri e IVA». */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Bell, LayoutDashboard, ListChecks } from "lucide-react";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { Barra, collegamento, FiltroPersona, riquadro, StatoLettura } from "@/components/accountant/area/comuni";
import { useChiusure, useScadenzarioStudio, useStudioColleghi } from "@/hooks/accountant/useAreaStudio";
import { useMyChangeRequests } from "@/hooks/accountant/useAccountantChangeRequests";
import { useAccountantCompanies, useAccountantFirm, useAccountantNotifications } from "@/hooks/accountant/useAccountantPortalData";
import { useFiltriIndirizzo } from "@/hooks/accountant/useFiltriIndirizzo";
import { useQuadroStudio } from "@/hooks/accountant/useQuadroStudio";
import { useSEO } from "@/hooks/useSEO";
import { buildCommercialistaCompanyUrl } from "@/lib/commercialistaImpersonation";
import { codiceUltimoMese, periodoDaCodice, situazione } from "@/lib/commercialista/chiusuraPeriodo";
import { seguitoDa } from "@/lib/commercialista/clientiStudio";
import { segnaliStudio } from "@/lib/commercialista/quadroStudio";
import { eAperta, filtraScadenze, GIORNI_INDIETRO, giorniDa, raggruppaScadenze } from "@/lib/commercialista/scadenzarioStudio";
import { dataBreve, giornoIso } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const QUANTI = 8;

function Riquadro({ id, titolo, vai, testoVai, children }: { id: string; titolo: string; vai: string; testoVai: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className={riquadro}>
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2.5 sm:px-4">
        <h2 id={id} className="text-sm font-semibold">{titolo}</h2>
        <Link to={vai} className={cn(collegamento, "shrink-0 text-xs")}>{testoVai}</Link>
      </div>
      {children}
    </section>
  );
}
const niente = "p-3 text-sm text-muted-foreground sm:px-4";

export default function AccountantDashboard() {
  useSEO({ title: "Cruscotto studio", noindex: true });
  const { valore, cambia, params } = useFiltriIndirizzo();
  const oggi = new Date(), iso = giornoIso(oggi), mese = periodoDaCodice(codiceUltimoMese(oggi), oggi)!;
  const { data: firm } = useAccountantFirm();
  const aziende = useAccountantCompanies(), posta = useAccountantNotifications(), richieste = useMyChangeRequests(firm?.id);
  const colleghi = useStudioColleghi();
  const scadenzario = useScadenzarioStudio(giorniDa(iso, -GIORNI_INDIETRO), giorniDa(iso, 30));
  const quadro = useQuadroStudio(firm?.id, `${oggi.getFullYear()}-01-01`, iso);
  const chiusure = useChiusure(mese.dal, mese.al);

  // Senza i colleghi (o se non rispondono) si guarda tutto lo studio, non un elenco vuoto.
  const io = colleghi.io?.user_id, chi = colleghi.data ? valore("chi") : "";
  const conChi = chi ? `?chi=${encodeURIComponent(chi)}` : "", returnTo = `/commercialista${params.size ? `?${params}` : ""}`;
  const seguiti = new Map(scadenzario.clienti.map((c) => [c.company_id, c.responsabile]));
  const mio = (id: string) => seguitoDa(seguiti.get(id) ?? null, chi, io);
  const nomi = new Map((aziende.data ?? []).map((a) => [a.company_id, a.company?.name ?? "Azienda"]));

  const voci = filtraScadenze(scadenzario.voci, { cerca: "", cliente: "", chi, tipo: "", stato: "", io }).filter(eAperta), gruppi = raggruppaScadenze(voci);
  const daSistemare = (quadro.data ?? []).filter((r) => mio(r.company_id)).map((r) => ({ id: r.company_id, nome: nomi.get(r.company_id) ?? "Azienda", segnali: segnaliStudio(r) }))
    .filter((r) => r.segnali.length > 0).sort((a, b) => Number(b.segnali.some((s) => s.grave)) - Number(a.segnali.some((s) => s.grave)) || a.nome.localeCompare(b.nome, "it"));
  const periodi = (chiusure.data ?? []).filter((r) => mio(r.company_id)), stati = periodi.map((r) => situazione(r, mese));
  const quante = (s: string) => stati.filter((x) => x === s).length;

  const inviti = (aziende.data ?? []).filter((a) => a.status === "invited").length, nuove = (posta.data ?? []).filter((n) => !n.is_read).length;
  const attesa = (richieste.data ?? []).filter((r) => r.status === "pending").length;
  const conti = [
    { t: "Scadenze passate da chiudere", n: voci.filter((v) => v.scadenza < iso).length, q: scadenzario, a: `/commercialista/scadenzario${conChi}`, grave: true },
    { t: "Scadenze entro 7 giorni", n: voci.filter((v) => v.scadenza >= iso && v.scadenza <= giorniDa(iso, 7)).length, q: scadenzario, a: `/commercialista/scadenzario?giorni=7${chi ? `&chi=${encodeURIComponent(chi)}` : ""}` },
    { t: "Clienti con urgenze", n: daSistemare.filter((r) => r.segnali.some((s) => s.grave)).length, q: quadro, a: `/commercialista/quadro?solo=urgenti${chi ? `&chi=${encodeURIComponent(chi)}` : ""}`, grave: true },
    { t: `${mese.label}: da chiudere`, n: stati.length - quante("chiusa"), q: chiusure, a: `/commercialista/chiusure${conChi}` },
  ];

  return (
    <div className="space-y-4">
      <StudioPageHeader title="Cruscotto" icon={LayoutDashboard} description={oggi.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        action={colleghi.data && colleghi.data.length > 1 && <FiltroPersona valore={chi} onChange={(v) => cambia({ chi: v })} colleghi={colleghi.colleghi} />} />
      <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
        {conti.map(({ t, n, q, a, grave }) => (
          <Link key={t} to={a} className="min-w-0 rounded-xl border bg-card px-3 py-2.5 transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-4">
            <span className={cn("block text-2xl font-semibold leading-tight tabular-nums", grave && n > 0 && "text-red-700 dark:text-red-300")}>{q.isError || q.isPending ? "—" : n}</span>
            <span className="block text-xs text-muted-foreground">{t}</span>
          </Link>
        ))}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_20rem]">
        <Riquadro id="oggi-scadenze" titolo="Prossime scadenze" vai={`/commercialista/scadenzario${conChi}`} testoVai="Scadenzario">
          <StatoLettura q={scadenzario}>
            {gruppi.length === 0 ? <p className={niente}>Niente da chiudere nei prossimi 30 giorni.</p> : (
              <ul className="divide-y">{gruppi.slice(0, QUANTI).map((g) => (
                <li key={g.k} className="flex gap-3 px-3 py-2 text-sm sm:px-4">
                  <span className={cn("w-20 shrink-0 tabular-nums", g.data < iso ? "font-medium text-red-700 dark:text-red-300" : "text-muted-foreground")}>{dataBreve(g.data)}</span>
                  <span className="min-w-0 flex-1"><Link className="font-medium hover:underline" to={`/commercialista/scadenzario?q=${encodeURIComponent(g.titolo)}${chi ? `&chi=${encodeURIComponent(chi)}` : ""}`}>{g.titolo}</Link>
                    <span className="block break-words text-xs text-muted-foreground">{g.voci.length <= 3 ? g.voci.map((v) => v.cliente).join(", ") : `${g.voci.slice(0, 2).map((v) => v.cliente).join(", ")} e altri ${g.voci.length - 2}`}</span></span>
                </li>
              ))}</ul>
            )}
            {gruppi.length > QUANTI && <p className="border-t px-3 py-2 text-xs text-muted-foreground sm:px-4">Altre {gruppi.length - QUANTI} nello scadenzario.</p>}
          </StatoLettura>
        </Riquadro>

        <Riquadro id="oggi-sistemare" titolo="Da sistemare dai clienti" vai={`/commercialista/quadro?solo=sistemare${chi ? `&chi=${encodeURIComponent(chi)}` : ""}`} testoVai="Vedi tutti">
          <StatoLettura q={quadro}>
            {daSistemare.length === 0 ? <p className={niente}>Niente da sistemare sui documenti dell’anno.</p> : (
              <ul className="divide-y">{daSistemare.slice(0, QUANTI).map((r) => (
                <li key={r.id} className="px-3 py-2 text-sm sm:px-4">
                  <Link className="font-medium hover:underline" to={`/commercialista/clienti/${r.id}`}>{r.nome}</Link>
                  <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">{r.segnali.map((s) => <Link key={s.testo} to={buildCommercialistaCompanyUrl({ companyId: r.id, companyName: r.nome, returnTo, targetUrl: s.pagina })} className={cn("hover:underline", s.grave ? "font-medium text-red-700 dark:text-red-300" : "text-amber-800 dark:text-amber-300")}>{s.grave ? "Urgente: " : ""}{s.testo}</Link>)}</p>
                </li>
              ))}</ul>
            )}
            {daSistemare.length > QUANTI && <p className="border-t px-3 py-2 text-xs text-muted-foreground sm:px-4">Altri {daSistemare.length - QUANTI} clienti in «Numeri e IVA».</p>}
          </StatoLettura>
        </Riquadro>

        <div className="grid min-w-0 items-start gap-4 lg:col-span-2 lg:grid-cols-2 2xl:col-span-1 2xl:grid-cols-1">
          <Riquadro id="oggi-chiusure" titolo={`Chiusura di ${mese.label.toLowerCase()}`} vai={`/commercialista/chiusure${conChi}`} testoVai="Chiusure">
            <StatoLettura q={chiusure}>
              {stati.length === 0 ? <p className={niente}>Nessun cliente da chiudere.</p> : <div className="space-y-2.5 p-3 text-sm sm:px-4">
                <p className="flex items-center gap-2"><Barra etichetta="Periodi chiusi" fatti={quante("chiusa")} totale={stati.length} className="flex-1" /><span className="shrink-0 text-xs tabular-nums">{quante("chiusa")} di {stati.length} chiusi</span></p>
                <dl className="grid grid-cols-[1fr_auto] gap-y-1">{([["da_lavorare", "Da lavorare"], ["pronta", "Pronti da chiudere"], ["cambiata", "Cambiati dopo la chiusura"]] as const).map(([k, t]) => <div key={k} className="contents"><dt className="text-muted-foreground">{t}</dt><dd className="tabular-nums">{quante(k)}</dd></div>)}</dl>
              </div>}
            </StatoLettura>
          </Riquadro>
          <section aria-labelledby="oggi-aziende" className={riquadro}>
            <h2 id="oggi-aziende" className="border-b px-3 py-2.5 text-sm font-semibold sm:px-4">Con le aziende</h2>
            <div className="divide-y">
              {[
                { to: "/commercialista/inbox", icon: Bell, t: "Inviti e notifiche", n: aziende.isError || posta.isError ? "Da aggiornare" : `${inviti} ${inviti === 1 ? "invito" : "inviti"} · ${nuove} ${nuove === 1 ? "notifica nuova" : "notifiche nuove"}` },
                { to: `/commercialista/richieste${attesa ? "?stato=pending" : ""}`, icon: ListChecks, t: "Richieste di modifica", n: richieste.isError ? "Da aggiornare" : attesa ? `${attesa} in attesa di risposta` : "Nessuna risposta in attesa" },
              ].map(({ to, icon: Icona, t, n }) => (
                <Link key={t} to={to} className="group flex items-center gap-2.5 px-3 py-2.5 hover:bg-muted/50 sm:px-4"><Icona aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1"><span className="block text-sm font-medium">{t}</span><span className="block text-xs text-muted-foreground">{n}</span></span><ArrowRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground" /></Link>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
