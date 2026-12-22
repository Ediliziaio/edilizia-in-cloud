import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAllHrProfili } from "@/hooks/useOrganigramma";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { motivoResponsabile } from "@/lib/personale/organizzazione";
import type { HrProfilo } from "@/types/hr";

/**
 * Chi nell'organigramma resta staccato perché il suo responsabile non va più bene: un pulsante piccolo che apre
 * l'elenco. Prima era una fascia gialla larga quanto la pagina, sopra tutto (Florin, 22/12/2026).
 */
export function ResponsabiliDaRivedere({ persone, aperta = false, onScegli }: { persone: HrProfilo[]; aperta?: boolean; /** Solo a chi può modificare. */ onScegli?: (p: HrProfilo) => void }) {
  const t = useT();
  const [aperto, setAperto] = useState(aperta);
  if (!persone.length) return null;
  return <>
    <Button type="button" variant="ghost" size="sm" className="min-h-9 gap-2 font-normal text-foreground max-sm:min-h-11" aria-haspopup="dialog" onClick={() => setAperto(true)}>
      <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />{t("Responsabile da rivedere")} · {persone.length}
      <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
    </Button>
    <Dialog open={aperto} onOpenChange={setAperto}>
      <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("Responsabile da rivedere")} · {persone.length}</DialogTitle>
          <DialogDescription>{t("Queste persone nell'organigramma restano staccate dalle altre finché non si sceglie il responsabile giusto.")}</DialogDescription>
        </DialogHeader>
        <Elenco persone={persone} onScegli={onScegli} />
      </DialogContent>
    </Dialog>
  </>;
}

function Elenco({ persone, onScegli }: { persone: HrProfilo[]; onScegli?: (p: HrProfilo) => void }) {
  const t = useT();
  // L'organigramma legge solo chi lavora ancora: il nome di chi è andato via sta nell'elenco completo.
  const { data: tutti } = useAllHrProfili();
  const motivo = (p: HrProfilo) => {
    const r = tutti?.find((x) => x.id === p.responsabile_id);
    switch (motivoResponsabile(p, tutti)) {
      case "stesso": return t("Il responsabile indicato è la persona stessa");
      case "giro": return t("I responsabili si rimandano l'uno all'altro");
      default: return r ? t("Il responsabile, {nome}, non lavora più qui", { nome: `${r.nome} ${r.cognome}`.trim() }) : t("Il responsabile non è più fra le persone attive");
    }
  };
  return (
    <ul className="min-h-0 divide-y overflow-y-auto rounded-lg border">
      {persone.map((p) => {
        const nome = `${p.nome} ${p.cognome}`.trim();
        const testo = <span className="min-w-0 flex-1 text-left">
          <span className="block truncate text-sm font-medium">{nome}</span>
          <span className="block text-xs text-muted-foreground">{motivo(p)}</span>
        </span>;
        return (
          <li key={p.id}>
            {onScegli ? (
              <button type="button" aria-label={t("Scegli il responsabile di {nome}", { nome })} onClick={() => onScegli(p)}
                className="flex min-h-12 w-full items-center gap-3 px-3 py-2 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2">
                {testo}<ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            ) : <div className="flex min-h-12 items-center px-3 py-2">{testo}</div>}
          </li>
        );
      })}
    </ul>
  );
}
