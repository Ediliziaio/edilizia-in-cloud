// src/components/orders/generali/MacroManutenzione.tsx
// La pagina di una commessa «Manutenzioni»: le cose che si seguono, con la scadenza in vista.
// Niente piano, unità o SAL: qui si guarda chi va visitato e quanto rende. Ogni riga apre la sua scheda.
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, FileText, HardHat, MoreHorizontal, Plus, Wrench } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { useIsMobile } from "@/hooks/use-mobile";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { ContrattoCommessa } from "@/components/manutenzione/ContrattoCommessa";
import { ContrattoDialog } from "@/components/manutenzione/ContrattoDialog";
import { NuovoImpiantoWizard } from "@/components/manutenzione/NuovoImpiantoWizard";
import { useAuth } from "@/contexts/AuthContext";
import { messaggioGenerale } from "@/hooks/useCommesseGenerali";
import { useAggiornaManutenzioniCommesse, useMacroManutenzione, useTogliDalleCommesse } from "@/hooks/useManutenzioniNelleCommesse";
import { useContoMacro } from "@/hooks/useContrattoManutenzione";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { dataIt, type ContrattoManutenzione } from "@/lib/manutenzione/contratto";
import type { RigaMacro } from "@/lib/manutenzione/macroManutenzione";
import type { StatoManutenzione } from "@/lib/manutenzione/statoManutenzione";
import { formattaEuro, totaliGenerale, type RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { cn } from "@/lib/utils";

const PALLINO: Record<StatoManutenzione, string> = { scaduta: "bg-red-500", in_scadenza: "bg-amber-500", in_regola: "bg-emerald-500", senza_piano: "bg-slate-300" };

function Stato({ riga }: { riga: RigaMacro }) {
  const t = useT();
  if (!riga.attiva) return <span className="text-muted-foreground">{t("Archiviata")}</span>;
  const testo = riga.prossima === null ? t("Senza ricorrenza")
    : riga.stato === "scaduta" ? t("In ritardo dal {data}", { data: dataIt(riga.prossima) })
    : t("Prossima visita {data}", { data: dataIt(riga.prossima) });
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("h-2 w-2 shrink-0 rounded-full", PALLINO[riga.stato])} aria-hidden="true" />
      <span className={riga.stato === "scaduta" ? "font-medium text-red-700" : undefined}>{testo}</span>
    </span>
  );
}

export function MacroManutenzione({ riepilogo: r }: { riepilogo: RiepilogoGenerale }) {
  const t = useT();
  const navigate = useNavigate();
  const { effectiveCompany } = useAuth();
  const permissions = usePermissions();
  const telefono = useIsMobile();
  const { macro, contratto, isError, refetch } = useMacroManutenzione(r);
  const aggiorna = useAggiornaManutenzioniCommesse();
  const togli = useTogliDalleCommesse();
  const [nuova, setNuova] = useState(false);
  const [modifica, setModifica] = useState<ContrattoManutenzione | "nuovo" | null>(null);
  const [confermaTogli, setConfermaTogli] = useState(false);

  const g = r.generale;
  // Senza cliente è la commessa di chi ha una cosa sola e nessun contratto: lì il cliente si legge riga per riga.
  const diTutti = !g.clienteId;
  const puoManutenzioni = !permissions.solaLettura && permissions.canEditTickets !== false;
  const puoCommesse = !permissions.solaLettura && !!permissions.canEditOrders;
  const anno = new Date().getFullYear();
  const { data: letto } = useContoMacro(g.id, anno, !!permissions.canViewCosts && !!permissions.canViewBilling);
  const conto = letto && (letto.canoni || letto.extra || letto.costi) ? letto : null;
  // Col conto dell'anno i costi si leggono lì: due cifre diverse farebbero solo confusione.
  const costi = r.permessi.costi && !conto ? totaliGenerale(r).costo ?? 0 : null;
  const canoni = permissions.canViewCosts && macro && macro.canoniAnno > 0 ? macro.canoniAnno : null;
  const extraPossibile = puoCommesse && !diTutti;
  const puoContratto = !diTutti && (puoManutenzioni || puoCommesse);
  const contrattoPossibile = puoContratto && !!macro?.righe.length && (!contratto || contratto.stato === "terminato");

  const togliTutte = () => togli.mutate((macro?.righe ?? []).map((x) => x.impiantoId), {
    onSuccess: () => { toast.success(t("Le manutenzioni sono di nuovo solo in Assistenza")); navigate("/azienda/assistenza?vista=manutenzioni", { replace: true }); },
    onError: (e) => toast.error(messaggioGenerale(e, "questa modifica")),
  });

  type Numero = { id: string; testo: string; classe?: string };
  const numeri = macro ? ([
    { id: "attive", testo: macro.attive === 1 ? t("1 manutenzione") : t("{n} manutenzioni", { n: macro.attive }) },
    macro.scadute > 0 && { id: "scadute", testo: t("{n} in ritardo", { n: macro.scadute }), classe: "font-semibold text-red-700" },
    macro.inScadenza > 0 && { id: "scadenza", testo: t("{n} da fare entro 14 giorni", { n: macro.inScadenza }), classe: "font-semibold text-amber-700" },
    macro.aperti > 0 && { id: "aperti", testo: macro.aperti === 1 ? t("1 intervento aperto") : t("{n} interventi aperti", { n: macro.aperti }) },
    canoni !== null && { id: "canoni", testo: t("{importo} di canoni all'anno", { importo: formattaEuro(canoni) }) },
    costi !== null && costi > 0 && { id: "costi", testo: t("{importo} di costi", { importo: formattaEuro(costi) }) },
  ] as (Numero | false)[]).filter((x): x is Numero => !!x) : [];

  const aggiungi = (puoManutenzioni || extraPossibile) && (extraPossibile || contrattoPossibile ? (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" className="shrink-0" aria-label={t("Aggiungi")}><Plus className="h-4 w-4 sm:mr-1.5" aria-hidden="true" /><span className="max-md:hidden">{t("Aggiungi")}</span></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {puoManutenzioni && <DropdownMenuItem onSelect={() => setNuova(true)}><Wrench className="mr-2 h-4 w-4" aria-hidden="true" />{t("Una manutenzione")}</DropdownMenuItem>}
          {contrattoPossibile && <DropdownMenuItem onSelect={() => setModifica("nuovo")}><FileText className="mr-2 h-4 w-4" aria-hidden="true" />{t("Un contratto per tutte")}</DropdownMenuItem>}
          {extraPossibile && <DropdownMenuItem onSelect={() => navigate(`/azienda/ordini/nuovo?generale=${g.id}&customer_id=${g.clienteId}`)}><HardHat className="mr-2 h-4 w-4" aria-hidden="true" />{t("Un lavoro fuori contratto")}</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
    ) : puoManutenzioni && (
      <Button size="sm" className="shrink-0" aria-label={t("Nuova manutenzione")} onClick={() => setNuova(true)}>
        <Plus className="h-4 w-4 sm:mr-1.5" aria-hidden="true" /><span className="max-md:hidden">{t("Nuova manutenzione")}</span>
      </Button>
    ));
  const numeriInRiga = numeri.length > 0 && (
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm tabular-nums max-md:text-xs md:border-t md:pt-2">
        {numeri.map((n) => <span key={n.id} className={n.classe}>{n.testo}</span>)}
      </p>
    );

  return (
    <div className="space-y-4 max-md:space-y-3">
      {telefono ? <div>
        <TestataScheda titolo={g.nome} icona={Wrench} nuovo={aggiungi}
          sotto={[g.codice, diTutti && t("Clienti con una manutenzione sola, senza contratto")].filter(Boolean).join(" · ") || undefined}
          altre={puoCommesse && !!macro?.righe.length ? [{ etichetta: t("Togli dalle commesse"), onSelect: () => setConfermaTogli(true) }] : undefined} />
        {numeriInRiga}
      </div> : <header className="rounded-2xl border bg-card px-4 py-3 shadow-sm max-sm:rounded-xl max-sm:px-3">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" className="-ml-2 h-8 w-8 shrink-0" aria-label={t("Torna alle commesse")} onClick={() => navigate("/azienda/ordini")}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-bold max-sm:text-base" title={g.nome}>{g.nome}</h1>
            <p className="truncate text-xs text-muted-foreground">
              {[g.codice, diTutti && t("Clienti con una manutenzione sola, senza contratto")].filter(Boolean).join(" · ")}
            </p>
          </div>
          {aggiungi}
          {puoCommesse && !!macro?.righe.length && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={t("Altre azioni")}><MoreHorizontal className="h-4 w-4" aria-hidden="true" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setConfermaTogli(true)}>{t("Togli dalle commesse")}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
        {numeriInRiga}
      </header>}

      {macro && <ContrattoCommessa macroId={g.id} contratto={contratto} conto={conto} anno={anno} unaCosa={macro.righe[0]?.impiantoId ?? null} onModifica={puoContratto ? () => setModifica(contratto) : undefined} />}

      {isError && !macro ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-sm">
          {t("Non riesco a leggere le manutenzioni.")}
          <Button size="sm" variant="outline" onClick={() => void refetch()}>{t("Riprova")}</Button>
        </div>
      ) : !macro ? (
        <Skeleton className="h-40 w-full rounded-xl" />
      ) : (
        <section aria-label={t("Manutenzioni")} className="overflow-hidden rounded-2xl border bg-card shadow-sm max-sm:rounded-xl">
          {macro.righe.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">{t("Qui non c'è ancora nessuna manutenzione.")}</p>
          ) : (
            <ul className="divide-y">
              {macro.righe.map((x) => (
                <li key={x.commessa.id}>
                  <Link to={`/azienda/ordini/${x.commessa.id}`}
                    className={cn("grid gap-x-4 gap-y-0.5 px-4 py-2.5 text-sm hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none max-sm:px-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_minmax(0,1.3fr)_7rem] md:items-center", !x.attiva && "opacity-60")}>
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{x.commessa.nome}</span>
                      <span className="block truncate text-xs text-muted-foreground">{[x.commessa.codice, diTutti && x.cliente].filter(Boolean).join(" · ")}</span>
                    </span>
                    <span className="min-w-0 text-xs md:text-sm"><Stato riga={x} /></span>
                    <span className="min-w-0 truncate text-xs text-muted-foreground">
                      {[
                        x.contratto && (permissions.canViewCosts && x.canoneAnno > 0 ? t("{contratto}, {importo} all'anno", { contratto: x.contratto, importo: formattaEuro(x.canoneAnno) }) : x.contratto),
                        x.aperti > 0 && (x.aperti === 1 ? t("1 intervento aperto") : t("{n} interventi aperti", { n: x.aperti })),
                      ].filter(Boolean).join(" · ") || (macro.coperte ? "" : t("Senza contratto"))}
                    </span>
                    {r.permessi.costi && <span className="text-xs tabular-nums text-muted-foreground md:text-right">{(x.commessa.costo ?? 0) > 0 && t("{importo} di costi", { importo: formattaEuro(x.commessa.costo!) })}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {macro && macro.extra.length > 0 && (
        <section aria-labelledby="lavori-extra" className="overflow-hidden rounded-2xl border bg-card shadow-sm max-sm:rounded-xl">
          <h2 id="lavori-extra" className="border-b px-4 py-2 text-sm font-semibold max-sm:px-3">{t("Lavori fuori contratto")}</h2>
          <ul className="divide-y">
            {macro.extra.map((f) => (
              <li key={f.id}>
                <Link to={`/azienda/ordini/${f.id}`} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none max-sm:px-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{f.nome}</span>
                    <span className="block truncate text-xs text-muted-foreground">{[f.codice, f.statoNome].filter(Boolean).join(" · ")}</span>
                  </span>
                  {f.importo !== null && <span className="shrink-0 tabular-nums">{formattaEuro(f.importo)}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {nuova && effectiveCompany?.id && (
        <NuovoImpiantoWizard
          open
          nelleCommesse
          companyId={effectiveCompany.id}
          clienteIniziale={g.clienteId ?? undefined}
          macroId={diTutti ? null : g.id}
          contrattoComune={macro?.coperte ? contratto?.nome_contratto : undefined}
          onClose={() => setNuova(false)}
          onSuccess={(macroId) => { aggiorna(); if (macroId && macroId !== g.id) navigate(`/azienda/ordini/${macroId}`); }}
        />
      )}

      {modifica && g.clienteId && (
        <ContrattoDialog
          contratto={modifica === "nuovo" ? null : modifica}
          clienteId={g.clienteId}
          macroId={g.id}
          cose={(macro?.righe ?? []).filter((x) => x.attiva).map((x) => ({ id: x.impiantoId, nome: x.commessa.nome }))}
          altri={macro?.conContratto ?? 0}
          onClose={() => setModifica(null)}
        />
      )}

      <AlertDialog open={confermaTogli} onOpenChange={setConfermaTogli}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Togliere queste manutenzioni dalle commesse?")}</AlertDialogTitle>
            <AlertDialogDescription>{t("Tornano a vedersi solo in Assistenza. Contratti, scadenze e interventi restano; i costi si leggono nella scheda di ognuna. Puoi riportarle qui quando vuoi.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction disabled={togli.isPending} onClick={togliTutte}>{t("Togli")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
