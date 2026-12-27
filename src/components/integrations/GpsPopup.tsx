/** Il popup di «GPS dei furgoni» in Integrazioni (22/12/2026). Geotab o Webfleet. */
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { PROGRAMMI_GPS, type ProgrammaGps, useAzioniGps, useGpsMezzi } from "@/hooks/useGpsMezzi";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const VUOTO = { archivio: "", utente: "", password: "", chiave: "" };
const messaggio = (e: unknown) => (e instanceof Error ? e.message : "Riprova tra qualche secondo.");

export function GpsPopup() {
  const t = useT();
  const { role } = useAuth();
  const amministra = role === "company_admin" || role === "super_admin";
  const { data, isLoading, error, refetch } = useGpsMezzi(true);
  const { collega, scollega } = useAzioniGps();
  const [v, setV] = useState(VUOTO);
  const [scelto, setScelto] = useState<ProgrammaGps | null>(null);

  if (isLoading) return <div className="flex justify-center py-8"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>;
  if (error) return <div role="alert" className="flex items-center justify-between gap-3 text-sm"><p>{t(messaggio(error))}</p><Button size="sm" variant="outline" onClick={() => void refetch()}>{t("Riprova")}</Button></div>;

  if (data?.stato === "collegato") return (
    <div className="space-y-3 text-sm">
      <p><strong>{PROGRAMMI_GPS[data.fornitore]}</strong> · {data.archivio} · {data.utente}</p>
      {data.errore && <p role="alert" className="text-amber-800 dark:text-amber-300">{t(data.errore)}</p>}
      <p data-guide-id="integrazioni-gps-mezzi">{data.furgoni === 1 ? t("1 furgone riconosciuto") : t("{n} furgoni riconosciuti", { n: data.furgoni })}
        {data.ultimo_giro && <span className="text-muted-foreground"> · {t("aggiornato {data}", { data: new Date(data.ultimo_giro).toLocaleString(intlCampo(), { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) })}</span>}</p>
      {data.non_trovati.length > 0 && <p data-guide-id="integrazioni-gps-targhe" className="text-xs text-amber-800 dark:text-amber-300">{t("Da sistemare, la targa non è tra i tuoi mezzi: {elenco}", { elenco: data.non_trovati.slice(0, 8).join(", ") + (data.non_trovati.length > 8 ? "…" : "") })}</p>}
      <p className="text-muted-foreground">{t("Le soste vicino a un cantiere aiutano a trovare la commessa di pedaggi e carburante.")}</p>
      {amministra && <Button data-guide-id="integrazioni-gps-scollega" size="sm" variant="ghost" className="-ml-2 text-destructive" disabled={scollega.isPending} onClick={() => { if (window.confirm(t("Scollegare il GPS?"))) scollega.mutate(undefined, { onError: (e) => toast.error(t("Non salvato"), { description: t(messaggio(e)) }) }); }}>{t("Scollega")}</Button>}
    </div>
  );

  if (!amministra) return <p className="text-sm">{t("Il GPS lo può collegare solo l'amministratore dell'azienda.")}</p>;
  const fornitore = scelto ?? data?.fornitore ?? "geotab";
  const webfleet = fornitore === "webfleet";
  const pronto = v.archivio.trim() && v.utente.trim() && v.password && (!webfleet || v.chiave.trim());
  const campi = [
    ["archivio", webfleet ? t("Account") : t("Archivio (database)"), "text"], ["utente", t("Utente"), "text"], ["password", t("Password"), "password"],
    ...(webfleet ? [["chiave", t("Chiave (API key)"), "password"] as const] : []),
  ] as const;
  return (
    <form className="space-y-3 text-sm" onSubmit={(e) => {
      e.preventDefault();
      if (pronto) collega.mutate({ fornitore, ...v }, { onSuccess: () => { setV(VUOTO); toast.success(t("GPS collegato")); } });
    }}>
      <p>{t("Il gestionale legge dove si fermano i furgoni e capisce in quale cantiere erano: pedaggi e carburante trovano la commessa da soli.")}</p>
      {data?.stato === "da_ricollegare" && <p role="alert" className="text-amber-800 dark:text-amber-300">{t(data.errore ?? "Va ricollegato.")}</p>}
      <div role="group" aria-label={t("Programma del GPS")} className="flex gap-2">
        {(Object.keys(PROGRAMMI_GPS) as ProgrammaGps[]).map((k) => (
          <Button data-guide-id={`integrazioni-gps-${k}`} key={k} type="button" size="sm" variant={k === fornitore ? "default" : "outline"} aria-pressed={k === fornitore}
            onClick={() => { setScelto(k); setV(VUOTO); collega.reset(); }}>{PROGRAMMI_GPS[k]}</Button>
        ))}
      </div>
      {campi.map(([k, nome, tipo]) => (
        <label key={k} className="block space-y-1 text-xs font-medium">{nome}
          <Input type={tipo} autoComplete="off" value={v[k]} onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))} />
        </label>
      ))}
      <p className="text-xs text-muted-foreground">{webfleet ? t("La chiave la dà l'assistenza Webfleet, su richiesta. Meglio un utente creato apposta.") : t("Meglio un utente Geotab creato apposta, che possa solo leggere.")}</p>
      {collega.error && <p role="alert" className="text-destructive">{t(messaggio(collega.error))}</p>}
      <Button data-guide-id={`integrazioni-gps-collega-${fornitore}`} type="submit" disabled={!pronto || collega.isPending}>{collega.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}{t("Collega")}</Button>
      <p className="border-t pt-3 text-xs text-muted-foreground">{t("Prima di usarlo: il GPS sui furgoni richiede l'accordo sindacale o l'autorizzazione dell'Ispettorato del lavoro, e i lavoratori vanno informati.")}</p>
      <p className="text-xs text-muted-foreground">{t("Usi un altro GPS? Scrivi all'assistenza quale: aggiungiamo prima i più richiesti.")}</p>
    </form>
  );
}
