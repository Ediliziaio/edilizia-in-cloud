/**
 * Da telefono le tre cose che si cercano aprendo una commessa: chiamare il cliente, farsi portare al cantiere, aprire i
 * documenti (25/12/2026). Prima «Naviga» stava quasi una schermata e mezza più giù e i documenti dentro «⋯».
 * Tre posti uguali, sempre nello stesso ordine. Se il telefono o l'indirizzo manca, il tocco lo dice.
 */
import { FolderOpen, Navigation, Phone, type LucideIcon } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { linkNavigatore, linkTelefono } from "@/lib/orders/contattiTelefono";
import { cn } from "@/lib/utils";

const POSTO = "flex min-h-12 min-w-0 items-center justify-center gap-1.5 rounded-xl border bg-card px-1 text-sm font-semibold text-foreground max-[359px]:flex-col max-[359px]:gap-0.5 max-[359px]:py-1.5 active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function AzioniSubito({ telefono, indirizzo, senzaCliente = false, onDocumenti, onPreparaDocumenti }: {
  telefono?: string | null;
  indirizzo?: string | null;
  /** Commessa interna: non c'è nessuno da chiamare. */
  senzaCliente?: boolean;
  onDocumenti: () => void;
  /** Il dito è sul pulsante: chi vuole prepara la finestra. */
  onPreparaDocumenti?: () => void;
}) {
  const t = useT();
  const voce = (Icona: LucideIcon, nome: string, href: string | null, manca: string, fuori = false) => {
    const dentro = <><Icona className="size-[18px] shrink-0 text-orange-600 dark:text-orange-400" aria-hidden="true" /><span className="truncate">{nome}</span></>;
    return href
      ? <a className={POSTO} href={href} {...(fuori ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{dentro}</a>
      : <button type="button" aria-disabled="true" className={cn(POSTO, "opacity-50")} onClick={() => toast({ title: manca })}>{dentro}</button>;
  };
  return (
    <div role="group" aria-label={t("Azioni rapide")} data-azioni-subito="" className={cn("grid gap-2", senzaCliente ? "grid-cols-2" : "grid-cols-3")}>
      {!senzaCliente && voce(Phone, t("Chiama"), linkTelefono(telefono), t("Il telefono del cliente non è inserito."))}
      {voce(Navigation, t("Naviga"), linkNavigatore(indirizzo), t("L'indirizzo del cantiere non è inserito."), true)}
      <button type="button" className={POSTO} onPointerDown={onPreparaDocumenti} onClick={onDocumenti}>
        <FolderOpen className="size-[18px] shrink-0 text-orange-600 dark:text-orange-400" aria-hidden="true" /><span className="truncate">{t("Documenti")}</span>
      </button>
    </div>
  );
}
