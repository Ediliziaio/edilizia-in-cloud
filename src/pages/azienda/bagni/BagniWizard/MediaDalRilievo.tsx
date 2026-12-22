/**
 * Passo «Foto» del preventivo bagno collegato a un sopralluogo (18/12/2026): le foto dello
 * stato di fatto e i render fatti dal progetto si aggiungono con un tocco, senza scaricarli
 * e ricaricarli. Sono copie nel contenitore del preventivo: un link firmato scadrebbe.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Camera, Check, Loader2, Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { copiaInMediaProgetto, giaTraIMedia, percorsoRenderDalPreventivo, type ModuloConRilievo, type RilievoDelBagno } from "@/lib/bagni/collegamentoBagno";
import { useRenderDellaPianta } from "@/lib/planimetrie/render/renderDallaPianta";
import { esitoSessione } from "@/lib/planimetrie/render/esitoSessione";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { BgnProgettoMedia } from "@/types/bagni";

export default function MediaDalRilievo({ progettoId, companyId, media, rilievo, modulo = "bgn" }: {
  progettoId: string; companyId: string; media: ReadonlyArray<Pick<BgnProgettoMedia, "url">>;
  rilievo: Pick<RilievoDelBagno, "codice" | "foto" | "misure" | "collegamento">;
  /** Il preventivo in cui finiscono le foto: bagno o ristrutturazione. */
  modulo?: ModuloConRilievo;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [inCorso, setInCorso] = useState<string | null>(null);
  const planimetriaId = rilievo.collegamento.planimetria_id;
  const renderPianta = useRenderDellaPianta(planimetriaId);
  const render = (renderPianta.data ?? []).flatMap((r) => {
    const esito = esitoSessione(r);
    const dellaStanza = !rilievo.misure || !r.planimetria?.locale_id || r.planimetria.locale_id === rilievo.misure.localeId;
    return esito.stato === "pronto" && dellaStanza ? [{ id: r.id, url: esito.url }] : [];
  });
  const foto = rilievo.foto;
  const fotoDaAggiungere = foto.filter((m) => !giaTraIMedia(media, "sop", m.id));

  const aggiungi = async (voci: Array<{ id: string; url: string }>, origine: "sop" | "render") => {
    if (inCorso) return;
    setInCorso(voci.length === 1 ? `${origine}:${voci[0].id}` : `${origine}:tutte`);
    let fatte = 0;
    try {
      for (const v of voci) {
        const riga = await copiaInMediaProgetto({
          modulo, companyId, progettoId, url: v.url, origine, origineId: v.id, tipo: origine === "sop" ? "situazione" : "render",
          caption: origine === "sop" ? null : t("Render dal progetto"),
        });
        if (riga) fatte++;
      }
      if (fatte) toast.success(origine === "sop" ? t("{n} foto del sopralluogo aggiunte come stato attuale", { n: fatte }) : t("Render aggiunto al preventivo"));
    } catch (e) {
      toast.error(t("Immagine non aggiunta"), { description: messaggioErrore(e) });
    } finally {
      setInCorso(null);
      void qc.invalidateQueries({ queryKey: [`${modulo}-progetto`, progettoId] });
      void qc.invalidateQueries({ predicate: (q) => q.queryKey.includes(progettoId) });
    }
  };

  if (!foto.length && !planimetriaId) return null;
  return (
    <section aria-label={t("Dal sopralluogo")} className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 max-sm:rounded-none max-sm:border-x-0 max-sm:bg-transparent max-sm:px-0">
      {foto.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-800"><Camera className="h-3.5 w-3.5 text-emerald-700" />{t("Foto del sopralluogo")}{rilievo.codice ? ` ${rilievo.codice}` : ""} · {foto.length}</p>
            {fotoDaAggiungere.length > 0
              ? <Button type="button" size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" disabled={!!inCorso} onClick={() => void aggiungi(fotoDaAggiungere, "sop")}>
                  {inCorso === "sop:tutte" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}{t("Aggiungi tutte come stato attuale")}
                </Button>
              : <span className="flex items-center gap-1 text-[11px] text-emerald-700"><Check className="h-3 w-3" />{t("Tutte già nel preventivo")}</span>}
          </div>
          <ul className="flex gap-1.5 overflow-x-auto pb-1">
            {foto.map((m) => {
              const presente = giaTraIMedia(media, "sop", m.id);
              return (
                <li key={m.id} className="relative shrink-0">
                  <button type="button" disabled={presente || !!inCorso} onClick={() => void aggiungi([m], "sop")}
                    aria-label={presente ? t("Foto già nel preventivo") : t("Aggiungi questa foto come stato attuale")}
                    className="block overflow-hidden rounded-md border bg-white disabled:opacity-60">
                    <img src={m.thumbnail_url || m.url} alt={m.checklist_label || m.filename || t("Foto del sopralluogo")} loading="lazy" className="h-16 w-16 object-cover" />
                  </button>
                  {presente && <Check className="absolute right-0.5 top-0.5 h-3.5 w-3.5 rounded-full bg-emerald-600 p-0.5 text-white" />}
                  {inCorso === `sop:${m.id}` && <Loader2 className="absolute inset-0 m-auto h-4 w-4 animate-spin text-white drop-shadow" />}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {planimetriaId && rilievo.misure && (
        <div className="flex flex-wrap items-center gap-2 border-t border-emerald-100 pt-2 first:border-0 first:pt-0">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-800"><Sparkles className="h-3.5 w-3.5 text-violet-600" />{t("Render dal progetto")}</p>
          <Button asChild size="sm" className="h-7 gap-1 px-2 text-xs">
            <Link to={percorsoRenderDalPreventivo(planimetriaId, rilievo.misure.localeId, rilievo.misure.livelloId, progettoId)}>{t("Fai il render dalla pianta")}</Link>
          </Button>
          <span className="text-[11px] text-muted-foreground max-sm:hidden">{t("Rispetta misure, porta e finestra della pianta; i prodotti del computo passano come indicazioni.")}</span>
          {render.map((r) => {
            const presente = giaTraIMedia(media, "render", r.id);
            return (
              <button key={r.id} type="button" disabled={presente || !!inCorso} onClick={() => void aggiungi([r], "render")}
                aria-label={presente ? t("Render già nel preventivo") : t("Aggiungi questo render al preventivo")}
                className="relative overflow-hidden rounded-md border bg-white disabled:opacity-60">
                <img src={r.url} alt={t("Render dal progetto")} loading="lazy" className="h-16 w-24 object-cover" />
                {presente && <Check className="absolute right-0.5 top-0.5 h-3.5 w-3.5 rounded-full bg-emerald-600 p-0.5 text-white" />}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
