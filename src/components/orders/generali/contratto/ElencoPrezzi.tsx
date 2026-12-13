// src/components/orders/generali/contratto/ElencoPrezzi.tsx
// L'elenco prezzi del contratto: prezzo di elenco e prezzo dopo il ribasso, voce per voce.
// Si riempie incollando da Excel; una voce si corregge o si aggiunge a mano.
import { useMemo, useState } from "react";
import { ClipboardPaste, Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DialogContentGenerale as DialogContent } from "@/components/orders/generali/design/DialogGenerale";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useEliminaVoceElenco, useElencoPrezzi, useSalvaVoceElenco } from "@/hooks/useGeneraleContrattoElenco";
import { messaggioContratto, prezzoNetto, type VoceElenco } from "@/lib/orders/generali/contratto";
import { IncollaElencoDialog } from "./IncollaElencoDialog";
import { Campo, CampoNumero, ProssimoPasso } from "./campi";
import { haNumeriSbagliati, numeroIt, percentoIt } from "./formato";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";

const MOSTRATE = 200;
// I prezzi di elenco hanno spesso 3-4 decimali (28,539 al coefficiente): arrotondati a 2 non tornano col SAL.
const PREZZO = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 4 });
const prezzoIt = (n: number) => PREZZO.format(n);

export function ElencoPrezzi({ generaleId, ribassoPct, coefficiente = 1, puoModificare }: { generaleId: string; ribassoPct: number; coefficiente?: number; puoModificare: boolean }) {
  const t = useT();
  const { data: elenco = [], isLoading, isError, refetch } = useElencoPrezzi(generaleId);
  const [incolla, setIncolla] = useState(false);
  const [inModifica, setInModifica] = useState<VoceElenco | "nuova" | null>(null);
  const [cerca, setCerca] = useState("");
  const elimina = useEliminaVoceElenco(generaleId);
  const conCoefficiente = Math.abs(coefficiente - 1) > 1e-9;
  const confirm = useConfirm();
  const filtrate = useMemo(() => {
    const q = cerca.trim().toLowerCase();
    return q ? elenco.filter((v) => `${v.codice ?? ""} ${v.descrizione}`.toLowerCase().includes(q)) : elenco;
  }, [elenco, cerca]);

  const tab = useTabellaAScelta<VoceElenco>("contratto_elenco_prezzi", [
    { chiave: "codice", titolo: t("Codice"), classe: "px-4", valore: (v) => v.codice },
    { chiave: "descrizione", titolo: t("Descrizione"), valore: (v) => v.descrizione },
    { chiave: "um", titolo: t("U.M."), valore: (v) => v.unitaMisura || null },
    { chiave: "prezzo", titolo: t("Prezzo di elenco"), destra: true, valore: (v) => v.prezzoOriginale ?? v.prezzo },
    ...(conCoefficiente ? [{ chiave: "coefficiente", titolo: t("Al coefficiente"), destra: true, valore: (v: VoceElenco) => v.prezzo }] : []),
    { chiave: "netto", titolo: t("Dopo il ribasso"), destra: true, valore: (v) => (v.soggettoRibasso ? prezzoNetto(v, ribassoPct) : v.prezzo) },
    { chiave: "quantita", titolo: t("Q.tà del contratto"), destra: true, valore: (v) => v.quantitaContratto },
    ...(puoModificare ? [{ chiave: "azioni", titolo: t("Azioni"), ultima: true, nascosta: true, classe: "w-16" }] : []),
  ]);
  const ordinate = tab.ordina(filtrate);

  const togli = async (v: VoceElenco) => {
    if (!(await confirm({ title: v.codice ? t("Togliere {codice} dall'elenco?", { codice: v.codice }) : t("Togliere la voce dall'elenco?"), description: t("Esce anche dagli ordini prezzati con questa voce. Se ha delle misure non si può togliere."), confirmLabel: t("Togli"), variant: "destructive" }))) return;
    elimina.mutate(v.id, {
      onSuccess: () => toast.success(t("Voce tolta")),
      onError: (e) => toast.error(messaggioContratto(e, "la voce")),
    });
  };

  if (isLoading) return <Skeleton className="h-40 w-full rounded-lg" />;
  if (isError) {
    return (
      <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border p-4 text-sm">
        {t("Non riesco a leggere l'elenco prezzi.")} <Button size="sm" variant="outline" onClick={() => void refetch()}>{t("Riprova")}</Button>
      </div>
    );
  }

  return (
    <section aria-labelledby="elenco-titolo" className="rounded-lg border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div>
          <h3 id="elenco-titolo" className="text-sm font-semibold">{t("Elenco prezzi del contratto")}</h3>
          <p className="text-xs text-muted-foreground">
            {t("{n} voci · ribasso {perc} sulle voci soggette", { n: elenco.length, perc: percentoIt(ribassoPct) })}
            {conCoefficiente && ` · ${t("prezzi di elenco × {coefficiente}", { coefficiente: numeroIt(coefficiente, 4) })}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {elenco.length > 10 && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label={t("Cerca nell'elenco")} placeholder={t("Cerca codice o descrizione")} className="h-9 w-56 pl-8" value={cerca} onChange={(e) => setCerca(e.target.value)} />
            </div>
          )}
          {elenco.length > 0 && <SceltaColonne colonne={tab.scelta} compatto />}
          {puoModificare && (
            <>
              <Button size="sm" variant="outline" onClick={() => setInModifica("nuova")}><Plus className="mr-1.5 h-3.5 w-3.5" /> {t("Voce")}</Button>
              <Button size="sm" onClick={() => setIncolla(true)}><ClipboardPaste className="mr-1.5 h-3.5 w-3.5" /> {t("Incolla da Excel")}</Button>
            </>
          )}
        </div>
      </header>
      {elenco.length === 0 ? (
        <div className="p-4">
          <ProssimoPasso
            testo={t("Incolla l'elenco prezzi del contratto da Excel: con quello prezzi gli ordini di lavoro e scrivi le misure.")}
            azione={puoModificare ? <Button size="sm" onClick={() => setIncolla(true)}><ClipboardPaste className="mr-1.5 h-3.5 w-3.5" /> {t("Incolla da Excel")}</Button> : undefined}
          />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">{tab.teste("px-2 py-2 font-medium")}</tr>
            </thead>
            <tbody className="divide-y">
              {ordinate.slice(0, MOSTRATE).map((v) => (
                <tr key={v.id} className="hover:bg-muted/40">{tab.celle({
                  codice: (
                    <td className="whitespace-nowrap px-4 py-1.5 text-xs">
                      {v.codice ?? "—"}
                      {v.analisi && <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground" title={t("Quantità = euro di costo documentato; prezzo = spese generali e utile sul costo.")}>{t("analisi prezzi")}</span>}
                    </td>
                  ),
                  descrizione: <td className="max-w-[28rem] px-2 py-1.5">{v.descrizione}</td>,
                  um: <td className="px-2 py-1.5 text-xs">{v.unitaMisura || "—"}</td>,
                  prezzo: <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{v.analisi ? `× ${numeroIt(v.prezzoOriginale ?? v.prezzo, 4)}` : prezzoIt(v.prezzoOriginale ?? v.prezzo)}</td>,
                  coefficiente: <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{v.analisi ? `× ${numeroIt(v.prezzo, 4)}` : prezzoIt(v.prezzo)}</td>,
                  netto: (
                    <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">
                      {v.analisi ? `× ${numeroIt(prezzoNetto(v, ribassoPct), 4)}` : v.soggettoRibasso ? prezzoIt(prezzoNetto(v, ribassoPct)) : <span title={t("Non soggetta a ribasso")}>{prezzoIt(v.prezzo)} <span className="text-xs text-muted-foreground">{t("fisso")}</span></span>}
                    </td>
                  ),
                  quantita: <td className="px-2 py-1.5 text-right tabular-nums">{v.quantitaContratto === null ? "—" : numeroIt(v.quantitaContratto, 3)}</td>,
                  azioni: (
                    <td className="px-2 py-1.5">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={t("Modifica {nome}", { nome: v.codice ?? v.descrizione })} onClick={() => setInModifica(v)}><Pencil className="h-3.5 w-3.5" /></Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" aria-label={t("Togli {nome}", { nome: v.codice ?? v.descrizione })} onClick={() => void togli(v)} disabled={elimina.isPending}><Trash2 className="h-3.5 w-3.5" /></Button>
                      </div>
                    </td>
                  ),
                })}</tr>
              ))}
            </tbody>
          </table>
          {filtrate.length > MOSTRATE && (
            <p className="border-t px-4 py-2 text-xs text-muted-foreground">{t("Ne mostro {n} su {totale}: cerca per codice o descrizione.", { n: MOSTRATE, totale: filtrate.length })}</p>
          )}
        </div>
      )}
      {puoModificare && <IncollaElencoDialog open={incolla} onOpenChange={setIncolla} generaleId={generaleId} />}
      <Dialog open={inModifica !== null} onOpenChange={(o) => { if (!o) setInModifica(null); }}>
        <DialogContent className="max-w-md">
          {inModifica !== null && (
            <ModuloVoce generaleId={generaleId} voce={inModifica === "nuova" ? null : inModifica} chiudi={() => setInModifica(null)} posizione={elenco.length + 1} />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function ModuloVoce({ generaleId, voce, chiudi, posizione }: { generaleId: string; voce: VoceElenco | null; chiudi: () => void; posizione: number }) {
  const t = useT();
  const salva = useSalvaVoceElenco(generaleId);
  const [v, setV] = useState<VoceElenco>(voce ?? {
    id: "", codice: null, descrizione: "", unitaMisura: "", prezzo: 0, soggettoRibasso: true, quantitaContratto: null, posizione,
  });
  const puoSalvare = v.descrizione.trim() !== "" && !haNumeriSbagliati(v) && !salva.isPending;
  const conferma = () => {
    if (!puoSalvare) return;
    salva.mutate({ ...v, posizione: voce ? undefined : posizione }, {
      onSuccess: () => { toast.success(voce ? t("Voce aggiornata") : t("Voce aggiunta")); chiudi(); },
      onError: (e) => toast.error(messaggioContratto(e, "la voce")),
    });
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>{voce ? t("Modifica la voce") : t("Nuova voce dell'elenco")}</DialogTitle>
        <DialogDescription>{t("Il prezzo è quello di elenco: coefficiente e ribasso del contratto si applicano da soli se la voce è soggetta.")}</DialogDescription>
      </DialogHeader>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); conferma(); }}>
        <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
          <Campo etichetta={t("Codice")}>{(id) => <Input id={id} value={v.codice ?? ""} onChange={(e) => setV((x) => ({ ...x, codice: e.target.value.trim() ? e.target.value : null }))} />}</Campo>
          <Campo etichetta={t("Descrizione")}>{(id) => <Input id={id} value={v.descrizione} onChange={(e) => setV((x) => ({ ...x, descrizione: e.target.value }))} />}</Campo>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo etichetta={t("U.M.")}>{(id) => <Input id={id} value={v.unitaMisura} onChange={(e) => setV((x) => ({ ...x, unitaMisura: e.target.value }))} placeholder="m³" />}</Campo>
          {v.analisi
            ? <p className="self-end pb-2 text-xs text-muted-foreground sm:col-span-1">{t("Prezzo dall'analisi prezzi del contratto.")}</p>
            : <CampoNumero etichetta={t("Prezzo di elenco")} valore={v.prezzoOriginale ?? v.prezzo} decimali={4} suffisso="€" onChange={(p) => setV((x) => ({ ...x, prezzoOriginale: p ?? 0 }))} />}
          <CampoNumero etichetta={t("Q.tà del contratto")} valore={v.quantitaContratto} decimali={3} onChange={(q) => setV((x) => ({ ...x, quantitaContratto: q }))} />
        </div>
        <label className="flex items-center gap-3 text-sm">
          <Switch checked={v.soggettoRibasso} onCheckedChange={(s) => setV((x) => ({ ...x, soggettoRibasso: s }))} />
          {t("Soggetta a ribasso")}
        </label>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="ghost" onClick={chiudi}>{t("Annulla")}</Button>
          <Button type="submit" disabled={!puoSalvare}>{salva.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t("Salva")}</Button>
        </DialogFooter>
      </form>
    </>
  );
}
