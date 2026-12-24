import { Truck } from "lucide-react";
import { useMezzi } from "@/hooks/useMezzi";
import { usePianoMezziCantiere } from "@/hooks/usePianoMezziCantiere";
import { pianoAttivo, pianoPerFase } from "@/lib/mezzi/pianoCantiere";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const data = (g: string) => g.slice(0, 10).split("-").reverse().slice(0, 2).join("/");

export function MezziPrevistiSintesi({ orderId, faseId, oggi }: { orderId: string; faseId: string; oggi: string }) {
  const t = useT();
  const { data: mezzi } = useMezzi();
  const { piani } = usePianoMezziCantiere(orderId, true, false);
  const prenotati = (piani.data ?? []).filter((p) => pianoPerFase(p, faseId) && pianoAttivo(p, oggi));
  if (!prenotati.length) return null;
  return <section className="space-y-2" aria-label={t("Mezzi previsti")}>
    <h4 className="text-[13px] font-semibold">{t("Mezzi previsti")}</h4>
    <ul className="divide-y rounded-xl border">
      {prenotati.slice(0, 3).map((p) => <li key={p.id} className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-1.5 text-[13px]">
        <Truck className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="font-medium">{mezzi?.find((m) => m.id === p.mezzo_id)?.nome ?? t("Mezzo pianificato")}{p.quantita > 1 ? ` × ${p.quantita}` : ""}</span>
        <span className="text-xs tabular-nums text-muted-foreground sm:ml-auto">{p.al ? t("Dal {dal} al {al}", { dal: data(p.dal), al: data(p.al) }) : t("Dal {dal}", { dal: data(p.dal) })} · {p.fase_ids.length ? t("sulla fase") : t("sulla commessa")}</span>
      </li>)}
      {prenotati.length > 3 && <li className="px-3 py-1.5 text-xs text-muted-foreground">{t("Altre {n} prenotazioni nella scheda Mezzi", { n: prenotati.length - 3 })}</li>}
    </ul>
  </section>;
}
