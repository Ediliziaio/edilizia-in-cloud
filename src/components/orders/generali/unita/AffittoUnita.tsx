// src/components/orders/generali/unita/AffittoUnita.tsx
// L'affitto di un'unità: chi c'è dentro, canone al mese, inizio e scadenza. Finché non serve è un bottone solo.
import { useId, useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { dataBreve, euroPreciso, inCampo, leggiCampo, oggi } from "@/components/orders/generali/unita/aspetto";
import { messaggioGenerale } from "@/hooks/useCommesseGenerali";
import { useSalvaAffitto } from "@/hooks/useGeneraleUnita";
import { scadenzaVicina } from "@/lib/orders/generali/affitti";
import type { UnitaGenerale } from "@/lib/orders/generali/unita";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function AffittoUnita({ generaleId, u, modifica }: { generaleId: string; u: UnitaGenerale; modifica: boolean }) {
  const t = useT();
  const id = useId();
  const salva = useSalvaAffitto(generaleId);
  const a = u.affitto ?? null;
  const [aperto, setAperto] = useState(false);
  const [v, setV] = useState({ inquilino: "", canone: "", dal: "", scadenza: "" });
  if (!a && (!modifica || u.stato !== "libera" || u.divisaIl)) return null;

  const apri = () => { setV({ inquilino: a?.inquilino ?? "", canone: inCampo(a?.canone ?? null), dal: a?.dal ?? "", scadenza: a?.scadenza ?? "" }); setAperto(true); };
  const canone = leggiCampo(v.canone);
  const rovescio = !!v.dal && !!v.scadenza && v.scadenza < v.dal;
  const puo = typeof canone === "number" && canone > 0 && !rovescio && !salva.isPending;
  const manda = (c: number | null) => salva.mutate({ orderId: u.orderId, canone: c, inquilino: v.inquilino, dal: v.dal || null, scadenza: v.scadenza || null }, {
    onSuccess: () => { toast.success(c === null ? t("{sigla} non è più in affitto", { sigla: u.sigla }) : t("Affitto salvato")); setAperto(false); },
    onError: (e) => toast.error(messaggioGenerale(e, "l'affitto")),
  });

  if (!aperto) {
    if (!a) return <Button type="button" size="sm" variant="ghost" className="h-8 gap-1.5 px-2 text-muted-foreground" onClick={apri}><KeyRound className="size-3.5" aria-hidden="true" />{t("Metti in affitto")}</Button>;
    const giorni = scadenzaVicina(a, oggi());
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm">
        <div className="min-w-0">
          <p><span className="font-medium">{t("In affitto")}</span>{a.inquilino && <> · {a.inquilino}</>}{a.canone !== null && <> · <span className="tabular-nums">{t("{importo} al mese", { importo: euroPreciso(a.canone) })}</span></>}</p>
          {(a.dal || a.scadenza) && <p className="text-xs text-muted-foreground">
            {[a.dal && t("dal {data}", { data: dataBreve(a.dal) }), a.scadenza && t("scade il {data}", { data: dataBreve(a.scadenza) })].filter(Boolean).join(" · ")}
            {giorni !== null && <span className="text-orange-700 dark:text-orange-300"> · {giorni < 0 ? t("già scaduto") : giorni === 0 ? t("scade oggi") : giorni === 1 ? t("manca 1 giorno") : t("mancano {n} giorni", { n: giorni })}</span>}
          </p>}
        </div>
        {modifica && <Button type="button" size="sm" variant="outline" className="h-8" onClick={apri}>{t("Modifica")}</Button>}
      </div>
    );
  }
  return (
    <form className="grid gap-2 rounded-md border bg-muted/30 p-3" onSubmit={(e) => { e.preventDefault(); if (puo) manda(canone as number); }}>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1"><Label htmlFor={`${id}-canone`} className="text-xs">{t("Canone al mese")} (€)</Label><Input id={`${id}-canone`} autoFocus className="h-9" inputMode="decimal" value={v.canone} aria-invalid={!!v.canone.trim() && !(typeof canone === "number" && canone > 0)} onChange={(e) => setV({ ...v, canone: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor={`${id}-chi`} className="text-xs">{t("Inquilino")}</Label><Input id={`${id}-chi`} className="h-9" maxLength={200} value={v.inquilino} onChange={(e) => setV({ ...v, inquilino: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor={`${id}-dal`} className="text-xs">{t("Dal")}</Label><Input id={`${id}-dal`} className="h-9" type="date" value={v.dal} onChange={(e) => setV({ ...v, dal: e.target.value })} /></div>
        <div className="space-y-1"><Label htmlFor={`${id}-fino`} className="text-xs">{t("Scadenza")}</Label><Input id={`${id}-fino`} className="h-9" type="date" value={v.scadenza} aria-invalid={rovescio} onChange={(e) => setV({ ...v, scadenza: e.target.value })} /></div>
      </div>
      {rovescio && <p role="alert" className="text-xs text-destructive">{t("La scadenza viene prima dell'inizio.")}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {a && <Button type="button" size="sm" variant="ghost" className="mr-auto" disabled={salva.isPending} onClick={() => manda(null)}>{t("Non è più in affitto")}</Button>}
        <Button type="button" size="sm" variant="outline" disabled={salva.isPending} onClick={() => setAperto(false)}>{t("Annulla")}</Button>
        <Button type="submit" size="sm" disabled={!puo}>{salva.isPending && <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />}{t("Salva")}</Button>
      </div>
    </form>
  );
}
