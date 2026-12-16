import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { ALTEZZA_PIANO, SPESSORE_TRAMEZZO, DESTINAZIONI, type Destinazione } from "./adattatore";
import { leggiMisura, scriviMetri } from "./misure";

function lato(valore: string, unita: "m" | "cm") {
  const testo = valore.trim();
  const cm = leggiMisura(/^[\d.,]+$/.test(testo) ? testo + " " + unita : testo);
  return cm !== null && cm >= 50 && Number.isSafeInteger(Math.round(cm * 10)) ? cm : null;
}

type Props = {
  prima: boolean;
  tipoIniziale?: Destinazione;
  errore?: string;
  chiudi: () => void;
  aggiungi: (larghezza: number, lunghezza: number, nome: string | undefined, tipo: Destinazione) => void;
};

export function StanzaGuidata({ prima, chiudi, aggiungi, tipoIniziale, errore }: Props) {
  const t = useT();
  const [unita, setUnita] = useState<"cm" | "m">("m");
  const [tipo, setTipo] = useState<Destinazione>(tipoIniziale ?? "altro");
  const [nome, setNome] = useState("");
  const [x, setX] = useState("");
  const [y, setY] = useState("");
  const [inviato, setInviato] = useState(false);
  const w = lato(x, unita);
  const h = lato(y, unita);
  const scala = w && h ? Math.min(110 / w, 74 / h) : 0;
  const formato = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 3 });
  return <Dialog open onOpenChange={v => { if (!v) chiudi(); }}>
    <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-md overflow-y-auto rounded-2xl p-5"
      onKeyDown={e => e.stopPropagation()}>
      <DialogHeader className="text-left">
        <DialogTitle>{t(prima ? "Crea la prima stanza" : "Aggiungi una stanza")}</DialogTitle>
        <DialogDescription>{t("Misura i due lati interni, da muro a muro. I muri vengono aggiunti all’esterno.")}</DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={e => {
        e.preventDefault();
        if (!w || !h) {
          setInviato(true);
          e.currentTarget.querySelector<HTMLInputElement>(!w ? "#pl-larghezza" : "#pl-lunghezza")?.focus();
          return;
        }
        const etichetta = DESTINAZIONI.find(d => d.valore === tipo)?.etichetta.split(" /")[0];
        aggiungi(w, h, nome.trim() || (tipo !== "altro" ? etichetta : undefined), tipo);
      }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="pl-tipo">{t("Che stanza è")}</Label>
            <UniformSelect id="pl-tipo" value={tipo} onChange={e => setTipo(e.target.value as Destinazione)}
              className="h-10 w-full rounded-md border bg-background px-2 text-sm">
              {DESTINAZIONI.map(d => <option key={d.valore} value={d.valore}>{t(d.etichetta)}</option>)}
            </UniformSelect>
          </div>
          <div className="space-y-1">
            <Label htmlFor="pl-nome">{t("Nome (facoltativo)")}</Label>
            <Input id="pl-nome" value={nome} placeholder={t("es. Camera ospiti")} onChange={e => setNome(e.target.value)} />
          </div>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold">{t("Misure interne")}</span>
          <div className="flex rounded-lg bg-muted p-1" role="group" aria-label={t("Unità di misura")}>
            {(["m", "cm"] as const).map(u => <Button key={u} type="button" size="sm" aria-pressed={unita === u}
              variant={unita === u ? "outline" : "ghost"} onClick={() => {
                if (u === unita) return;
                const converti = (v: string) => {
                  const cm = leggiMisura(/^[\d.,]+$/.test(v.trim()) ? v.trim() + " " + unita : v);
                  return cm === null ? v : (u === "m" ? cm / 100 : cm).toFixed(u === "m" ? 3 : 1).replace(/\.?0+$/, "").replace(".", ",");
                };
                setX(converti(x)); setY(converti(y)); setUnita(u);
              }}>{u}</Button>)}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {([["larghezza", t("Larghezza"), x, setX, w, "3,50", "350"], ["lunghezza", t("Lunghezza"), y, setY, h, "4,00", "400"]] as const)
            .map(([id, label, value, set, cm, mHint, cmHint]) => <div key={id} className="space-y-1">
              <Label htmlFor={"pl-"+id}>{label} ({unita})</Label>
              <Input id={"pl-"+id} inputMode="decimal" value={value} onChange={e => set(e.target.value)}
                placeholder={unita === "m" ? mHint : cmHint} aria-invalid={inviato && !cm}
                aria-describedby={inviato && !cm ? "pl-errore" : undefined} />
            </div>)}
        </div>
        {inviato && (!w || !h) && <p id="pl-errore" role="alert" className="text-sm text-destructive">
          {t("Inserisci entrambi i lati. Il minimo è 0,50 m o 50 cm per lato.")}</p>}
        <div role="status" className="flex min-h-24 items-center justify-center gap-3 rounded-xl border bg-muted/40 p-2 text-sm">
          {w && h ? <>
            <svg viewBox="0 0 124 88" aria-hidden="true" className="h-20 w-1/3 text-primary">
              <rect x={62-w*scala/2} y={44-h*scala/2} width={w*scala} height={h*scala} fill="currentColor" fillOpacity=".09" stroke="currentColor" strokeWidth="4" />
            </svg>
            <div className="min-w-0 break-words"><span className="text-muted-foreground">{t("Superficie interna")}</span>
              <strong className="block text-xl">{formato(w*h/10000)} m²</strong>
              {scriviMetri(w)} × {scriviMetri(h)} m</div>
          </> : <span className="px-3 text-center text-muted-foreground">{t("Inserisci le due misure per vedere la forma e i metri quadrati.")}</span>}
        </div>
        <p className="text-xs text-muted-foreground">{t("Valori iniziali da verificare")} · {t("altezza")} {scriviMetri(ALTEZZA_PIANO)} m · {t("nuovi muri")} {SPESSORE_TRAMEZZO} cm</p>
        {!prima && <p className="text-xs text-muted-foreground">{t("La stanza viene aggiunta a destra della pianta. Controlla la posizione delle pareti.")}</p>}
        {errore && <p role="alert" className="text-sm text-destructive">{errore}</p>}
        <Button type="submit" className="w-full">{t("Aggiungi la stanza")} <ArrowRight /></Button>
      </form>
    </DialogContent>
  </Dialog>;
}
