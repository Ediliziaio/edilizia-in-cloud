/** /commercialista — da dove si comincia la giornata: «Oggi» (aziende da guardare e perché), scadenze, chiusure, posta. I numeri stanno in «Numeri e IVA». */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Bell, LayoutDashboard, ListChecks } from "lucide-react";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { OggiStudio } from "@/components/accountant/OggiStudio";
import { Barra, collegamento, FiltroPersona, riquadro, StatoLettura } from "@/components/accountant/area/comuni";
import { useChiusure, useMessaggiDaLeggere, useMovimentiDaRiconciliare, usePerimetroClienti, useRevisione, useScadenzarioStudio, useStudioColleghi } from "@/hooks/accountant/useAreaStudio";
import { useMyChangeRequests } from "@/hooks/accountant/useAccountantChangeRequests";
import { useAccountantCompanies, useAccountantFirm, useAccountantNotifications } from "@/hooks/accountant/useAccountantPortalData";
import { useFiltriIndirizzo } from "@/hooks/accountant/useFiltriIndirizzo";
import { useQuadroStudio } from "@/hooks/accountant/useQuadroStudio";
import { useSEO } from "@/hooks/useSEO";
import { codiceUltimoMese, periodoDaCodice } from "@/lib/commercialista/chiusuraPeriodo";
import { controlliRevisione, situazioneRevisione } from "@/lib/commercialista/revisioneMese";
import { seguitoDa } from "@/lib/commercialista/clientiStudio";
import { aziendeOggi } from "@/lib/commercialista/oggiStudio";
import { eAperta, filtraScadenze, GIORNI_INDIETRO, giorniDa, nelGruppo, raggruppaScadenze } from "@/lib/commercialista/scadenzarioStudio";
import { dataBreve, giornoIso } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const QUANTI = 8;

function Riquadro({ id, titolo, vai, testoVai, children }: { id: string; titolo: string; vai: string; testoVai: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className={riquadro}>
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2.5 sm:px-4">
        <h2 id={id} className="titolo-pannello text-sm font-semibold">{titolo}</h2>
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
  const chiusure = useChiusure(mese.dal, mese.al), revisione = useRevisione(mese.dal, mese.al), perimetro = usePerimetroClienti();
  const banca = useMovimentiDaRiconciliare(), messaggi = useMessaggiDaLeggere();

  // Senza i colleghi (o se non rispondono) si guarda tutto lo studio, non un elenco vuoto.
  const io = colleghi.miei, chi = colleghi.data ? valore("chi") : "";
  const conChi = chi ? `?chi=${encodeURIComponent(chi)}` : "", returnTo = `/commercialista${params.size ? `?${params}` : ""}`;
  const seguiti = new Map(scadenzario.clienti.map((c) => [c.company_id, c.responsabile]));
  const mio = (id: string) => seguitoDa(seguiti.get(id) ?? null, chi, io);
  const nomi = new Map((aziende.data ?? []).map((a) => [a.company_id, a.company?.name ?? "Azienda"]));

  const voci = filtraScadenze(scadenzario.voci, { cerca: "", cliente: "", chi, tipo: "", stato: "", io }).filter(eAperta), gruppi = raggruppaScadenze(voci);
  const righeOggi = aziendeOggi({ oggi: iso, nomi, scadenze: voci, quadro: quadro.data ?? [], chiusure: chiusure.data ?? [],
    inAttesa: (richieste.data ?? []).filter((r) => r.status === "pending"), banca: banca.data, messaggi: messaggi.data, seguita: mio });
  const lettureOggi = { scadute: scadenzario, documenti: quadro, banca, messaggi, riaperta: chiusure, attesa: { ...richieste, isPending: richieste.isPending && !!firm?.id } };
  // Senza la revisione per controlli (funzione non ancora sul server) valgono le spunte della chiusura.
  const periodi = (chiusure.data ?? []).filter((r) => mio(r.company_id)).map((r) => controlliRevisione(r, (revisione.data ?? []).filter((x) => x.company_id === r.company_id), {}, mese,
    (perimetro.data ?? []).filter((x) => x.company_id === r.company_id)));
  const stati = (chiusure.data ?? []).filter((r) => mio(r.company_id)).map((r, i) => situazioneRevisione(r, periodi[i]!));
  const quante = (s: string) => stati.filter((x) => x === s).length;
  const controlliIn = (s: string) => periodi.reduce((t, c) => t + c.filter((x) => x.stato === s).length, 0);
  const letturaRevisione = { isPending: chiusure.isPending || revisione.isPending, isError: chiusure.isError || (revisione.isError && !revisione.assente),
    error: chiusure.error ?? revisione.error, refetch: () => { void chiusure.refetch(); void revisione.refetch(); } };

  const inviti = (aziende.data ?? []).filter((a) => a.status === "invited").length, nuove = (posta.data ?? []).filter((n) => !n.is_read).length;
  const attesa = (richieste.data ?? []).filter((r) => r.status === "pending").length;

  return (
    <div className="space-y-4">
      <StudioPageHeader title="Cruscotto" icon={LayoutDashboard} description={oggi.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        action={colleghi.data && colleghi.data.length > 1 && <FiltroPersona valore={chi} onChange={(v) => cambia({ chi: v })} colleghi={colleghi.colleghi} />} />
      <OggiStudio ricerca={valore("cerca")} onRicerca={(cerca) => cambia({ cerca })} righe={righeOggi} letture={lettureOggi} categoria={valore("oggi")} onCategoria={(v) => cambia({ oggi: v })} returnTo={returnTo} />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Riquadro id="oggi-scadenze" titolo="Scadenze aperte" vai={`/commercialista/scadenzario${conChi}`} testoVai="Scadenzario">
          <StatoLettura q={scadenzario}>
            {gruppi.length === 0 ? <p className={niente}>Niente da chiudere nei prossimi 30 giorni.</p> : (
              <>
              <div className="grid grid-cols-3 gap-1 border-b bg-muted/30 p-2">
                {[["ritardo", "In ritardo"], ["oggi", "Oggi"], ["senza", "Senza incaricato"]].map(([stato, label]) => {
                  const numero = voci.filter((v) => nelGruppo(v, stato, iso)).length;
                  return (
                    <Link key={stato} to={`/commercialista/scadenzario?stato=${stato}${chi ? `&chi=${encodeURIComponent(chi)}` : ""}`}
                      className="rounded-lg px-1 py-2 text-center text-xs transition-colors hover:bg-[var(--scelta-fondo)] hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                      <span className={cn("block text-xl font-semibold tabular-nums", stato === "ritardo" && numero > 0 && "text-red-700 dark:text-red-300")}>{numero}</span>
                      {label}
                    </Link>
                  );
                })}
              </div>
              <ul className="divide-y">{gruppi.slice(0, QUANTI).map((g) => (
                <li key={g.k} className="flex gap-3 px-3 py-2 text-sm sm:px-4">
                  <span className={cn("w-24 shrink-0 tabular-nums", g.data < iso ? "font-medium text-red-700 dark:text-red-300" : "text-muted-foreground")}>{dataBreve(g.data)}</span>
                  <span className="min-w-0 flex-1"><Link className="break-words font-medium hover:underline" to={`/commercialista/scadenzario?data=${g.data}&titolo=${encodeURIComponent(g.titolo)}${chi ? `&chi=${encodeURIComponent(chi)}` : ""}`}>{g.titolo}</Link>
                    <span className="block break-words text-xs text-muted-foreground">{g.voci.length <= 3 ? g.voci.map((v) => v.cliente).join(", ") : `${g.voci.slice(0, 2).map((v) => v.cliente).join(", ")} e altri ${g.voci.length - 2}`}</span></span>
                </li>
              ))}</ul>
              </>
            )}
            {gruppi.length > QUANTI && <p className="border-t px-3 py-2 text-xs text-muted-foreground sm:px-4">Altre {gruppi.length - QUANTI} nello scadenzario.</p>}
          </StatoLettura>
        </Riquadro>


        <div className="grid min-w-0 items-start gap-4">
          <Riquadro id="oggi-chiusure" titolo={`Revisione di ${mese.label.toLowerCase()}`} vai={`/commercialista/chiusure${conChi}`} testoVai="Revisione">
            <StatoLettura q={letturaRevisione}>
              {stati.length === 0 ? <p className={niente}>Nessun cliente da rivedere.</p> : <div className="space-y-2.5 p-3 text-sm sm:px-4">
                <p className="flex items-center gap-2"><Barra etichetta="Revisioni chiuse" fatti={quante("chiusa")} totale={stati.length} className="flex-1" /><span className="shrink-0 text-xs tabular-nums">{quante("chiusa")} di {stati.length} chiuse</span></p>
                <dl className="grid grid-cols-[1fr_auto] gap-y-1">{([["da_lavorare", "Da lavorare"], ["pronta", "Pronti da chiudere"], ["cambiata", "Cambiati dopo la chiusura"]] as const).map(([k, t]) => <div key={k} className="contents"><dt className="text-muted-foreground">{t}</dt><dd className="tabular-nums">{quante(k)}</dd></div>)}
                  {([["da_verificare", "Controlli da verificare", "da_verificare"], ["attesa_impresa", "Controlli in attesa dell’impresa", "attesa"]] as const).map(([k, t, f]) => <div key={k} className="contents"><dt><Link className="text-muted-foreground hover:underline" to={`/commercialista/chiusure?controlli=${f}${chi ? `&chi=${encodeURIComponent(chi)}` : ""}`}>{t}</Link></dt><dd className="tabular-nums">{controlliIn(k)}</dd></div>)}</dl>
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
