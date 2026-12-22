import { useState } from "react";
import { ChevronRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useAggiornaSchede } from "@/hooks/useAggiornaSchede";
import { useAllHrProfili } from "@/hooks/useOrganigramma";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { conCollaboratori, motivoResponsabile } from "@/lib/personale/organizzazione";
import type { HrProfilo } from "@/types/hr";

const nomeDi = (p: HrProfilo) => `${p.nome} ${p.cognome}`.trim();

/**
 * Chi nell'organigramma resta staccato perché il suo responsabile non va più bene: un pulsante piccolo che apre
 * l'elenco. Prima era una fascia gialla larga quanto la pagina, sopra tutto (Florin, 22/12/2026).
 */
export function ResponsabiliDaRivedere({ persone, aperta = false, onScegli }: { persone: HrProfilo[]; aperta?: boolean; /** Solo a chi può modificare. */ onScegli?: (p: HrProfilo) => void }) {
  const t = useT();
  const [aperto, setAperto] = useState(aperta);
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
  // Chi aveva lo stesso responsabile sta insieme: di solito il nuovo è uno per tutti.
  const gruppi = new Map<string, HrProfilo[]>(), altri: HrProfilo[] = [];
  for (const p of persone) {
    if (motivoResponsabile(p, tutti) !== "assente") altri.push(p);
    else gruppi.set(p.responsabile_id!, [...(gruppi.get(p.responsabile_id!) ?? []), p]);
  }
  return (
    <div className="min-h-0 space-y-3 overflow-y-auto">
      {[...gruppi].map(([id, gruppo]) => <Gruppo key={id} vecchio={tutti?.find((x) => x.id === id)} gruppo={gruppo} tutti={tutti ?? []} onScegli={onScegli} />)}
      {altri.length > 0 && <ul className="divide-y rounded-lg border">
        {altri.map((p) => <Riga key={p.id} persona={p} onScegli={onScegli}
          nota={p.responsabile_id === p.id ? t("Il responsabile indicato è la persona stessa") : t("I responsabili si rimandano l'uno all'altro")} />)}
      </ul>}
    </div>
  );
}

function Gruppo({ vecchio, gruppo, tutti, onScegli }: { vecchio?: HrProfilo; gruppo: HrProfilo[]; tutti: HrProfilo[]; onScegli?: (p: HrProfilo) => void }) {
  const t = useT();
  const salva = useAggiornaSchede();
  const [nuovo, setNuovo] = useState("");
  const [errori, setErrori] = useState<Record<string, string>>({});
  const attivi = tutti.filter((p) => p.attivo);
  const esclusi = conCollaboratori(gruppo.map((p) => p.id), attivi);
  const titolo = vecchio ? t("Il responsabile, {nome}, non lavora più qui", { nome: nomeDi(vecchio) }) : t("Il responsabile non è più fra le persone attive");
  const assegna = async () => {
    const esito = await salva.mutateAsync(gruppo.map((p) => ({ profilo: p, dati: { responsabile_id: nuovo } })));
    setErrori(esito.errori);
    const n = esito.salvate.length;
    if (n) toast.success(n === 1 ? t("Responsabile assegnato") : t("Responsabile assegnato a {n} persone", { n }));
    if (!Object.keys(esito.errori).length) setNuovo("");
  };
  return (
    <section aria-label={titolo} className="rounded-lg border">
      <div className="space-y-2 rounded-t-lg border-b bg-slate-50 px-3 py-2.5">
        <h3 className="text-sm font-medium">{titolo}</h3>
        {onScegli && <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void assegna(); }}>
          <UniformSelect aria-label={t("Nuovo responsabile")} className="h-10 min-w-0 flex-1 bg-white" value={nuovo} disabled={salva.isPending} onChange={(e) => setNuovo(e.target.value)}>
            <option value="">{t("Scegli il nuovo responsabile")}</option>
            {attivi.filter((p) => !esclusi.has(p.id)).map((p) => <option key={p.id} value={p.id}>{nomeDi(p)}{p.mansione ? ` · ${p.mansione}` : ""}</option>)}
          </UniformSelect>
          <Button type="submit" size="sm" className="h-10 shrink-0 gap-2" disabled={!nuovo || salva.isPending}>
            {salva.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {gruppo.length === 1 ? t("Assegna") : t("Assegna a tutti e {n}", { n: gruppo.length })}
          </Button>
        </form>}
      </div>
      <ul className="divide-y">{gruppo.map((p) => <Riga key={p.id} persona={p} nota={p.mansione} errore={errori[p.id]} onScegli={onScegli} />)}</ul>
    </section>
  );
}

function Riga({ persona, nota, errore, onScegli }: { persona: HrProfilo; nota?: string | null; errore?: string; onScegli?: (p: HrProfilo) => void }) {
  const t = useT();
  const nome = nomeDi(persona);
  const testo = <span className="min-w-0 flex-1 text-left">
    <span className="block truncate text-sm font-medium">{nome}</span>
    {nota && <span className="block text-xs text-muted-foreground">{nota}</span>}
    {errore && <span role="alert" className="block text-xs text-destructive">{t(errore)}</span>}
  </span>;
  return (
    <li>
      {onScegli ? (
        <button type="button" aria-label={t("Scegli il responsabile di {nome}", { nome })} onClick={() => onScegli(persona)}
          className="flex min-h-12 w-full items-center gap-3 px-3 py-2 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2">
          {testo}<ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      ) : <div className="flex min-h-12 items-center px-3 py-2">{testo}</div>}
    </li>
  );
}
