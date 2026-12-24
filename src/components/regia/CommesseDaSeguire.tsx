/**
 * «Commesse da seguire»: prima quelle oltre la fine lavori, poi le prossime a partire.
 * La prontezza sta nella riga della commessa, e solo quando il controllo di adesso ha qualcosa
 * da dire: una colonna di «dati insufficienti» non aiuta nessuno.
 */
import { Link } from "react-router-dom";
import { format, parseISO } from "date-fns";
import { HardHat, Plus } from "lucide-react";
import { ApriPagina, DatoNonLetto, Pannello } from "@/components/dashboard/PezziCruscotti";
import { ProntezzaBadge, ProntezzaDettaglio, statoVisibile, type ProntezzaLettura } from "@/components/operations/ProntezzaOperativa";
import { SegnaFinita, SpostaData } from "@/components/regia/AzioniRegia";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";
import type { useAzioniRegia } from "@/hooks/useAzioniRegia";
import type { CommessaDaSeguire } from "@/hooks/useRegiaOperativa";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { TINTA_DI } from "@/lib/cruscotto/tinte";
import { giorniDaOggi } from "@/lib/regia/agendaOperativa";
import { fonteDisponibile, type FonteRegia } from "@/lib/regia/sourceStatus";

export function CommesseDaSeguire({ commesse, fonte, faseFinale, prontezza, puoModificare, azioni, onRiprova }: {
  commesse: readonly CommessaDaSeguire[];
  fonte: FonteRegia;
  faseFinale: { id: string; nome: string } | null;
  prontezza: ProntezzaLettura & { orderIdsConfermati: readonly string[] };
  puoModificare: boolean;
  azioni: ReturnType<typeof useAzioniRegia>;
  /** Assente quando l'avviso in cima alla pagina lo offre già. */
  onRiprova?: () => void;
}) {
  const t = useT();
  const giornoBreve = (g: string) => format(parseISO(g), "d MMM", { locale: dateFnsCampo() });
  const quando = (g: string) => {
    const mancano = giorniDaOggi(g);
    if (mancano === 0) return t("Oggi");
    if (mancano === 1) return t("Domani");
    return format(parseISO(g), "EEE d MMM", { locale: dateFnsCampo() }).replace(/^./, (c) => c.toUpperCase());
  };
  // Dal telefono: le prime tre, chi e quando. Il resto è nella pagina delle commesse.
  const telefono = useIsMobile();
  const righe = fonteDisponibile(fonte) ? commesse.slice(0, telefono ? 3 : undefined) : [];
  const pronto = (id: string) => {
    const valore = !prontezza.isPending && !prontezza.error && prontezza.orderIdsConfermati.includes(id) ? prontezza.byOrder[id] : undefined;
    return statoVisibile(valore) === "dati_insufficienti" ? undefined : valore;
  };
  const conProntezza = righe.some((c) => pronto(c.id));

  return (
    <Pannello
      icona={HardHat}
      tinta={TINTA_DI.commesse}
      titolo={t("Commesse da seguire")}
      nota={telefono ? undefined : t("prima quelle in ritardo, poi le prossime")}
      azione={
        <div className="flex items-center gap-3">
          <ApriPagina to="/azienda/ordini">{t("Vedi tutte")}</ApriPagina>
          {puoModificare && !telefono && (
            <Button asChild variant="outline" size="sm" className="h-8 gap-1.5 print:hidden">
              <Link to="/azienda/ordini/nuovo"><Plus aria-hidden="true" className="h-3.5 w-3.5" />{t("Nuova commessa")}</Link>
            </Button>
          )}
        </div>
      }
    >
      {fonte.status === "loading" ? (
        <div role="status" aria-label={t("Caricamento")} className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 rounded-lg" />)}</div>
      ) : righe.length === 0 && fonte.status !== "ready" ? (
        <DatoNonLetto testo={t("Non riesco a leggere le commesse da seguire.")} onRiprova={onRiprova} giaDetto={!onRiprova} />
      ) : righe.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">{t("Nessuna commessa aperta con lavori in programma.")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="max-sm:sr-only">
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-1.5 pr-2 font-semibold">{t("Commessa")}</th>
                <th className="px-2 py-1.5 font-semibold max-sm:hidden">{t("Codice")}</th>
                <th className="px-2 py-1.5 font-semibold max-sm:hidden">{t("Descrizione")}</th>
                <th className="px-2 py-1.5 font-semibold max-sm:hidden">{t("Fase")}</th>
                <th className="px-2 py-1.5 font-semibold">{t("Quando")}</th>
                <th className="px-2 py-1.5 font-semibold max-sm:hidden">{t("Fine lavori")}</th>
                {conProntezza && <th className="px-2 py-1.5 font-semibold max-sm:hidden">{t("Pronto oggi")}</th>}
                {puoModificare && <th className="w-20 py-1.5 pl-2 max-sm:hidden"><span className="sr-only">{t("Azioni")}</span></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {righe.map((c) => {
                const stato = pronto(c.id);
                return (
                  <tr key={c.id} className="hover:bg-muted/50">
                    <td className="max-w-72 py-2 pr-2 max-sm:max-w-40">
                      <Link to={`/azienda/ordini/${c.id}`} className="block min-w-0 rounded hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <span className="block truncate font-semibold text-foreground">{c.cliente || c.codice}</span>
                        {(c.cliente || c.descrizione) && <span className="block truncate text-xs text-muted-foreground sm:hidden">{[c.cliente && c.codice, c.descrizione].filter(Boolean).join(" · ")}</span>}
                      </Link>
                    </td>
                    <td className="px-2 py-2 text-muted-foreground max-sm:hidden">{c.codice}</td>
                    <td className="max-w-80 truncate px-2 py-2 text-muted-foreground max-sm:hidden" title={c.descrizione ?? undefined}>{c.descrizione || "—"}</td>
                    <td className="max-w-60 truncate px-2 py-2 text-muted-foreground max-sm:hidden">{c.fase ?? "—"}</td>
                    <td className="px-2 py-2 max-sm:pr-0 max-sm:text-right">
                      {c.ritardo !== null ? (
                        <>
                          <span className="font-semibold text-red-700 dark:text-red-400">{t(c.ritardo === 1 ? "{n} giorno di ritardo" : "{n} giorni di ritardo", { n: c.ritardo })}</span>
                          {c.scadenza && <span className="block text-xs text-muted-foreground sm:hidden">{t("doveva finire il {data}", { data: giornoBreve(c.scadenza) })}</span>}
                        </>
                      ) : c.prossima ? quando(c.prossima) : "—"}
                    </td>
                    <td className="px-2 py-2 text-muted-foreground max-sm:hidden">{c.scadenza ? giornoBreve(c.scadenza) : "—"}</td>
                    {conProntezza && (
                      <td className="px-2 py-2 max-sm:hidden">
                        {stato && (
                          <Popover>
                            <PopoverTrigger asChild>
                              <button type="button" className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ProntezzaBadge value={stato} /></button>
                            </PopoverTrigger>
                            <PopoverContent align="end" className="w-96 overflow-hidden p-0"><ProntezzaDettaglio value={stato} /></PopoverContent>
                          </Popover>
                        )}
                      </td>
                    )}
                    {puoModificare && (
                      <td className="py-2 pl-2 max-sm:hidden">
                        {c.ritardo !== null && (
                          <span className="flex items-center justify-end gap-0.5">
                            <SpostaData
                              etichetta={t("Sposta la fine lavori")}
                              attuale={c.scadenza}
                              inCorso={azioni.spostaFineLavori.isPending && azioni.spostaFineLavori.variables?.orderId === c.id}
                              onScegli={(giorno) => azioni.spostaFineLavori.mutate({ orderId: c.id, giorno })}
                            />
                            {faseFinale && (
                              <SegnaFinita
                                codice={c.codice}
                                fase={faseFinale.nome}
                                inCorso={azioni.segnaFinita.isPending && azioni.segnaFinita.variables?.orderId === c.id}
                                onConferma={() => azioni.segnaFinita.mutate({ orderId: c.id, statusId: faseFinale.id })}
                              />
                            )}
                          </span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {righe.length > 0 && !!prontezza.error && (
        <p role="status" className="mt-2 text-xs text-muted-foreground">
          {t("Non riesco a controllare se i cantieri sono pronti.")}{" "}
          <button type="button" onClick={() => void prontezza.refetch()} className="font-semibold underline underline-offset-2 hover:text-foreground">{t("Riprova")}</button>
        </p>
      )}
    </Pannello>
  );
}
