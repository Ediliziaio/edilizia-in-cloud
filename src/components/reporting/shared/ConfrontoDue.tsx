/** Due persone una accanto all'altra, un numero per riga: lo stesso pezzo per i venditori e per gli operatori. */
import { useState } from "react";
import { GitCompareArrows } from "lucide-react";
import { Pannello, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

export interface VoceConfronto<R> {
  nome: string;
  /** `null` = il numero non c'è: si scrive «—» e nessuno dei due è davanti. */
  valore: (r: R) => number | null | undefined;
  testo: (v: number) => string;
  meglioSeMinore?: boolean;
}

export function ConfrontoDue<R>({ persone, voci, vuoto }: {
  persone: ReadonlyArray<{ id: string; nome: string; dati: R }>;
  voci: ReadonlyArray<VoceConfronto<R>>;
  /** Cosa scrivere quando non c'è nessuno da confrontare. */
  vuoto: string;
}) {
  const t = useT();
  // Si parte dai primi due: una pagina con due tendine vuote non dice niente.
  const [scelti, scegli] = useState<[string, string]>(["", ""]);
  if (persone.length < 2) return <Pannello icona={GitCompareArrows} titolo={t("Confronto")}><Vuoto>{vuoto}</Vuoto></Pannello>;
  const a = persone.find((p) => p.id === scelti[0]) ?? persone.find((p) => p.id !== scelti[1])!;
  const b = persone.find((p) => p.id === scelti[1] && p.id !== a.id) ?? persone.find((p) => p.id !== a.id)!;

  const tendina = (lato: 0 | 1) => {
    const questo = lato ? b : a, altro = lato ? a : b;
    return (
      <Select value={questo.id} onValueChange={(id) => scegli(lato ? [a.id, id] : [id, b.id])}>
        <SelectTrigger className="h-9 min-w-0" aria-label={t(lato ? "Seconda persona" : "Prima persona")}><SelectValue /></SelectTrigger>
        <SelectContent>{persone.filter((p) => p.id !== altro.id).map((p) => <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>)}</SelectContent>
      </Select>
    );
  };
  const barra = (quota: number, davanti: boolean, destra: boolean) => (
    <span aria-hidden="true" className={cn("flex h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted max-sm:hidden", destra && "justify-end")}>
      <span className="h-full rounded-full" style={{ width: `${quota}%`, background: davanti ? "var(--tinta-blu)" : "hsl(var(--muted-foreground) / 0.35)" }} />
    </span>
  );

  return (
    <Pannello icona={GitCompareArrows} titolo={t("Confronto")} nota={t("in blu chi è davanti")}>
      <div className="grid grid-cols-[minmax(0,1fr)_7.5rem_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[minmax(0,1fr)_11rem_minmax(0,1fr)]">
        {tendina(0)}<span />{tendina(1)}
      </div>
      <dl className="mt-2 divide-y divide-border/60">
        {voci.map((v) => {
          const x = v.valore(a.dati), y = v.valore(b.dati);
          const massimo = Math.max(Math.abs(x ?? 0), Math.abs(y ?? 0), Number.EPSILON);
          const avanti = x == null || y == null || x === y ? 0 : (x > y) !== !!v.meglioSeMinore ? -1 : 1;
          return (
            <div key={v.nome} className="grid grid-cols-[minmax(0,1fr)_7.5rem_minmax(0,1fr)] items-center gap-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_11rem_minmax(0,1fr)]">
              <dd className="flex items-center gap-3">
                {barra((Math.abs(x ?? 0) / massimo) * 100, avanti < 0, true)}
                <span className={cn("w-28 shrink-0 text-right text-sm tabular-nums max-sm:w-full", avanti < 0 ? "font-bold text-foreground" : "text-muted-foreground")}>{x == null ? "—" : v.testo(x)}</span>
              </dd>
              <dt className="order-none text-center text-xs font-medium text-muted-foreground">{t(v.nome)}</dt>
              <dd className="flex items-center gap-3">
                <span className={cn("w-28 shrink-0 text-sm tabular-nums max-sm:w-full", avanti > 0 ? "font-bold text-foreground" : "text-muted-foreground")}>{y == null ? "—" : v.testo(y)}</span>
                {barra((Math.abs(y ?? 0) / massimo) * 100, avanti > 0, false)}
              </dd>
            </div>
          );
        })}
      </dl>
    </Pannello>
  );
}
