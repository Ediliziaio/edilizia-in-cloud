import { useState, type ReactNode } from "react";
import { useQueries } from "@tanstack/react-query";
import {
  Calendar,
  Search,
  SlidersHorizontal,
  UserRound,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { BOTTONE_SECONDARIO, RICERCA_BARRA } from "@/components/orders/TestataScheda";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  caricaContestoCollegamenti,
  DEFINIZIONI_COLLEGAMENTI,
  TIPI_COLLEGAMENTO,
  type MappaCollegamenti,
  type TipoCollegamento,
} from "@/lib/planimetrie/collegamenti";
import type { RigaPlanimetria } from "@/lib/planimetrie/archivio";
import {
  FILTRI_PIANTE_INIZIALI,
  filtraElencoPiante,
  giornoLocalePianta,
  scegliFiltroPianta,
  valoreFiltroPianta,
  type FiltriArchivioPiante,
} from "@/lib/planimetrie/elenco";
import { RicercaSchedaFiltro } from "./RicercaSchedaFiltro";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
interface Props {
  value: FiltriArchivioPiante;
  onChange: (patch: Partial<FiltriArchivioPiante>) => void;
  piante: RigaPlanimetria[];
  mappa?: MappaCollegamenti;
  userId?: string;
  companyId?: string;
  accessi?: Record<TipoCollegamento, boolean>;
  risultati: number;
  /** Comandi in fondo alla barra (griglia o elenco). */
  fine?: ReactNode;
}
const stati = [
  ["attive", "Tutte le attive"],
  ["bozza", "Bozze"],
  ["in_uso", "In uso"],
  ["archiviata", "Archiviate"],
  ["tutte", "Tutte, incluse archiviate"],
] as const;
const scelteStato = [
  ["attive", "Tutte"],
  ["bozza", "Bozze"],
  ["in_uso", "In uso"],
  ["archiviata", "Archiviate"],
] as const;
const displayDate = (iso: string) => iso.split("-").reverse().join("/");
export function FiltriArchivioPiante({
  value: v,
  onChange,
  piante,
  mappa,
  userId,
  companyId,
  accessi,
  risultati,
  fine,
}: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const mobile = useIsMobile();
  const quante = (stato: FiltriArchivioPiante["stato"]) =>
    filtraElencoPiante(piante, { ...v, stato }, mappa, userId).length;
  const picker = (tipo: TipoCollegamento, toolbar = false) =>
    accessi?.[tipo] ? (
      <RicercaSchedaFiltro
        tipo={tipo}
        value={valoreFiltroPianta(v, tipo)}
        onChange={(value) => onChange(scegliFiltroPianta(v, tipo, value))}
        companyId={companyId}
        scelta={mappa?.[tipo][valoreFiltroPianta(v, tipo)]}
        className={toolbar ? "w-[170px]" : "w-full"}
      />
    ) : null;
  const selectedNames = useQueries({
    queries: TIPI_COLLEGAMENTO.map((tipo) => {
      const value = valoreFiltroPianta(v, tipo);
      return {
        queryKey: ["planimetrie-filtro-scheda", companyId, tipo, value],
        queryFn: async () => {
          const data = await caricaContestoCollegamenti(
            companyId!,
            { [tipo]: { id: value, nome: "" } },
            {
              cliente: false,
              contatto: false,
              preventivo: false,
              commessa: false,
              computo: false,
              [tipo]: true,
            },
          );
          return data[tipo][value] || null;
        },
        enabled:
          !!companyId &&
          !!accessi?.[tipo] &&
          !!value &&
          !["presenti", "nessuno"].includes(value) &&
          !mappa?.[tipo][value],
        staleTime: 60_000,
        retry: 1,
      };
    }),
  });
  const pills: Array<{ label: string; reset: Partial<FiltriArchivioPiante> }> =
    [];
  if (v.ricerca)
    pills.push({ label: t("Ricerca: {testo}", { testo: v.ricerca }), reset: { ricerca: "" } });
  if (v.stato === "tutte")
    pills.push({
      label: t("Stato: {stato}", { stato: t(stati.find(([key]) => key === v.stato)?.[1] ?? "") }),
      reset: { stato: "attive" },
    });
  for (const tipo of TIPI_COLLEGAMENTO) {
    const value = valoreFiltroPianta(v, tipo);
    if (!value) continue;
    const label = t(DEFINIZIONI_COLLEGAMENTI[tipo].titolo);
    pills.push({
      label: `${label}: ${value === "presenti" ? t("associato") : value === "nessuno" ? t("nessuno") : mappa?.[tipo][value]?.nome || selectedNames[TIPI_COLLEGAMENTO.indexOf(tipo)].data?.nome || t("selezionato")}`,
      reset: scegliFiltroPianta(v, tipo, ""),
    });
  }
  if (v.collegamento === "collegate" || v.collegamento === "libere")
    pills.push({
      label:
        v.collegamento === "collegate"
          ? t("Con schede associate")
          : t("Senza schede associate"),
      reset: { collegamento: "tutti", riferimento: "" },
    });
  if (v.soloMie)
    pills.push({ label: t("Solo i miei progetti"), reset: { soloMie: false } });
  if (v.dal || v.al)
    pills.push({
      label:
        v.dal && v.al
          ? t("Periodo: {dal} – {al}", { dal: displayDate(v.dal), al: displayDate(v.al) })
          : v.dal
            ? t("Dal {data}", { data: displayDate(v.dal) })
            : t("Al {data}", { data: displayDate(v.al) }),
      reset: { dal: "", al: "" },
    });
  const activeCount = pills.length - (v.ricerca ? 1 : 0);
  const period = (days: number) => {
    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - days + 1);
    onChange({ dal: giornoLocalePianta(start), al: giornoLocalePianta(end) });
  };
  return (
    <section aria-label={t("Filtri delle planimetrie")} className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className={cn(RICERCA_BARRA, "max-sm:w-full sm:w-80 sm:max-w-none")}>
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            aria-label={t("Cerca una pianta")}
            placeholder={t("Cerca nome, cliente o commessa…")}
            value={v.ricerca}
            onChange={(e) => onChange({ ricerca: e.target.value })}
            className="h-9 bg-background pl-8 pr-8 text-sm"
          />
          {v.ricerca && (
            <Button
              variant="ghost"
              size="icon"
              className="absolute right-1 top-1 h-7 w-7"
              aria-label={t("Svuota la ricerca")}
              onClick={() => onChange({ ricerca: "" })}
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
        {/* Lo stato a vista, col numero: prima stava solo dentro il pannello dei filtri. */}
        <div role="group" aria-label={t("Stato delle planimetrie")} className="flex max-w-full gap-0.5 overflow-x-auto rounded-lg border bg-background p-0.5 max-sm:order-last max-sm:w-full">
          {scelteStato.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={v.stato === key}
              onClick={() => onChange({ stato: key })}
              className={cn(
                "flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-xs font-medium transition-colors max-sm:flex-1 max-sm:justify-center max-sm:px-1.5",
                v.stato === key ? "bg-orange-50 text-orange-800 dark:bg-orange-950/40 dark:text-orange-200" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t(label)}
              <span className="tabular-nums opacity-70">{quante(key)}</span>
            </button>
          ))}
        </div>
        <div className="hidden lg:block">{picker("cliente", true)}</div>
        <Button
          variant="outline"
          size="sm"
          className={cn(BOTTONE_SECONDARIO, "h-9")}
          onClick={() => setOpen(true)}
          aria-label={t("Filtri")}
        >
          <SlidersHorizontal />
          <span className="hidden sm:inline">{t("Filtri")}</span>
          {activeCount > 0 && (
            <Badge className="ml-1 h-5 segno-marchio bg-orange-500 px-1.5 text-[10px] hover:bg-orange-500">
              {activeCount}
            </Badge>
          )}
        </Button>
        {fine && <div className="ml-auto">{fine}</div>}
      </div>
      {(pills.length > 0 || v.ordine !== "recenti") && (
        <div
          className="flex flex-wrap items-center gap-1.5"
          aria-label={t("Filtri applicati")}
        >
          {pills.map((pill) => (
            <Badge
              key={pill.label}
              variant="secondary"
              className="max-w-full gap-1 font-normal"
            >
              <span className="max-w-[250px] truncate" title={pill.label}>
                {pill.label}
              </span>
              <button
                type="button"
                aria-label={t("Rimuovi filtro {filtro}", { filtro: pill.label })}
                onClick={() => onChange(pill.reset)}
                className="rounded-sm p-0.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-muted-foreground"
            onClick={() => onChange(FILTRI_PIANTE_INIZIALI)}
          >
            <X className="mr-1 h-3 w-3" />
            {t("Azzera filtri")}
          </Button>
        </div>
      )}
      {/* I numeri si leggono già sui pulsanti di stato: qui restano per chi usa la lettura vocale e quando si filtra. */}
      <p
        role="status"
        aria-live="polite"
        className={activeCount > 0 || v.ricerca ? "text-xs text-muted-foreground" : "sr-only"}
      >
        {t("{n} di {totale} planimetrie", { n: risultati, totale: piante.length })}
        {v.stato === "attive" ? ` · ${t("escluse le archiviate")}` : ""}
      </p>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side={mobile ? "bottom" : "right"}
          className={
            mobile
              ? "flex max-h-[90dvh] flex-col rounded-t-2xl p-0"
              : "flex w-full flex-col overflow-hidden p-0 sm:max-w-md"
          }
        >
          <SheetHeader className="shrink-0 border-b px-5 py-5 text-left">
            <SheetTitle className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-orange-600" />
              {t("Filtri planimetrie")}
              {activeCount > 0 && (
                <Badge className="segno-marchio bg-orange-500 text-[10px] hover:bg-orange-500">{t("{n} attivi", { n: activeCount })}</Badge>
              )}
            </SheetTitle>
            <SheetDescription>
              {t("Seleziona cliente, contatto, stato e periodo.")}
            </SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5">
            <section className="space-y-3">
              <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <UserRound className="h-3.5 w-3.5" />
                {t("Cliente e contatto")}
              </h3>
              {(["cliente", "contatto"] as const).map(
                (tipo) =>
                  accessi?.[tipo] && (
                    <div key={tipo} className="space-y-1.5">
                      <Label className="text-xs">
                        {t(DEFINIZIONI_COLLEGAMENTI[tipo].titolo)}
                      </Label>
                      {picker(tipo)}
                    </div>
                  ),
              )}
            </section>
            <section className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("Stato e autore")}
              </h3>
              <Select
                value={v.stato}
                onValueChange={(value) =>
                  onChange({ stato: value as FiltriArchivioPiante["stato"] })
                }
              >
                <SelectTrigger aria-label={t("Stato planimetria")} className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {stati.map(([key, label]) => (
                    <SelectItem key={key} value={key}>
                      {t(label)} ({quante(key)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <label className="flex w-fit items-center gap-2 text-sm">
                <Checkbox
                  checked={v.soloMie}
                  disabled={!userId}
                  onCheckedChange={(value) =>
                    onChange({ soloMie: value === true })
                  }
                />
                {t("Solo i miei progetti")}
              </label>
            </section>
            <section className="space-y-3">
              <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <Calendar className="h-3.5 w-3.5" />
                {t("Ultimo aggiornamento")}
              </h3>
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1.5 text-xs">
                  {t("Dal")}
                  <Input
                    aria-label={t("Aggiornata dal")}
                    type="date"
                    value={v.dal}
                    onChange={(e) => onChange({ dal: e.target.value })}
                    className="h-9"
                  />
                </label>
                <label className="space-y-1.5 text-xs">
                  {t("Al")}
                  <Input
                    aria-label={t("Aggiornata al")}
                    type="date"
                    value={v.al}
                    onChange={(e) => onChange({ al: e.target.value })}
                    className="h-9"
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[7, 30, 90].map((days) => (
                  <Button
                    key={days}
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => period(days)}
                  >{t("Ultimi {n} giorni", { n: days })}</Button>
                ))}
                {(v.dal || v.al) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => onChange({ dal: "", al: "" })}
                  >
                    {t("Qualsiasi data")}
                  </Button>
                )}
              </div>
              {v.dal && v.al && v.dal > v.al && (
                <p role="alert" className="text-xs text-destructive">
                  {t("La data iniziale deve precedere o coincidere con quella finale.")}
                </p>
              )}
            </section>
            <section className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("Preventivo e lavoro")}
              </h3>
              {(["preventivo", "commessa", "computo"] as const).map(
                (tipo) =>
                  accessi?.[tipo] && (
                    <div key={tipo} className="space-y-1.5">
                      <Label className="text-xs">
                        {t(DEFINIZIONI_COLLEGAMENTI[tipo].titolo)}
                      </Label>
                      {picker(tipo)}
                    </div>
                  ),
              )}
            </section>
            <section className="space-y-2">
              <Label className="text-xs">{t("Ordinamento")}</Label>
              <Select
                value={v.ordine}
                onValueChange={(value) =>
                  onChange({ ordine: value as FiltriArchivioPiante["ordine"] })
                }
              >
                <SelectTrigger aria-label={t("Ordina planimetrie")} className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="recenti">{t("Ultime modificate")}</SelectItem>
                  <SelectItem value="nome">{t("Nome A–Z")}</SelectItem>
                  <SelectItem value="meno_recenti">{t("Meno recenti")}</SelectItem>
                </SelectContent>
              </Select>
            </section>
          </div>
          <div className="flex shrink-0 gap-2 border-t bg-background p-4">
            <Button
              variant="outline"
              onClick={() => onChange(FILTRI_PIANTE_INIZIALI)}
            >
              {t("Azzera")}
            </Button>
            <Button
              className="flex-1"
              disabled={!!(v.dal && v.al && v.dal > v.al)}
              onClick={() => setOpen(false)}
            >
              {t(risultati === 1 ? "Mostra {n} planimetria" : "Mostra {n} planimetrie", { n: risultati })}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </section>
  );
}
