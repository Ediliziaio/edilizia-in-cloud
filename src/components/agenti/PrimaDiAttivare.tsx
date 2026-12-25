/** «Prima di attivare»: dove risponde l'agente, cosa può fare da solo, come saluta, cosa manca (25/12/2026). Nessuna prova parte da qui. */
import { AlertTriangle, Loader2, Power } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { CANALE_AGENTE, cosaPuoFare, mancaPerAttivare } from "@/lib/cosaPuoFareAgente";
import type { UnifiedAgent } from "@/types/unifiedAgent.types";

export function CosaPuoFare({ agente }: { agente: Pick<UnifiedAgent, "tipo" | "tools_config"> }) {
  const t = useT();
  const { puo, nonPuo } = cosaPuoFare(agente);
  if (!puo.length && !nonPuo.length) return null;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px] leading-snug">
      {puo.length > 0 && <><dt className="font-semibold">{t("Può")}</dt><dd className="min-w-0 text-foreground/85">{puo.map((x) => t(x)).join(", ")}</dd></>}
      {nonPuo.length > 0 && <><dt className="font-semibold text-muted-foreground">{t("Non può")}</dt><dd className="min-w-0 text-muted-foreground">{nonPuo.map((x) => t(x)).join(", ")}</dd></>}
    </dl>
  );
}

export function PrimaDiAttivare({ agente, onChiudi, onAttiva, onApri, onProva, inCorso }: {
  agente: UnifiedAgent | null;
  onChiudi: () => void;
  onAttiva: () => void;
  onApri: () => void;
  /** Solo dove esiste una prova vera (agenti vocali Fish). */
  onProva?: () => void;
  inCorso?: boolean;
}) {
  const t = useT();
  const manca = agente ? mancaPerAttivare(agente) : [];
  return (
    <Dialog open={!!agente} onOpenChange={(o) => { if (!o && !inCorso) onChiudi(); }}>
      {agente && (
        <DialogContent className="flex max-h-[90dvh] flex-col gap-4 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{manca.length ? t("Manca ancora qualcosa") : t("Prima di attivare")}</DialogTitle>
            <DialogDescription>{agente.nome} · {t(CANALE_AGENTE[agente.tipo]?.dove ?? "")}</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
            {manca.length > 0 && (
              <ul className="space-y-1 text-sm text-orange-700 dark:text-orange-300">
                {manca.map((m) => <li key={m} className="flex gap-2"><AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />{t(m)}</li>)}
              </ul>
            )}
            <CosaPuoFare agente={agente} />
            {agente.primo_messaggio && (
              <section className="border-t pt-3 text-sm">
                <h3 className="font-semibold">{t("Comincia così")}</h3>
                <p className="mt-1 whitespace-pre-line break-words text-foreground/85">«{agente.primo_messaggio}»</p>
              </section>
            )}
            {!manca.length && agente.tipo !== "chat" && agente.tipo !== "interno" && <p className="text-xs text-muted-foreground">{t("Da quando lo attivi parla con persone vere e usa il credito AI. Puoi metterlo in pausa e correggerlo quando vuoi.")}</p>}
          </div>
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button variant="ghost" onClick={onChiudi} disabled={inCorso}>{t("Annulla")}</Button>
            <Button variant={manca.length ? "default" : "outline"} onClick={onApri} disabled={inCorso}>{manca.length ? t("Apri e completa") : t("Modifica")}</Button>
            {onProva && !manca.length && <Button variant="outline" onClick={onProva} disabled={inCorso}>{t("Provalo prima")}</Button>}
            {!manca.length && <Button onClick={onAttiva} disabled={inCorso}>{inCorso ? <Loader2 className="animate-spin" /> : <Power />}{t("Attiva")}</Button>}
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
