/**
 * Conferma della consegna di più bolle insieme (07/12/2026, lotto L1). Prima si vede che cosa
 * succederà, bolla per bolla; solo col tasto si conferma. Regole in `lib/ddt/confermaInBlocco`.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DialogContentOperativo as DialogContent } from "@/components/orders/generali/design/ContestoOperativo";
import { queryKeys } from "@/lib/queryKeys";
import { confermaPiani, preparaPiani, type BollaDaConfermare, type EsitoBolla } from "@/lib/ddt/confermaInBlocco";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function ConfermaInBloccoDialog({ open, onOpenChange, bolle }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  bolle: ReadonlyArray<BollaDaConfermare>;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [inCorso, setInCorso] = useState<{ fatte: number; totale: number } | null>(null);
  const [esiti, setEsiti] = useState<EsitoBolla[] | null>(null);
  const ids = bolle.map((b) => b.id).sort();
  const piani = useQuery({
    queryKey: [...queryKeys.ddtRicezione.all, "conferma-in-blocco", ids],
    queryFn: () => preparaPiani(bolle),
    enabled: open && bolle.length > 0 && !esiti,
    staleTime: 0,
    gcTime: 0,
  });
  const pronte = (piani.data ?? []).filter((p) => p.invio.length);
  const ferme = (piani.data ?? []).filter((p) => !p.invio.length);
  const tot = pronte.reduce(
    (a, p) => ({ esistenti: a.esistenti + p.conteggi.esistenti, nuovi: a.nuovi + p.conteggi.nuovi, servizi: a.servizi + p.conteggi.servizi, saltate: a.saltate + p.saltate.length }),
    { esistenti: 0, nuovi: 0, servizi: 0, saltate: 0 },
  );

  const chiudi = (v: boolean) => {
    if (inCorso) return;
    if (!v) { setEsiti(null); }
    onOpenChange(v);
  };

  const conferma = async () => {
    setInCorso({ fatte: 0, totale: pronte.length });
    try {
      const r = await confermaPiani(pronte, undefined, (fatte, totale) => setInCorso({ fatte, totale }));
      setEsiti(r);
    } finally {
      setInCorso(null);
      void qc.invalidateQueries({ queryKey: ["warehouse-codici"] });
      await qc.invalidateQueries({ queryKey: queryKeys.ddtRicezione.all });
    }
  };

  const numero = (n: string | null) => n || t("senza numero");
  const motivo = (m?: string) => ({
    "manca la destinazione": t("manca la destinazione"),
    "legata a un ordine d'acquisto: si conferma dalla bolla": t("legata a un ordine d'acquisto: si conferma dalla bolla"),
    "manca la commessa": t("manca la commessa"),
    "manca il magazzino": t("manca il magazzino"),
    "manca il magazzino: sceglilo sulla bolla": t("manca il magazzino: sceglilo sulla bolla"),
    "la commessa è nel cestino: ripristinala o scegline un'altra": t("la commessa è nel cestino: ripristinala o scegline un'altra"),
    "l'azienda non ha un magazzino: crealo, o manda la bolla al cantiere": t("l'azienda non ha un magazzino: crealo, o manda la bolla al cantiere"),
    "nessuna riga confermabile senza scegliere": t("nessuna riga confermabile senza scegliere"),
    "niente da confermare": t("niente da confermare"),
  })[m ?? ""] ?? m ?? "";

  return (
    <Dialog open={open} onOpenChange={chiudi}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("Conferma consegne in blocco")}</DialogTitle>
          <DialogDescription>
            {t("Per ogni bolla si conferma la merce ancora aperta: in commessa o in magazzino, come dice la bolla. Le righe che chiedono una scelta restano da fare nella bolla.")}
          </DialogDescription>
        </DialogHeader>

        {esiti ? (
          <div className="space-y-2 text-sm">
            <p>
              {t("{n} bolle confermate, {e} non riuscite.", { n: esiti.filter((e) => !e.errore).length, e: esiti.filter((e) => e.errore).length })}
            </p>
            <ul className="max-h-72 space-y-1 overflow-auto">
              {/* Prima quelle ferme: in fondo a trenta bolle riuscite non le vedrebbe nessuno. */}
              {[...esiti].sort((a, b) => Number(!!b.errore) - Number(!!a.errore)).map((e) => (
                <li key={e.ddt_id} className={e.errore ? "text-destructive" : undefined}>
                  <Link to={`/azienda/ddt/${e.ddt_id}`} className="underline">{numero(e.numero)}</Link>
                  {" · "}
                  {e.errore ? e.errore : t("{n} righe confermate", { n: e.righe })}
                </li>
              ))}
            </ul>
          </div>
        ) : piani.isLoading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t("Preparo la proposta…")}</p>
        ) : piani.isError ? (
          <p className="text-sm text-destructive">{t("Non riesco a preparare la proposta. Riprova.")}</p>
        ) : (
          <div className="space-y-3 text-sm">
            <p>
              {t("{n} bolle pronte: {a} righe su articoli esistenti, {b} articoli nuovi, {c} servizi o bancali.", { n: pronte.length, a: tot.esistenti, b: tot.nuovi, c: tot.servizi })}
              {tot.saltate > 0 && ` ${t("{n} righe restano da scegliere nella bolla.", { n: tot.saltate })}`}
            </p>
            <ul className="max-h-72 space-y-1 overflow-auto">
              {pronte.map((p) => (
                <li key={p.bolla.id}>
                  <Link to={`/azienda/ddt/${p.bolla.id}`} className="underline">{numero(p.bolla.numero_ddt)}</Link>
                  {" · "}
                  {t("{n} righe", { n: p.invio.length })}
                  {p.saltate.length > 0 && ` · ${t("{n} da scegliere", { n: p.saltate.length })}`}
                </li>
              ))}
              {ferme.map((p) => (
                <li key={p.bolla.id} className="text-muted-foreground">
                  <Link to={`/azienda/ddt/${p.bolla.id}`} className="underline">{numero(p.bolla.numero_ddt)}</Link>
                  {" · "}
                  {t("esclusa")}: {motivo(p.ferma)}
                </li>
              ))}
            </ul>
          </div>
        )}

        <DialogFooter>
          {esiti ? (
            <Button type="button" onClick={() => chiudi(false)}>{t("Chiudi")}</Button>
          ) : (
            <>
              <Button type="button" variant="outline" disabled={!!inCorso} onClick={() => chiudi(false)}>{t("Annulla")}</Button>
              <Button type="button" disabled={!!inCorso || !pronte.length} onClick={conferma}>
                {inCorso
                  ? t("Confermo {a} di {b}…", { a: inCorso.fatte + 1 > inCorso.totale ? inCorso.totale : inCorso.fatte + 1, b: inCorso.totale })
                  : pronte.length === 1 ? t("Conferma 1 bolla") : t("Conferma {n} bolle", { n: pronte.length })}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
