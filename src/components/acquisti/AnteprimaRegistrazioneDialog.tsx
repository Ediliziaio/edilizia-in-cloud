/**
 * Anteprima della registrazione automatica (lotto 7 del 30/11/2026).
 *
 * È quella che il titolare guarda PRIMA di accendere l'interruttore: quante delle sue fatture non
 * registrate passerebbero il controllo, per quale importo, e — per le altre — il motivo del no,
 * raggruppato, dal più comune. Così si vede subito dove è l'ostacolo: se sono 66 fatture ferme su
 * «nessuna commessa e il fornitore non è dichiarato di spese generali», bastano quelle
 * dichiarazioni e il grosso passa.
 *
 * Non scrive niente: i numeri li dà `fatture_registrazione_anteprima`, che è di sola lettura.
 * Il pulsante «Registra le certe adesso» c'è solo a interruttore acceso, e passa dal giro a lotti
 * del database (`fatture_registra_automatiche`): le stesse regole, gli stessi permessi.
 */
import { useState } from "react";
import { ClipboardCheck } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { ScelteNonLette } from "@/components/impostazioni/ScelteNonLette";
import { useAnteprimaRegistrazione, useRegistraLeCerte, useRegistrazioneAutomatica } from "@/hooks/useRegistrazioneAutomatica";
import { motivoBreve } from "@/lib/acquisti/motiviRegistrazione";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

export function AnteprimaRegistrazione({ companyId, puoModificare }: { companyId: string; puoModificare: boolean }) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const { data: acceso } = useRegistrazioneAutomatica(companyId);
  const { data, isLoading, isError, refetch } = useAnteprimaRegistrazione(companyId, aperto);
  const registra = useRegistraLeCerte(companyId);
  return (
    <Dialog open={aperto} onOpenChange={setAperto}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="gap-2">
          <ClipboardCheck className="h-4 w-4" aria-hidden />
          {t("Guarda quali passerebbero")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("Quali fatture si registrerebbero da sole")}</DialogTitle>
          <DialogDescription>
            {t("Nessuna fattura viene toccata: è solo il conto di cosa passerebbe il controllo e perché le altre no.")}
          </DialogDescription>
        </DialogHeader>

        {isLoading && <p className="text-sm text-muted-foreground">{t("Conto…")}</p>}
        {isError && !data && <ScelteNonLette onRiprova={() => void refetch()} />}
        {!isLoading && !isError && !data && (
          <p className="text-sm text-muted-foreground">{t("Non disponibile per il tuo ruolo: serve il permesso sui costi.")}</p>
        )}
        {data && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Numero etichetta={t("Da registrare")} valore={String(data.guardate)} />
              <Numero etichetta={t("Passerebbero")} valore={String(data.passerebbero)} tono={data.passerebbero > 0 ? "ok" : undefined} />
              <Numero etichetta={t("Per un imponibile di")} valore={formatCurrency(data.importo_passerebbero ?? 0)} />
              <Numero etichetta={t("Restano a te")} valore={String(data.restano_a_mano)} />
            </div>
            {data.non_guardate > 0 && (
              <p className="text-xs text-muted-foreground">
                {t("Altre fatture non sono state guardate in questo conto")}: {data.non_guardate}
              </p>
            )}

            {data.motivi_no.length > 0 && (
              <section className="rounded-lg border">
                <p className="border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground">
                  {t("Perché le altre restano a mano")}
                </p>
                <table className="w-full text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left font-normal">{t("Motivo")}</th>
                      <th className="px-3 py-2 text-right font-normal">{t("Fatture")}</th>
                      <th className="px-3 py-2 text-right font-normal">{t("Imponibile")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.motivi_no.map((m) => (
                      <tr key={m.motivo} className="border-t align-top">
                        {/* Per esteso in italiano, come lo scrive il database; in breve nelle altre lingue. */}
                        <td className="px-3 py-2">{intlCampo().startsWith("it") ? m.motivo : t(motivoBreve(m.motivo).testo)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{m.fatture}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(m.importo ?? 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="border-t px-3 py-2 text-xs text-muted-foreground">
                  {t("Una fattura può avere più di un motivo: la somma può superare il numero delle fatture.")}
                </p>
              </section>
            )}

            {data.esempi_certe.length > 0 && (
              <section className="rounded-lg border">
                <p className="border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground">
                  {t("Le più grosse che passerebbero, e perché")}
                </p>
                <ul className="divide-y">
                  {data.esempi_certe.map((e) => (
                    <li key={e.fattura_id} className="px-3 py-2 text-sm">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-medium">
                          {e.cedente ?? t("Fornitore")} · {e.numero ?? t("s/n")}
                          {e.data ? ` · ${formatDateShort(e.data)}` : ""}
                        </span>
                        <span className="tabular-nums">{formatCurrency(e.imponibile ?? 0)}</span>
                      </div>
                      {e.motivo && <p className="text-xs text-muted-foreground">{e.motivo}</p>}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {acceso && data.passerebbero > 0 && puoModificare && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2">
                <p className="text-sm">
                  {t("Le fatture nuove si registrano da sole. Queste sono arretrate: le registri adesso, a lotti di 50.")}
                </p>
                <Button size="sm" disabled={registra.isPending} onClick={() => registra.mutate(50)}>
                  {registra.isPending ? t("Registro…") : t("Registra le certe adesso")}
                </Button>
              </div>
            )}
            {acceso === false && (
              <p className="text-sm text-muted-foreground">
                {t("L'interruttore è spento: nessuna di queste si registra da sola.")}
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Numero({ etichetta, valore, tono }: { etichetta: string; valore: string; tono?: "ok" }) {
  return (
    <div className="rounded-lg border px-3 py-2">
      <p className="text-xs text-muted-foreground">{etichetta}</p>
      <p className={`text-lg font-semibold tabular-nums ${tono === "ok" ? "text-emerald-700 dark:text-emerald-400" : ""}`}>{valore}</p>
    </div>
  );
}
