// src/components/orders/generali/condominio/ProprietariDialog.tsx
// Proprietari e millesimi: si incolla il foglio dell'amministratore o si scrive a mano. Il totale si controlla qui.
import { useId, useMemo, useState } from "react";
import { ClipboardPaste, Loader2, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { messaggioGenerale } from "@/hooks/useCommesseGenerali";
import { useSalvaProprietari } from "@/hooks/useCondominio";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { controllaElenco, elencoDa, leggiElencoIncollato, type Condominio, type ElencoProprietari } from "@/lib/orders/generali/condominio";
import { cn } from "@/lib/utils";

const nuovoId = () => crypto.randomUUID();
const numero = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 4, useGrouping: true });

export function ProprietariDialog({ generaleId, condominio, onClose }: { generaleId: string; condominio: Condominio; onClose: () => void }) {
  const t = useT();
  const id = useId();
  const salva = useSalvaProprietari(generaleId);
  const [versione] = useState(condominio.versione);
  const [elenco, setElenco] = useState<ElencoProprietari>(() => {
    const c = elencoDa(condominio);
    return c.tabelle.length ? c : { ...c, tabelle: [{ id: nuovoId(), nome: "Generale" }] };
  });
  const [incolla, setIncolla] = useState(condominio.proprieta.length === 0);
  const [nonLetto, setNonLetto] = useState(false);

  // Una riga lasciata vuota non conta: non si salva e non dà errore.
  const pieno = useMemo((): ElencoProprietari => ({ ...elenco, righe: elenco.righe.filter((r) => r.nome.trim() || r.unita.trim() || Object.values(r.valori).some((v) => v.trim())) }), [elenco]);
  const controllo = useMemo(() => controllaElenco(pieno), [pieno]);
  const puo = controllo.sbagliate.size === 0 && controllo.senzaNome === 0 && !salva.isPending;
  const piuTabelle = elenco.tabelle.length > 1;
  // Con un incolla può sparire qualcuno: si dice prima di salvare.
  const tolti = [...condominio.proprieta.filter((p) => !pieno.righe.some((r) => r.id === p.id)), ...condominio.tabelle.filter((x) => !elenco.tabelle.some((y) => y.id === x.id))].map((x) => x.nome);

  const leggi = (testo: string) => {
    if (!testo.trim()) { setNonLetto(false); return; }
    const letto = leggiElencoIncollato(testo, elenco, nuovoId);
    setNonLetto(!letto);
    if (!letto) return;
    setElenco(letto);
    setIncolla(false);
    toast.success(letto.righe.length === 1 ? t("1 proprietario letto") : t("{n} proprietari letti", { n: letto.righe.length }));
  };
  const cambiaRiga = (riga: string, cosa: Partial<{ nome: string; unita: string }>, valore?: [string, string]) =>
    setElenco((e) => ({ ...e, righe: e.righe.map((r) => (r.id !== riga ? r : { ...r, ...cosa, valori: valore ? { ...r.valori, [valore[0]]: valore[1] } : r.valori })) }));
  const aggiungiRiga = () => { setIncolla(false); setElenco((e) => ({ ...e, righe: [...e.righe, { id: nuovoId(), nome: "", unita: "", valori: {} }] })); };

  const conferma = () => {
    if (!puo) return;
    salva.mutate({ versione, elenco: pieno }, {
      onSuccess: () => { toast.success(t("Proprietari salvati")); onClose(); },
      onError: (e) => toast.error(messaggioGenerale(e, "i proprietari")),
    });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !salva.isPending && onClose()}>
      <DialogContent className="flex max-h-[92vh] flex-col gap-3 sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("Proprietari e millesimi")}</DialogTitle>
          <DialogDescription>{t("Copia le celle dal foglio dell'amministratore e incollale qui, oppure scrivi a mano.")}</DialogDescription>
        </DialogHeader>

        {incolla ? (
          <div className="grid gap-1.5">
            <Textarea autoFocus aria-label={t("Incolla qui le celle")} aria-invalid={nonLetto} rows={5} placeholder={t("Incolla qui le celle: nome, interno, millesimi")} onChange={(e) => leggi(e.target.value)} />
            {nonLetto && <p role="alert" className="text-xs text-destructive">{t("Non riconosco l'elenco. Copia da Excel almeno la colonna dei nomi e quella dei millesimi.")}</p>}
          </div>
        ) : null}

        <div className="-mx-1 min-h-0 flex-1 overflow-auto px-1">
          {elenco.righe.length > 0 && (
            <div className="grid gap-1.5 max-sm:gap-3">
              <div className="sticky top-0 z-10 flex items-end gap-1.5 bg-background pb-1 text-xs max-sm:px-2 text-muted-foreground">
                <span className="min-w-0 flex-[2] max-sm:hidden">{t("Proprietario")}</span>
                <span className="w-32 shrink-0 max-sm:w-auto max-sm:min-w-0 max-sm:flex-1">{t("Unità")}</span>
                {elenco.tabelle.map((tab) => (
                  <span key={tab.id} className="relative w-28 shrink-0 max-sm:min-w-0 max-sm:flex-1">
                    <Input className={cn("h-7 px-2 text-xs", piuTabelle && "pr-6")} maxLength={80} aria-label={t("Nome della tabella")} value={tab.nome}
                      onChange={(e) => setElenco((x) => ({ ...x, tabelle: x.tabelle.map((y) => (y.id === tab.id ? { ...y, nome: e.target.value } : y)) }))} />
                    {piuTabelle && (
                      <button type="button" className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-0.5 hover:bg-muted" aria-label={t("Togli la tabella {nome}", { nome: tab.nome })}
                        onClick={() => setElenco((x) => ({ ...x, tabelle: x.tabelle.filter((y) => y.id !== tab.id) }))}><X className="h-3 w-3" aria-hidden="true" /></button>
                    )}
                  </span>
                ))}
                <span className="w-7 shrink-0 max-sm:hidden" />
              </div>
              {elenco.righe.map((r) => (
                <div key={r.id} className="flex items-center gap-1.5 max-sm:flex-wrap max-sm:rounded-lg max-sm:border max-sm:p-2">
                  <Input className="h-8 min-w-0 flex-[2] max-sm:flex-[1_1_calc(100%-3rem)]" maxLength={200} aria-label={t("Proprietario")} value={r.nome} onChange={(e) => cambiaRiga(r.id, { nome: e.target.value })} />
                  <Input className="h-8 w-32 shrink-0 max-sm:order-2 max-sm:min-w-0 max-sm:flex-1" maxLength={80} aria-label={t("Unità di {nome}", { nome: r.nome })} placeholder={t("Unità")} value={r.unita} onChange={(e) => cambiaRiga(r.id, { unita: e.target.value })} />
                  {elenco.tabelle.map((tab) => (
                    <Input key={tab.id} inputMode="decimal" className="h-8 w-28 shrink-0 text-right tabular-nums max-sm:order-3 max-sm:px-2 max-sm:min-w-0 max-sm:flex-1" aria-label={t("Millesimi di {nome}, {tabella}", { nome: r.nome, tabella: tab.nome })}
                      aria-invalid={controllo.sbagliate.has(`${r.id}|${tab.id}`)} value={r.valori[tab.id] ?? ""} onChange={(e) => cambiaRiga(r.id, {}, [tab.id, e.target.value])} />
                  ))}
                  <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-muted-foreground max-sm:order-1" aria-label={t("Togli {nome}", { nome: r.nome || t("questa riga") })}
                    onClick={() => setElenco((x) => ({ ...x, righe: x.righe.filter((y) => y.id !== r.id) }))}><X className="h-3.5 w-3.5" aria-hidden="true" /></Button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {!incolla && <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => setIncolla(true)}><ClipboardPaste className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />{t("Incolla da Excel")}</Button>}
          <Button type="button" size="sm" variant="ghost" className="h-8" onClick={aggiungiRiga}><Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />{t("Proprietario")}</Button>
          {elenco.righe.length > 0 && elenco.tabelle.length < 6 && (
            <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => setElenco((x) => ({ ...x, tabelle: [...x.tabelle, { id: nuovoId(), nome: ["Generale", "Scale", "Ascensore"].find((n) => !x.tabelle.some((y) => y.nome === n)) ?? `Tabella ${x.tabelle.length + 1}` }] }))}>
              <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />{t("Altra tabella (scale, ascensore)")}
            </Button>
          )}
        </div>

        {pieno.righe.length > 0 && (
          <div id={`${id}-controllo`} aria-live="polite" className="grid gap-0.5 rounded-lg border bg-muted/30 px-3 py-2 text-sm">
            {controllo.totali.map((x) => (
              <p key={x.id} className={cn("tabular-nums", x.giusto ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400")}>
                {x.giusto ? t("{tabella}: 1.000 millesimi, torna.", { tabella: x.nome })
                  : x.totale < 1000 ? t("{tabella}: {totale} millesimi, ne mancano {n}.", { tabella: x.nome, totale: numero(x.totale), n: numero(Math.round((1000 - x.totale) * 10000) / 10000) })
                    : t("{tabella}: {totale} millesimi, sono {n} di troppo.", { tabella: x.nome, totale: numero(x.totale), n: numero(Math.round((x.totale - 1000) * 10000) / 10000) })}
              </p>
            ))}
            {tolti.length > 0 && <p className="text-amber-700 dark:text-amber-400">{t("Salvando si tolgono: {nomi}.", { nomi: tolti.length > 6 ? `${tolti.slice(0, 6).join(", ")} +${tolti.length - 6}` : tolti.join(", ") })}</p>}
            {controllo.sbagliate.size > 0 && <p role="alert" className="text-destructive">{t("Ci sono millesimi che non riesco a leggere: correggili o svuotali.")}</p>}
            {controllo.senzaNome > 0 && <p role="alert" className="text-destructive">{t("Manca il nome in qualche riga.")}</p>}
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" disabled={salva.isPending} onClick={onClose}>{t("Annulla")}</Button>
          <Button type="button" disabled={!puo} onClick={conferma}>{salva.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}{t("Salva")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
