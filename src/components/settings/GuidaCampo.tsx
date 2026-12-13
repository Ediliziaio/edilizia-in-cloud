import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { RegoleCampo } from "@/lib/campo/regoleCampo";

const ruoli = {
  ognuno: "Ogni operaio registra la propria giornata",
  capo: "Il responsabile compila per la squadra",
  ore_proprie: "Ciascuno indica le ore e il responsabile descrive i lavori",
};
const ore = { capo: "Il capo inserisce le ore", timbrature: "Il capo controlla le ore timbrate" };

export function GuidaCampo({ regole, applica, riepilogo, disabled }: {
  regole: RegoleCampo;
  applica: (regole: RegoleCampo) => void;
  riepilogo: (regole: RegoleCampo) => string[];
  disabled: boolean;
}) {
  const t = useT();
  const [aperta, apri] = useState(false);
  const [passo, vai] = useState(0);
  const [scelte, scegli] = useState(regole);
  const misto = scelte.chiCompila === "ore_proprie";
  return <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 p-4">
    <div className="min-w-0 text-sm">
      <p className="font-semibold">{t(ruoli[regole.chiCompila])}</p>
      <p className="text-muted-foreground">{regole.chiCompila === "ore_proprie" ? t("Ore individuali") : t(ore[regole.oreDalle])}</p>
    </div>
    <Dialog open={aperta} onOpenChange={v => { if (v) { scegli(regole); vai(0); } apri(v); }}>
      <DialogTrigger asChild><Button type="button" disabled={disabled} variant="outline">{t("Configurazione guidata")}</Button></DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t(["Chi racconta la giornata?", "Come raccogliete le ore di squadra?", "Controlla le scelte"][passo])}</DialogTitle>
          <DialogDescription>{t("Passaggio {n} di 3", {n: passo+1})} · {t("Le modifiche restano in bozza fino al salvataggio.")}</DialogDescription>
        </DialogHeader>
        <div className="flex gap-1" aria-hidden="true">{[0,1,2].map(n => <span key={n} className={`h-1 flex-1 rounded-full ${n <= passo ? "bg-primary" : "bg-muted"}`}/>)}</div>
        {passo === 2 ? <ul className="list-disc space-y-3 pl-5 text-sm">{riepilogo(scelte).map(r => <li key={r}>{r}</li>)}</ul>
          : passo === 1 && misto ? <p>{t("Ciascuno conferma le proprie ore. La preferenza per le ore di squadra resta memorizzata.")}</p>
          : Object.entries(passo === 0 ? ruoli : ore).map(([k, testo]) => (
            <button type="button" key={k} className="rounded-lg border p-4 text-left text-sm hover:bg-muted aria-pressed:border-primary aria-pressed:bg-primary/5 aria-pressed:font-semibold"
              aria-pressed={(passo === 0 ? scelte.chiCompila : scelte.oreDalle) === k}
              onClick={() => scegli({...scelte, [passo === 0 ? "chiCompila" : "oreDalle"]: k})}>{t(testo)}</button>
          ))}
        <div className="flex flex-wrap justify-between gap-2">
          <Button type="button" variant="ghost" onClick={() => passo ? vai(passo-1) : apri(false)}>{t(passo ? "Indietro" : "Chiudi")}</Button>
          <Button type="button" disabled={disabled} onClick={() => {
            if (passo < 2) vai(passo+1);
            else { applica(scelte); apri(false); }
          }}>{t(passo === 2 ? "Applica alla bozza" : "Avanti")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  </div>;
}
