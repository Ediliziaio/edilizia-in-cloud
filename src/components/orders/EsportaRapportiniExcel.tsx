/**
 * «Esporta Excel» dei rapportini con la scelta delle colonne (08/12/2026, Lotto 6).
 *
 * Prima il foglio era cinque colonne fisse più una per ogni campo proprio, senza che si
 * potesse togliere o aggiungere niente. Adesso il pulsante apre un pannellino con le spunte.
 * Due cose scelte con un motivo:
 *
 * · **Si parte dal foglio di oggi**, non dalle colonne dell'elenco: è la terza invariante del
 *   piano (chi non decide niente lavora come prima), e chi esporta non si aspetta un foglio
 *   diverso solo perché ha spento una colonna sullo schermo. «Come l'elenco» copia in un clic
 *   le colonne visibili, nel loro ordine, per chi invece vuole proprio quello.
 * · **«Per il committente» tiene solo i campi con `stampa = "cliente"`.** Un campo segnato
 *   «mai» resta dentro il gestionale; un foglio di calcolo è il modo più facile di farlo
 *   uscire per sbaglio, quindi il foglio per fuori lo lascia a casa. La scelta non si ricorda:
 *   è la stessa ragione per cui non si ricorda il destinatario di una mail.
 */
import { useMemo, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  colonneEsportabili,
  esportaRapportini,
  sceltaDiSerie,
  type RigaRapportino,
} from "@/lib/campo/esportaRapportini";

interface Props {
  orderId: string;
  rapportini: RigaRapportino[];
  /**
   * Le colonne visibili nell'elenco, nel loro ordine, con la chiave che usa l'export
   * (`data`, `ore`, `campo:<chiave>`…): abilita «Come l'elenco».
   */
  comeElenco?: readonly string[];
}

export function EsportaRapportiniExcel({ orderId, rapportini, comeElenco }: Props) {
  const t = useT();
  const mobile = useIsMobile();
  const [esporto, setEsporto] = useState(false);
  const [perCommittente, setPerCommittente] = useState(false);
  const [scelte, setScelte] = useState<string[] | null>(null);

  const disponibili = useMemo(() => colonneEsportabili(rapportini), [rapportini]);
  const diSerie = useMemo(() => sceltaDiSerie(rapportini), [rapportini]);
  const colonne = scelte ?? diSerie;
  const quante = colonne.filter((k) => {
    const c = disponibili.find((d) => d.chiave === k);
    return !!c && (!perCommittente || !c.campo || c.stampa === "cliente");
  }).length;

  if (mobile || rapportini.length === 0) return null;

  const accendi = (chiave: string, accesa: boolean) =>
    setScelte(accesa
      // Riaccesa al suo posto, come fa il pannellino delle colonne dell'elenco.
      ? disponibili.map((d) => d.chiave).filter((k) => k === chiave || colonne.includes(k))
      : colonne.filter((k) => k !== chiave));

  const esporta = () => {
    setEsporto(true);
    esportaRapportini(rapportini, `rapportini_${orderId.slice(0, 8)}.xlsx`, {
      colonne,
      destinatario: perCommittente ? "committente" : "noi",
    })
      .catch(() => toast.error(t("Esportazione non riuscita. Riprova.")))
      .finally(() => setEsporto(false));
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="h-9 sm:max-lg:w-9 sm:max-lg:px-0" title={t("Esporta Excel")}>
          <Download className="mr-1.5 h-4 w-4 shrink-0 sm:max-lg:mr-0" /><span className="sm:max-lg:sr-only">{t("Esporta Excel")}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(24rem,calc(100vw-2rem))] space-y-2">
        <p className="text-xs text-muted-foreground">{t("Cosa mettere nel foglio ({n} colonne)", { n: quante })}</p>
        <div className="max-h-64 space-y-0.5 overflow-y-auto pr-1">
          {disponibili.map((c) => {
            const accesa = colonne.includes(c.chiave);
            const esclusa = perCommittente && !!c.campo && c.stampa !== "cliente";
            return (
              <div key={c.chiave} className="flex items-center gap-2 text-sm">
                <Checkbox
                  id={`export-${c.chiave}`}
                  checked={accesa && !esclusa}
                  disabled={esclusa}
                  onCheckedChange={(v) => accendi(c.chiave, v === true)}
                />
                <label htmlFor={`export-${c.chiave}`} className="min-w-0 flex-1 truncate cursor-pointer">
                  {c.etichetta}
                </label>
                {esclusa && <span className="shrink-0 text-[10px] uppercase text-amber-700">{t("solo interno")}</span>}
              </div>
            );
          })}
        </div>
        <label className="flex items-start gap-2 rounded-md border bg-slate-50 p-2 text-xs">
          <Checkbox className="mt-0.5" checked={perCommittente} onCheckedChange={(v) => setPerCommittente(v === true)} />
          <span>
            <span className="font-medium">{t("Foglio per il committente")}</span>
            <span className="block text-muted-foreground">{t("Esclude i campi che il modulo non manda al cliente.")}</span>
          </span>
        </label>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button size="sm" className="h-8 text-xs" disabled={esporto || quante === 0} onClick={esporta}>
            {esporto ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Download className="mr-1.5 h-3.5 w-3.5" />}
            {t("Scarica")}
          </Button>
          {comeElenco && comeElenco.length > 0 && (
            <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => setScelte(disponibili
              // Un campo di fase è una colonna sola nell'elenco e una per fase nel foglio:
              // la colonna dell'elenco accende tutte le sue.
              .filter((d) => comeElenco.some((k) => d.chiave === k || (d.campo && d.chiave.startsWith(`${k}@`))))
              .map((d) => d.chiave))}>
              {t("Come l'elenco")}
            </Button>
          )}
          {scelte && (
            <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => setScelte(null)}>{t("Come sempre")}</Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
