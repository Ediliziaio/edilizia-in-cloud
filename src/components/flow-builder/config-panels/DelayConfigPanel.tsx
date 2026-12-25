import { Clock, CalendarDays, CalendarClock } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const GIORNI = ["Dom", "Lun", "Mar", "Mer", "Gio", "Ven", "Sab"];

interface DelayConfigPanelProps {
  config: Record<string, any>;
  onChange: (field: string, value: any) => void;
  onPatch: (patch: Record<string, any>) => void;
}

export function DelayConfigPanel({ config, onChange, onPatch }: DelayConfigPanelProps) {
  const t = useT();
  const tipo = config.delay_tipo || "attendi";
  const giorniAttivi: number[] = config.delay_giorni_settimana?.length ? config.delay_giorni_settimana : [0, 1, 2, 3, 4, 5, 6];
  const legacyMinutes = (Number(config.giorni) || 0) * 1440 + (Number(config.ore) || 0) * 60 + (Number(config.minuti) || 0);
  const displayedDuration = config.delay_durata ?? config.delay_value ?? (legacyMinutes || 1);
  const displayedUnit = config.delay_unita ?? ({ days: "giorni", hours: "ore", minutes: "minuti" }[config.delay_unit as string]) ?? (legacyMinutes ? "minuti" : config.delay_durata != null ? "giorni" : "ore");
  // Attesa ancorata all'appuntamento: il motore la conosce da tempo
  // (delay_tipo "prima_appuntamento" + delay_ore), ma il pannello non la
  // mostrava — chi apriva un promemoria "24 ore prima" vedeva un riquadro
  // vuoto e, toccando un pulsante, perdeva l'ancoraggio senza accorgersene.
  const oreApp = Number(config.delay_ore ?? 24);
  const unitaApp = oreApp > 0 && oreApp < 1 ? "minuti" : "ore";
  const valoreApp = unitaApp === "minuti" ? Math.round(oreApp * 60) : oreApp;
  const scriviApp = (valore: number, unita: string) =>
    onChange("delay_ore", unita === "minuti" ? Math.max(1, valore) / 60 : Math.max(1, valore));

  return (
    <div className="space-y-4">
      {/* Tipo */}
      <div className="space-y-1.5">
        <Label className="text-xs">{t("Aspetta")}</Label>
        <div className="grid grid-cols-2 gap-2">
          {[
            { val: "attendi", label: t("Un certo tempo"), icon: Clock },
            { val: "fino_a", label: t("Fino a un orario"), icon: CalendarDays },
            { val: "prima_appuntamento", label: t("Prima dell'appuntamento"), icon: CalendarClock },
          ].map(opt => {
            const Icon = opt.icon;
            return (
              <button
                type="button"
                key={opt.val}
                aria-current={tipo === opt.val ? "true" : undefined}
                onClick={() => onPatch({ delay_tipo: opt.val,
                  ...(opt.val === "fino_a" && !config.delay_orario ? { delay_orario: "09:00" } : {}),
                  ...(opt.val === "prima_appuntamento" && config.delay_ore == null ? { delay_ore: 24 } : {}),
                })}
                className={cn(
                  "flex items-center justify-center gap-1.5 p-2 rounded-lg border text-center text-xs font-medium transition-all",
                  opt.val === "prima_appuntamento" && "col-span-2",
                  tipo === opt.val
                    ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300"
                    : "border-border text-muted-foreground hover:bg-accent/50"
                )}
              >
                <Icon className="h-3.5 w-3.5" /> {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Duration */}
      {tipo === "attendi" && (
        <div className="space-y-1.5">
          <Label className="text-xs">{t("Durata")}</Label>
          <div className="flex gap-2">
            <Input
              type="number"
              aria-label={t("Quanto")}
              min={1}
              value={displayedDuration}
              onChange={e => onPatch({ delay_durata: e.target.value === "" ? "" : Number(e.target.value), delay_unita: displayedUnit })}
              className="h-9 w-24 text-sm"
            />
            <Select value={displayedUnit} onValueChange={v => onPatch({ delay_unita: v, delay_durata: displayedDuration })}>
              <SelectTrigger aria-label={t("Unità di tempo")} className="h-9 flex-1 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {/* Secondi: nelle conversazioni (WhatsApp, bot) la pausa
                    giusta è di trenta secondi, non di un minuto. */}
                <SelectItem value="secondi">{t("Secondi")}</SelectItem>
                <SelectItem value="minuti">{t("Minuti")}</SelectItem>
                <SelectItem value="ore">{t("Ore")}</SelectItem>
                <SelectItem value="giorni">{t("Giorni")}</SelectItem>
                <SelectItem value="settimane">{t("Settimane")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      )}

      {/* Until time */}
      {tipo === "fino_a" && (
        <div className="space-y-1.5">
          <Label className="text-xs">{t("Orario specifico")}</Label>
          <Input
            type="time"
            aria-label={t("Orario specifico")}
            value={config.delay_orario || "09:00"}
            onChange={e => onChange("delay_orario", e.target.value)}
            className="h-9 text-sm"
          />
        </div>
      )}

      {/* Ancorata all'appuntamento */}
      {tipo === "prima_appuntamento" && (
        <div className="space-y-1.5">
          <Label className="text-xs">{t("Quanto prima")}</Label>
          <div className="flex gap-2">
            <Input
              type="number"
              aria-label={t("Quanto")}
              min={1}
              value={valoreApp}
              onChange={e => scriviApp(parseInt(e.target.value) || 1, unitaApp)}
              className="h-9 w-24 text-sm"
            />
            <Select value={unitaApp} onValueChange={u => scriviApp(valoreApp, u)}>
              <SelectTrigger aria-label={t("Unità di tempo")} className="h-9 flex-1 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="minuti">{t("Minuti prima")}</SelectItem>
                <SelectItem value="ore">{t("Ore prima")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <p className="text-xs text-muted-foreground">
            {t("Si conta dal primo appuntamento futuro del contatto. Se l'appuntamento non c'è, o è già passato, il flusso prosegue subito.")}
          </p>
        </div>
      )}

      {/* Day picker */}
      {tipo !== "prima_appuntamento" && (
      <div className="space-y-1.5">
        <Label className="text-xs">{t("Solo in questi giorni")}</Label>
        <div className="flex gap-1 flex-wrap">
          {GIORNI.map((g, i) => {
            const attivo = giorniAttivi.includes(i);
            return (
              <button
                type="button"
                key={i}
                aria-pressed={attivo}
                disabled={attivo && giorniAttivi.length === 1}
                onClick={() => {
                  if (attivo && giorniAttivi.length === 1) return;
                  const next = attivo
                    ? giorniAttivi.filter(d => d !== i)
                    : [...giorniAttivi, i];
                  onChange("delay_giorni_settimana", next);
                }}
                className={cn(
                  "h-9 w-10 rounded-lg text-xs font-medium transition-colors",
                  attivo
                    ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300"
                    : "bg-muted text-muted-foreground hover:bg-accent"
                )}
              >
                {t(g)}
              </button>
            );
          })}
        </div>
      </div>
      )}
    </div>
  );
}
