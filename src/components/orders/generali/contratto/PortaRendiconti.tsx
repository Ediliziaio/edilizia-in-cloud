// src/components/orders/generali/contratto/PortaRendiconti.tsx
// Dai rendiconti delle località alle misure della commessa generale (generale_misure_da_rendiconti).
// Prima un'anteprima (il database non scrive niente), poi la conferma. Le righe che non trovano una
// voce dell'elenco restano fuori, con il motivo: si sistemano nel rendiconto della località.
import { useState } from "react";
import { FileInput, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DialogContentGenerale as DialogContent } from "@/components/orders/generali/design/DialogGenerale";
import { Input } from "@/components/ui/input";
import { useMisureDaRendiconti, type EsitoRendiconti } from "@/hooks/useGeneraleContrattoElenco";
import { messaggioContratto, oggiIso } from "@/lib/orders/generali/contratto";
import { Campo } from "./campi";
import { dataIt, euro, numeroIt, percentoIt } from "./formato";
import { useT } from "@/lib/campo/lingua/LinguaCampo";


export function PortaRendiconti({ generaleId }: { generaleId: string }) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" className="h-10" onClick={() => setAperto(true)}>
        <FileInput className="mr-1.5 h-4 w-4" /> {t("Porta i rendiconti delle località")}
      </Button>
      <Dialog open={aperto} onOpenChange={setAperto}>
        <DialogContent className="max-w-2xl">
          {aperto && <Modulo generaleId={generaleId} chiudi={() => setAperto(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Modulo({ generaleId, chiudi }: { generaleId: string; chiudi: () => void }) {
  const t = useT();
  const porta = useMisureDaRendiconti(generaleId);
  const [al, setAl] = useState(oggiIso());
  const [anteprima, setAnteprima] = useState<EsitoRendiconti | null>(null);

  const guarda = () => porta.mutate({ al, applica: false }, {
    onSuccess: setAnteprima,
    onError: (e) => toast.error(messaggioContratto(e, "i rendiconti")),
  });
  const conferma = () => porta.mutate({ al, applica: true }, {
    onSuccess: (e) => {
      toast.success(t("Misure aggiornate: {nuove} nuove, {aggiornate} corrette, {tolte} tolte.", { nuove: e.nuove, aggiornate: e.aggiornate, tolte: e.tolte }));
      chiudi();
    },
    onError: (e) => toast.error(messaggioContratto(e, "i rendiconti")),
  });
  const daFare = anteprima ? anteprima.nuove + anteprima.aggiornate + anteprima.tolte : 0;

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("Porta i rendiconti delle località")}</DialogTitle>
        <DialogDescription>
          {t("Le righe confermate diventano misure secondo le regole del contratto. Verifica le tariffe mancanti prima del trasferimento. Le misure già in un SAL restano invariate.")}
        </DialogDescription>
      </DialogHeader>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); guarda(); }}>
        <div className="w-44">
          <Campo etichetta={t("Righe fino al")}>{(id) => <Input id={id} type="date" value={al} onChange={(e) => { setAl(e.target.value); setAnteprima(null); }} />}</Campo>
        </div>
        <Button type="submit" variant="outline" className="h-10" disabled={!al || porta.isPending}>
          {porta.isPending && !anteprima && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}{t("Guarda cosa cambia")}
        </Button>
      </form>

      {anteprima && (
        <div className="space-y-3 text-sm" aria-live="polite">
          <dl className="grid grid-cols-2 gap-2 rounded-md bg-muted/40 p-3 sm:grid-cols-4">
            <Numero etichetta={t("Nuove")} valore={anteprima.nuove} />
            <Numero etichetta={t("Da correggere")} valore={anteprima.aggiornate} />
            <Numero etichetta={t("Da togliere")} valore={anteprima.tolte} />
            <Numero etichetta={t("Già in un SAL")} valore={anteprima.giaInSal} />
          </dl>
          <p>
            {t("Valore delle righe non ancora in un SAL: {importo}", { importo: euro(anteprima.importoNetto) })}
            <span className="text-muted-foreground"> · {t("coefficiente {c}, ribasso {r}, analisi prezzi × {a}", { c: numeroIt(anteprima.coefficiente, 4), r: percentoIt(anteprima.ribassoPct), a: numeroIt(anteprima.prezzoAnalisi, 4) })}</span>
          </p>
          {!!anteprima.localita?.length && (
            <details>
              <summary className="cursor-pointer font-medium">{t("Contabilità per località prima del SAL")}</summary>
              <div className="max-h-56 overflow-auto">
                <table className="w-full text-right text-xs tabular-nums">
                  <thead><tr><th className="text-left">{t("Località")}</th><th>{t("Righe")}</th><th>{t("Prima del ribasso")}</th><th>{t("Dopo il ribasso")}</th></tr></thead>
                  <tbody>{anteprima.localita.map((x) => (
                    <tr className="border-t" key={x.id}>
                      <td className="py-1 text-left">{x.nome}</td><td>{x.righe}</td><td>{numeroIt(x.base, 4)} €</td><td>{euro(x.ribassato)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
              <p className="text-xs text-muted-foreground">{t("Il SAL ripartisce i centesimi sul totale progressivo. Le singole località possono differire di un centesimo.")}</p>
            </details>
          )}
          {anteprima.senzaVoce.length > 0 && (
            <div className="rounded-md border border-orange-300 bg-orange-50/50 p-3">
              <p className="font-medium">{t("{n} righe restano fuori", { n: anteprima.senzaVoce.length })}</p>
              <ul className="mt-1 max-h-48 space-y-1 overflow-y-auto text-xs">
                {anteprima.senzaVoce.map((r) => (
                  <li key={r.rigaId}>
                    <span className="text-muted-foreground">{dataIt(r.data)} · {r.localita}</span> — {r.descrizione} ({numeroIt(r.quantita, 3)} {r.unita}): {r.motivo}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {anteprima.cambiateDopoSal.length > 0 && (
            <div className="rounded-md border p-3">
              <p className="font-medium">{t("{n} righe cambiate dopo il SAL in cui sono entrate", { n: anteprima.cambiateDopoSal.length })}</p>
              <p className="text-xs text-muted-foreground">{t("Il SAL emesso non cambia: la differenza va scritta a mano come misura di rettifica.")}</p>
              <ul className="mt-1 space-y-1 text-xs">
                {anteprima.cambiateDopoSal.map((r) => (
                  <li key={r.rigaId}>{dataIt(r.data)} — {r.descrizione}: {numeroIt(r.quantitaSal, 3)} → {numeroIt(r.quantitaOggi, 3)}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <DialogFooter className="gap-2 sm:gap-0">
        <Button type="button" variant="ghost" onClick={chiudi}>{t("Annulla")}</Button>
        <Button type="button" disabled={!anteprima || daFare === 0 || porta.isPending || (!!anteprima.accordoUnitario && anteprima.senzaVoce.length > 0)} onClick={conferma}>
          {porta.isPending && anteprima && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
          {anteprima && daFare === 0 ? t("Niente da portare") : t("Porta nelle misure")}
        </Button>
      </DialogFooter>
    </>
  );
}

function Numero({ etichetta, valore }: { etichetta: string; valore: number }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{etichetta}</dt>
      <dd className="text-base font-semibold tabular-nums">{valore}</dd>
    </div>
  );
}
