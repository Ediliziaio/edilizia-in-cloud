/**
 * Checklist Sicurezza giornaliera — obbligo normativo prima di iniziare i lavori.
 * Verifica DPI, condizioni cantiere, segnaletica, presidi antincendio.
 */
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { format } from "date-fns";
import { ShieldCheck, ChevronLeft, Loader2, CheckCircle2 } from "lucide-react";
import {
  useChecklistSicurezza,
  CHECKLIST_ITEMS,
} from "@/hooks/campo/useChecklistSicurezza";
import CampoChecklistItem from "@/components/campo/CampoChecklistItem";
import { isChecklistCompleta } from "@/lib/campo/checklist-items";
import type { JSX } from "react";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const GRUPPI = [
  { categoria: "dpi", nome: "Addosso a te" },
  { categoria: "cantiere", nome: "In cantiere" },
  { categoria: "emergenza", nome: "Per le emergenze" },
  { categoria: "ambiente", nome: "Il tempo" },
] as const;

export default function CampoChecklistSicurezza(): JSX.Element {
  const navigate = useNavigate();
  const tr = useT();
  // Turno di default dall'orologio: chi attacca il pomeriggio firmava per
  // forza la checklist "mattina" (la chiave DB è per turno).
  const [turno, setTurno] = useState<"mattina" | "pomeriggio">(
    new Date().getHours() < 13 ? "mattina" : "pomeriggio",
  );
  // Copre anche l'attesa GPS (fino a 5s) PRIMA che il salvataggio parta:
  // `saving` del hook si accende solo all'upsert, e in quei secondi il
  // bottone restava attivo e muto — tap ripetuti garantiti in cantiere.
  const [confermando, setConfermando] = useState(false);
  const {
    loading,
    record,
    risposte,
    note,
    saving,
    error,
    toggleItem,
    setNote,
    conferma,
  } = useChecklistSicurezza(turno);

  const obbligatorie = CHECKLIST_ITEMS.filter((i) => i.critico);
  const mancanti = obbligatorie.filter((i) => !risposte.find((r) => r.itemId === i.id)?.checked).length;
  const completaLocale = useMemo(() => isChecklistCompleta(risposte), [risposte]);

  const today = format(new Date(), "EEEE d MMMM yyyy", { locale: dateFnsCampo() });
  const capitalizedDate = today.charAt(0).toUpperCase() + today.slice(1);

  const handleConferma = async (): Promise<void> => {
    if (confermando) return;
    setConfermando(true);
    // Prova a ottenere GPS (non bloccante)
    let gps: { lat: number; lng: number; accuracy: number } | null = null;
    if (navigator.geolocation) {
      try {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            timeout: 5000,
            enableHighAccuracy: true,
          });
        });
        gps = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        };
      } catch {
        // GPS non disponibile: salva senza coordinate
      }
    }

    const esito = await conferma(null, gps);
    setConfermando(false);
    if (esito) {
      if (esito === "accodata") toast.info(tr("Checklist salvata sul dispositivo. Invio in attesa di connessione."));
      else toast.success(tr("Checklist confermata — buon lavoro!"), { duration: 3000 });
      setTimeout(() => navigate("/campo"), 800);
    } else {
      toast.error(error ?? tr("Impossibile confermare la checklist"));
    }
  };

  // ─── Skeleton loader ──
  if (loading) {
    return (
      <div className="space-y-4 pb-28">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate("/campo")}
            aria-label={tr("Torna alla home")}
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-muted transition-transform active:scale-95"
          >
            <ChevronLeft className="h-5 w-5 text-foreground" />
          </button>
          <div>
            <h1 className="text-lg font-bold leading-tight text-foreground">
              {tr("Checklist Sicurezza")}
            </h1>
            <p className="text-xs text-muted-foreground">{tr("Caricamento controllo giornaliero...")}</p>
          </div>
        </div>
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-16 bg-muted rounded-xl animate-pulse" />
        ))}
      </div>
    );
  }

  // ─── Già compilata oggi ──
  if (record?.completata) {
    return (
      <div className="space-y-3 md:space-y-4 md:p-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate("/campo")}
            aria-label={tr("Torna alla home")}
            className="w-10 h-10 rounded-xl bg-muted flex items-center justify-center active:scale-95 transition-transform"
          >
            <ChevronLeft className="w-5 h-5 text-foreground" />
          </button>
          <div>
            <h1 className="text-lg font-bold text-foreground leading-tight">
              {tr("Checklist Sicurezza")}
            </h1>
            <p className="text-xs text-muted-foreground">{capitalizedDate}</p>
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-center dark:border-emerald-500/30 dark:bg-emerald-500/10">
          <CheckCircle2 className="mx-auto mb-2 size-10 text-emerald-600 dark:text-emerald-400" />
          <h2 className="mb-1 text-lg font-bold text-foreground">{tr("Già completata")}</h2>
          <p className="text-sm text-foreground">
            {tr("Hai già compilato la checklist di oggi. Buon lavoro!")}
          </p>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-semibold text-muted-foreground">
            {tr("Riepilogo")}
          </p>
          <ul className="divide-y overflow-hidden rounded-2xl border bg-background">
            {CHECKLIST_ITEMS.map((item) => {
              const fatta = risposte.find((x) => x.itemId === item.id)?.checked ?? false;
              return (
                <li key={item.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <CheckCircle2 aria-hidden="true" className={fatta ? "size-5 flex-none text-emerald-600 dark:text-emerald-400" : "size-5 flex-none text-muted-foreground/40"} />
                  <span className={fatta ? "min-w-0 flex-1" : "min-w-0 flex-1 text-muted-foreground"}>{tr(item.label)}</span>
                  {!fatta && <span className="text-xs text-muted-foreground">{tr("Non spuntata")}</span>}
                </li>
              );
            })}
          </ul>
        </div>

        {note && (
          <div className="rounded-xl bg-muted border border-border p-3">
            <p className="text-xs mb-1 font-semibold text-muted-foreground">
              {tr("Note")}
            </p>
            <p className="text-sm text-foreground">{note}</p>
          </div>
        )}
      </div>
    );
  }

  // ─── Form compilazione ──
  return (
    <div className="space-y-3 pb-32 md:space-y-4 md:p-4 md:pb-32">
      {/* Header */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate("/campo")}
          aria-label={tr("Torna alla home")}
          className="w-10 h-10 rounded-xl bg-muted flex items-center justify-center active:scale-95 transition-transform"
        >
          <ChevronLeft className="w-5 h-5 text-foreground" />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-lg font-bold text-foreground leading-tight flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-primary" />
            {tr("Checklist Sicurezza")}
          </h1>
          <p className="text-xs text-muted-foreground">{capitalizedDate}</p>
        </div>
      </div>

      {/* Selettore turno: la checklist è una per turno */}
      <div className="grid grid-cols-2 rounded-xl bg-muted p-1">
        {(["mattina", "pomeriggio"] as const).map(t => (
          <button
            key={t}
            type="button"
            onClick={() => setTurno(t)}
            className={
              turno === t
                ? "rounded-lg bg-background min-h-11 px-3 text-sm font-semibold text-foreground shadow-sm"
                : "rounded-lg min-h-11 px-3 text-sm font-medium text-muted-foreground"
            }
          >
            {t === "mattina" ? tr("Mattina") : tr("Pomeriggio")}
          </button>
        ))}
      </div>

      <p className="text-sm text-muted-foreground">
        {tr("Tocca ogni voce dopo averla controllata.")} {tr("Le voci senza «Facoltativo» servono tutte per confermare.")}
      </p>

      {/* Error banner */}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
        >
          {error}
        </div>
      )}

      {/* Le voci, divise per dove si guarda: prima quello che hai addosso, poi il cantiere. */}
      {GRUPPI.map((g) => (
        <section key={g.categoria} aria-label={tr(g.nome)}>
          <h2 className="mb-1 px-1 text-xs font-semibold text-muted-foreground">{tr(g.nome)}</h2>
          <div className="divide-y overflow-hidden rounded-2xl border bg-background">
            {CHECKLIST_ITEMS.filter((item) => item.categoria === g.categoria).map((item) => {
              const r = risposte.find((x) => x.itemId === item.id);
              return <CampoChecklistItem key={item.id} item={item} checked={r?.checked ?? false} fotoUrl={r?.fotoUrl} onToggle={() => toggleItem(item.id)} />;
            })}
          </div>
        </section>
      ))}

      {/* Note */}
      <div className="space-y-2">
        <label
          htmlFor="checklist-note"
          className="text-xs font-semibold text-muted-foreground block"
        >
          {tr("Note aggiuntive (opzionale)")}
        </label>
        <textarea
          id="checklist-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={tr("Anomalie o osservazioni…")}
          rows={3}
          className="w-full rounded-xl bg-muted border border-border p-3 text-sm text-foreground placeholder-muted-foreground focus:border-primary focus:outline-none resize-none"
        />
      </div>

      {/* CTA fissa in fondo — la bottom-nav qui è nascosta (CampoLayout),
          la barra sta a filo schermo con il solo margine della safe-area. */}
      <div
        className="fixed left-0 right-0 bottom-0 border-t border-border bg-background/95 p-4 backdrop-blur"
        style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
      >
        <button
          type="button"
          onClick={handleConferma}
          disabled={confermando || saving || !completaLocale}
          className={`
            w-full h-14 rounded-xl font-bold text-base flex items-center justify-center gap-2
            transition-all active:scale-[0.98]
            ${completaLocale && !saving && !confermando
              ? "bg-primary text-primary-foreground shadow-lg shadow-primary/30"
              : "bg-muted text-muted-foreground cursor-not-allowed"
            }
          `}
        >
          {confermando || saving ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" />
              {tr("Salvataggio…")}
            </>
          ) : (
            <>
              <ShieldCheck className="w-5 h-5" />
              {mancanti === 0 ? tr("Conferma la checklist") : mancanti === 1 ? tr("Manca 1 voce") : tr("Mancano {n} voci", { n: mancanti })}
            </>
          )}
        </button>

      </div>
    </div>
  );
}
