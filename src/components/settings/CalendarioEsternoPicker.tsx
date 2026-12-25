import { CalendarBrand } from "@/components/integrations/CalendarBrand";
/**
 * «Dove finiscono gli appuntamenti di questo calendario»: prima l'account, poi
 * il calendario dentro quell'account.
 *
 * Vive dentro il calendario che stai configurando — non in un'altra pagina —
 * perché è lì che uno sa cosa sta collegando. Le due tendine sono in fila e
 * dicono nomi, non identificativi.
 */
import { useMemo, useState } from "react";
import { Loader2, Link2Off, CalendarDays, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  PROVIDER_LABEL,
  PROVIDER_SCRIVE_APPUNTAMENTI,
  useCalendariDiCasella,
  useCaselleCalendario,
  type ProviderCalendario,
} from "@/hooks/useCalendariEsterni";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface SceltaCalendarioEsterno {
  external_provider: ProviderCalendario | null;
  external_connection_id: string | null;
  external_calendar_id: string | null;
  external_calendar_name: string | null;
}

export const NESSUN_CALENDARIO_ESTERNO: SceltaCalendarioEsterno = {
  external_provider: null,
  external_connection_id: null,
  external_calendar_id: null,
  external_calendar_name: null,
};

export function CalendarioEsternoPicker({
  value,
  onChange,
  disabled,
}: {
  value: SceltaCalendarioEsterno;
  onChange: (next: SceltaCalendarioEsterno) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const { data: caselle = [], isLoading: caricoCaselle, isError: erroreCaselle } = useCaselleCalendario();
  // Nessun effect: finché l'utente non tocca la tendina vale la casella salvata
  // sul calendario, così aprendo un calendario già collegato si vede subito.
  const [sceltaUtente, setSceltaUtente] = useState<string | null>(null);
  // `||` e non `??`: la tendina puo' restituire la stringa vuota (accade quando
  // Radix la monta prima che gli account siano arrivati), e con `??` quella
  // stringa vuota vinceva sul valore salvato — il calendario risultava "da
  // collegare" anche quando era collegato da mesi.
  const connectionId = sceltaUtente || value.external_connection_id || null;
  const setConnectionId = setSceltaUtente;

  const casella = useMemo(
    () => caselle.find((c) => c.connectionId === connectionId) ?? null,
    [caselle, connectionId],
  );
  const { data: calendari = [], isLoading: caricoCalendari, error } = useCalendariDiCasella(casella);

  // Radix Select decide cosa scrivere sul pulsante quando lo monta: se le
  // opzioni arrivano DOPO (qui sono due query), resta scritto "Scegli
  // l'account" anche su un calendario gia' collegato — e sembra che
  // l'associazione non si possa fare. Rimontando le tendine quando le opzioni
  // cambiano, il valore salvato si vede.
  const chiaveCaselle = `caselle-${caselle.length}-${connectionId ?? ""}`;
  const chiaveCalendari = `calendari-${calendari.length}-${value.external_calendar_id ?? ""}`;

  // Il calendario salvato puo' non essere nell'elenco (account scollegato o
  // permessi cambiati): resta comunque selezionabile, altrimenti la tendina
  // sembrerebbe vuota e si perderebbe il collegamento salvando.
  const calendariVisibili = value.external_calendar_id && !calendari.some((c) => c.id === value.external_calendar_id)
    ? [...calendari, { id: value.external_calendar_id, nome: value.external_calendar_name || t("Calendario collegato"), colore: null }]
    : calendari;

  if (erroreCaselle) return <p role="alert">Account non verificabili. Riprova.</p>;
  if (!caricoCaselle && caselle.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        {value.external_connection_id && value.external_calendar_id ? (
          <>{t("Gli appuntamenti finiscono in")} <strong>{value.external_calendar_name || t("questo calendario")}</strong>. {t("L'account collegato non è disponibile nel tuo profilo; il collegamento resta attivo e può essere gestito dal profilo di chi l'ha configurato.")}</>
        ) : (
          <>{t("Nessun account calendario collegato. Collegane uno da")} <strong>{t("Il mio profilo → Calendari")}</strong> {t("(Google, Outlook o Apple), poi torna qui a scegliere in quale calendario finiscono gli appuntamenti.")}</>
        )}
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">{t("Account")}</Label>
          <Select
            key={chiaveCaselle}
            value={connectionId ?? ""}
            disabled={disabled || caricoCaselle}
            onValueChange={(v) => {
              setConnectionId(v);
              // Cambiando casella il calendario di prima non vale più.
              onChange({ ...NESSUN_CALENDARIO_ESTERNO });
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder={caricoCaselle ? t("Carico gli account…") : t("Scegli l'account")} />
            </SelectTrigger>
            <SelectContent>
              {caselle.map((c) => (
                <SelectItem key={c.connectionId} value={c.connectionId}>
                  <span className="flex items-center gap-2">
                    <CalendarBrand provider={c.provider} className="size-4"/><span className="text-xs text-muted-foreground">{PROVIDER_LABEL[c.provider]}</span>
                    {c.email}
                    {c.status !== "connected" && <span className="text-[10px] text-orange-700">{t("· da ricollegare")}</span>}
                    {!PROVIDER_SCRIVE_APPUNTAMENTI[c.provider] && <span className="text-[10px] text-muted-foreground">{t("· solo lettura")}</span>}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">{t("Calendario")}</Label>
          <Select
            key={chiaveCalendari}
            value={value.external_calendar_id ?? ""}
            disabled={disabled || !casella || caricoCalendari}
            onValueChange={(v) => {
              const scelto = calendariVisibili.find((c) => c.id === v);
              onChange({
                external_provider: casella!.provider,
                external_connection_id: casella!.connectionId,
                external_calendar_id: v,
                external_calendar_name: scelto?.nome ?? null,
              });
            }}
          >
            <SelectTrigger>
              {caricoCalendari ? (
                <span className="flex items-center gap-2 text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> {t("Leggo i calendari…")}
                </span>
              ) : (
                <SelectValue placeholder={casella ? t("Scegli il calendario") : t("Prima l'account")} />
              )}
            </SelectTrigger>
            <SelectContent>
              {calendariVisibili.map((c) => (
                <SelectItem key={c.id} value={c.id} disabled={"scrivibile" in c && c.scrivibile === false}>
                  <span className="flex items-center gap-2">
                    <span
                      className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: c.colore ?? "#94a3b8" }}
                    />
                    {c.nome}
                    {c.principale ? ` ${t("(principale)")}` : ""}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {value.external_calendar_id && (
        <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-2">
          <span className="flex min-w-0 items-center gap-2 text-xs">
            <CalendarDays className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span className="truncate">
              {casella && !PROVIDER_SCRIVE_APPUNTAMENTI[casella.provider] ? (
                <>{t("Gli impegni di")} <strong>{value.external_calendar_name || t("questo calendario")}</strong> {t("bloccano gli orari; gli appuntamenti non vengono ancora scritti su")} {PROVIDER_LABEL[casella.provider]}.</>
              ) : (
                <>{t("Gli appuntamenti finiscono in")} <strong>{value.external_calendar_name || t("questo calendario")}</strong>{casella && <>{" "}{t("di {email}", { email: String(casella.email ?? "") })}</>}</>
              )}
            </span>
          </span>
          {!disabled && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="shrink-0 text-muted-foreground"
              onClick={() => onChange({ ...NESSUN_CALENDARIO_ESTERNO })}
            >
              <Link2Off className="mr-1 h-3.5 w-3.5" /> {t("Scollega")}
            </Button>
          )}
        </div>
      )}

      {error && (
        <p className="flex items-start gap-1.5 text-xs text-destructive">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
          {(error as Error).message}
        </p>
      )}
    </div>
  );
}
