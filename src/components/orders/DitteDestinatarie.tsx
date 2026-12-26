import { useId, useState } from "react";
import { X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { DurcPastiglia } from "@/components/subappaltatori/VisteDitte";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface DittaDestinataria {
  id: string;
  nome: string;
  email: string | null;
  /** `undefined`: non lo sappiamo, e allora non si dice niente. */
  durc?: string | null;
}

const MASSIMO = 50;

/** A chi chiedere il prezzo: una o più ditte dallo stesso elenco, con quello che serve per sceglierle. */
export function DitteDestinatarie({ ditte, scelte, onCambia, oggi, inCarico, disabilitato }: {
  ditte: readonly DittaDestinataria[]; scelte: readonly string[]; onCambia: (ids: string[]) => void;
  oggi: string; inCarico?: boolean; disabilitato?: boolean;
}) {
  const t = useT();
  const id = useId();
  const [cerca, setCerca] = useState("");
  const parole = cerca.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const visibili = ditte.filter((d) => parole.every((p) => d.nome.toLowerCase().includes(p)));
  const nomi = new Map(ditte.map((d) => [d.id, d.nome]));
  const togli = (ditta: string) => onCambia(scelte.filter((s) => s !== ditta));

  return <fieldset className="min-w-0 space-y-1.5" disabled={disabilitato}>
    <legend className="mb-1.5 text-xs font-medium">{t("Ditte a cui chiedere il prezzo")}{scelte.length > 0 && ` · ${scelte.length}`}</legend>
    {scelte.length > 0 && <ul className="flex flex-wrap gap-1" aria-label={t("Ditte scelte")}>
      {scelte.map((s) => <li key={s}><Badge variant="secondary" className="gap-1 pr-1 font-medium">
        {nomi.get(s) ?? "…"}
        <button type="button" className="tap-compact rounded p-0.5 hover:bg-background" aria-label={t("Togli {ditta}", { ditta: nomi.get(s) ?? "" })} onClick={() => togli(s)}>
          <X className="size-3" aria-hidden="true" />
        </button>
      </Badge></li>)}
    </ul>}
    <Input id={id} type="search" className="h-9 bg-background" aria-label={t("Cerca ditta")} value={cerca} onChange={(e) => setCerca(e.target.value)}
      placeholder={inCarico ? t("Carico le ditte…") : t("Cerca ditta")} />
    {ditte.length > 0 && <ul className="max-h-44 divide-y overflow-y-auto rounded-md border bg-background">
      {visibili.map((d) => {
        const si = scelte.includes(d.id);
        return <li key={d.id}><label className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-[13px] hover:bg-muted/50">
          <input type="checkbox" className="accent-primary" aria-label={d.nome} checked={si} disabled={!si && scelte.length >= MASSIMO}
            onChange={() => si ? togli(d.id) : onCambia([...scelte, d.id])} />
          <span className="min-w-0 flex-1">
            <span className="block truncate" title={d.nome}>{d.nome}</span>
            <span className="block truncate text-xs text-muted-foreground">{d.email || t("Email da aggiungere all’invio")}</span>
          </span>
          {d.durc !== undefined && <DurcPastiglia scadenza={d.durc} oggi={oggi} />}
        </label></li>;
      })}
      {!visibili.length && <li className="px-2.5 py-2 text-[13px] text-muted-foreground">{t("Nessuna ditta con questo nome.")}</li>}
    </ul>}
  </fieldset>;
}
