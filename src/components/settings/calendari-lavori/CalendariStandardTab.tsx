/**
 * Il calendario di tutte le pose: un calendario Google aziendale dove finiscono le pose di qualunque squadra. Per ora è l'unico
 * (CALENDARIO_STANDARD): una riga per ogni calendario di questo tipo, se in futuro ne arriveranno altri.
 */
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { CALENDARIO_STANDARD } from "@/types/squadre";
import { useCalendarLinks, useSalvaCalendarLink } from "@/hooks/useCalendariLavori";
import { GoogleCalendarPicker } from "./GoogleCalendarPicker";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function CalendariStandardTab({ canManage }: { canManage: boolean }) {
  const t = useT();
  const { data: links = [], isLoading, isError, refetch } = useCalendarLinks();
  const salva = useSalvaCalendarLink();

  if (isLoading) return <Skeleton className="h-24 w-full" />;
  if (isError) return <div role="alert" className="space-y-2 rounded-lg border p-4 text-sm">
    <p>{t("Impossibile leggere i collegamenti. Nessun calendario è stato modificato.")}</p>
    <Button variant="outline" size="sm" onClick={() => void refetch()}>{t("Riprova")}</Button>
  </div>;

  return (
    <div className="space-y-3">
      {CALENDARIO_STANDARD.map((std) => {
        const link = links.find((l) => l.kind === std.kind);
        const collegato = !!link?.google_calendar_id;
        return (
          <Card key={std.kind}>
            <CardContent className="flex flex-col gap-3 p-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 font-medium">
                  {t(std.label)}
                  {collegato ? (
                    <Badge className={link?.enabled ? "bg-emerald-100 text-emerald-800" : "bg-orange-100 text-orange-800"}>
                      {link?.enabled ? t("Attivo") : t("Collegato, spento")}
                    </Badge>
                  ) : (
                    <Badge className="bg-muted text-muted-foreground">{t("Nessun calendario")}</Badge>
                  )}
                </div>
                <p className="text-sm text-muted-foreground">{t(std.descrizione)}</p>
                {link?.last_error && <p className="mt-1 text-xs text-red-700">{link.last_error}</p>}
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <GoogleCalendarPicker
                  // Questo riquadro sta nella scheda «Google Calendar», sotto la sezione «Account Google»: lì si collega l'account.
                  senzaAccount="qui-sopra"
                  disabled={!canManage || salva.isPending}
                  value={{
                    google_connection_id: link?.google_connection_id ?? null,
                    google_calendar_id: link?.google_calendar_id ?? null,
                  }}
                  onChange={(next) => salva.mutate({ kind: std.kind, ...next })}
                />
                {collegato && (
                  <Switch
                    checked={!!link?.enabled}
                    disabled={!canManage || salva.isPending}
                    aria-label={t("Invio attivo")}
                    onCheckedChange={(on) =>
                      salva.mutate({
                        kind: std.kind,
                        google_connection_id: link?.google_connection_id ?? null,
                        google_calendar_id: link?.google_calendar_id ?? null,
                        enabled: on,
                      })
                    }
                  />
                )}
              </div>
              <p className="text-xs text-muted-foreground" role="status">{salva.isPending ? t("Salvataggio…") : t("Le modifiche si salvano automaticamente.")}</p>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
