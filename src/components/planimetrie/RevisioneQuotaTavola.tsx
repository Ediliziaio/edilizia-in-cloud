import { useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { QuotaAperturaLetta } from "@/lib/planimetrie/quoteApertureTavola";

type Punto = { x: number; y: number };
const limita = (n: number) => Math.max(0, Math.min(1, n));

export function RevisioneQuotaTavola({ src, larghezza, altezza, quota, onSalva }: {
  src: string; larghezza: number; altezza: number;
  quota?: QuotaAperturaLetta;
  onSalva: (nuova: QuotaAperturaLetta) => void;
}) {
  const t = useT();
  const [aperta, setAperta] = useState(false);
  const [punto, setPunto] = useState<Punto | null>(null);
  const [base, setBase] = useState("");
  const [quotaH, setQuotaH] = useState("");
  function reimposta() {
    setPunto(quota ? { x: quota.zona.x + quota.zona.larghezza / 2, y: quota.zona.y + quota.zona.altezza / 2 } : null);
    const [b = "", h = ""] = quota?.testo.split("/") ?? [];
    setBase(b);
    setQuotaH(h);
  }
  function apri(valore: boolean) {
    if (valore) reimposta();
    setAperta(valore);
  }
  function sposta(e: KeyboardEvent<HTMLButtonElement>) {
    const frecce: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const delta = frecce[e.key];
    if (!delta) return;
    e.preventDefault();
    const passo = e.shiftKey ? 0.025 : 0.003;
    setPunto(p => ({ x: limita((p?.x ?? 0.5) + delta[0] * passo), y: limita((p?.y ?? 0.5) + delta[1] * passo) }));
  }
  const valida = (s: string) => /^[1-9]\d{1,2}$/.test(s);
  const validaQuota = punto && valida(base) && valida(quotaH);
  function salva() {
    if (!validaQuota) return;
    const lato = Math.min(larghezza, altezza) * 0.025;
    const cx = Math.max(0.5 / larghezza, Math.min(1 - 0.5 / larghezza, punto.x));
    const cy = Math.max(0.5 / altezza, Math.min(1 - 0.5 / altezza, punto.y));
    const w = Math.min(lato / larghezza, 2 * cx, 2 * (1 - cx));
    const h = Math.min(lato / altezza, 2 * cy, 2 * (1 - cy));
    onSalva({ testo: `${base}/${quotaH}`, zona: { x: cx - w / 2, y: cy - h / 2, larghezza: w, altezza: h } });
    setAperta(false);
  }
  const dettaglio = Math.min(larghezza, altezza) * 0.13;
  return <Dialog open={aperta} onOpenChange={apri}>
    <DialogTrigger asChild><Button type="button" size="sm" variant="outline">{quota ? t("Correggi quota") : t("Aggiungi quota")}</Button></DialogTrigger>
    <DialogContent ampiezza="spazio" struttura="scorrevole">
      <DialogHeader>
        <DialogTitle>{quota ? t("Correggi quota") : t("Aggiungi quota")}</DialogTitle>
        <DialogDescription>{t("Seleziona la scritta sulla tavola e trascrivi la larghezza e l’altezza in centimetri. Puoi regolare il punto con le frecce.")}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(12rem,0.65fr)]">
        <div className="flex items-center justify-center rounded-lg border bg-muted/25 p-2">
          <button type="button" aria-label={t("Posizione della quota sulla tavola")} onKeyDown={sposta}
            className="relative inline-flex max-w-full cursor-crosshair focus-visible:ring-2 focus-visible:ring-ring"
            onClick={e => {
              if (!e.detail) { setPunto(p => p ?? { x: 0.5, y: 0.5 }); return; }
              const r = e.currentTarget.getBoundingClientRect();
              if (r.width && r.height) setPunto({ x: limita((e.clientX - r.left) / r.width), y: limita((e.clientY - r.top) / r.height) });
            }}>
            <img src={src} alt={t("Tavola originale")} className="block h-auto max-h-[48vh] w-auto max-w-full" draggable={false} />
            {punto && <span aria-hidden="true" className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary bg-primary/15 ring-1 ring-white"
              style={{ left: `${punto.x * 100}%`, top: `${punto.y * 100}%` }} />}
          </button>
        </div>
        <div className="space-y-3">
          {punto && <svg role="img" aria-label={t("Dettaglio ingrandito della scritta")} className="aspect-square max-h-56 w-full rounded-md border bg-white"
            viewBox={`${punto.x * larghezza - dettaglio / 2} ${punto.y * altezza - dettaglio / 2} ${dettaglio} ${dettaglio}`}>
            <image href={src} width={larghezza} height={altezza} />
          </svg>}
          <label className="block text-sm">{t("Larghezza (cm)")}<Input type="number" min="10" max="999" step="1" inputMode="numeric" value={base} onChange={e => setBase(e.target.value)} /></label>
          <label className="block text-sm">{t("Altezza (cm)")}<Input type="number" min="10" max="999" step="1" inputMode="numeric" value={quotaH} onChange={e => setQuotaH(e.target.value)} /></label>
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={reimposta}>{t("Reimposta")}</Button>
        <Button type="button" variant="outline" onClick={() => apri(false)}>{t("Annulla")}</Button>
        <Button type="button" disabled={!validaQuota} onClick={salva}>{t("Conferma quota")}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
