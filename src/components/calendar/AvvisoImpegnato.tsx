import { useCallback, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { elencoImpegni, impegniAccavallati } from "@/lib/appuntamenti/impegniPersona";

type Richiesta = Parameters<typeof impegniAccavallati>[0] & { nome?: string };

/**
 * Prima di spostare un appuntamento: se la persona è già impegnata lo dice, con che cosa, e chiede.
 * `via` torna true se è libera o se si sceglie di spostare lo stesso.
 */
export function useAvvisoImpegnato() {
  const t = useT();
  const [domanda, setDomanda] = useState<{ nome: string; elenco: string } | null>(null);
  const risposta = useRef<((si: boolean) => void) | null>(null);
  const rispondi = (si: boolean) => {
    risposta.current?.(si);
    risposta.current = null;
    setDomanda(null);
  };
  const via = useCallback(async ({ nome, ...richiesta }: Richiesta) => {
    const impegni = await impegniAccavallati(richiesta);
    if (!impegni.length) return true;
    risposta.current?.(false);
    return new Promise<boolean>((ok) => {
      risposta.current = ok;
      setDomanda({ nome: nome ?? "", elenco: elencoImpegni(impegni) });
    });
  }, []);
  const avviso = (
    <AlertDialog open={!!domanda} onOpenChange={(aperto) => { if (!aperto) rispondi(false); }}>
      <AlertDialogContent className="sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2 text-base">
            <AlertTriangle className="size-4 shrink-0 text-orange-600" aria-hidden="true" />
            {domanda?.nome ? t("{persona} è già impegnato/a", { persona: domanda.nome }) : t("La persona è già impegnata")}
          </AlertDialogTitle>
          <AlertDialogDescription>{t("Nello stesso orario ha: {elenco}.", { elenco: domanda?.elenco ?? "" })}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("Lascia dov'era")}</AlertDialogCancel>
          <AlertDialogAction onClick={() => rispondi(true)}>{t("Sposta lo stesso")}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { via, avviso };
}
