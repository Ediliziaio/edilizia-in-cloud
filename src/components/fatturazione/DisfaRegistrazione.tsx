/**
 * «Disfa la registrazione» di una fattura ricevuta (lotto 7 del 30/11/2026).
 *
 * Vale sia per una registrazione fatta dal sistema sia per una fatta a mano: è la stessa via.
 * Cancella la riga di costo con le sue rate, riporta la fattura a «letta» e annulla la traccia
 * col motivo — che resta nella storia, e da lì in avanti impedisce al giro automatico di rifarla.
 *
 * Il motivo è obbligatorio: lo chiede il database (`fattura_registrazione_disfa`), e lo chiediamo
 * anche qui per non far scoprire il no dopo il clic. Se sul costo c'è già un pagamento, un
 * movimento in prima nota o una nota di credito, il database rifiuta e lo dice in chiaro.
 */
import { useState } from "react";
import { Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useDisfaRegistrazione } from "@/hooks/useRegistrazioneAutomatica";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function DisfaRegistrazione({ fatturaId, companyId, descrizione }: { fatturaId: string; companyId: string | undefined; descrizione?: string }) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const disfa = useDisfaRegistrazione(companyId);
  return (
    <Popover open={aperto} onOpenChange={(v) => { setAperto(v); if (!v) setMotivo(""); }}>
      <PopoverTrigger asChild>
        <Button variant="link" size="sm" aria-label={descrizione && `${t("Disfa")}: ${descrizione}`} className="h-auto min-h-0 min-w-0 gap-1 p-0 text-xs">
          <Undo2 className="h-3 w-3" aria-hidden />
          {t("Disfa")}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 space-y-2">
        <p className="text-sm font-medium">{t("Disfare la registrazione?")}</p>
        <p className="text-xs text-muted-foreground">
          {t("Il costo e le sue rate vengono cancellati e la fattura torna da registrare. Il pagamento già registrato, se c'è, va tolto prima.")}
        </p>
        <Textarea
          aria-label={t("Perché")}
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          rows={3}
          placeholder={t("Es. il conto di costo era sbagliato")}
        />
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={() => setAperto(false)}>{t("Lascia stare")}</Button>
          <Button
            size="sm"
            variant="destructive"
            disabled={!motivo.trim() || disfa.isPending}
            onClick={() => disfa.mutate({ fatturaId, motivo: motivo.trim() }, { onSuccess: () => { setAperto(false); setMotivo(""); } })}
          >
            {disfa.isPending ? t("Disfo…") : t("Disfa la registrazione")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
