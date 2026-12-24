import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { formatDistanceToNow, format } from "date-fns";
import { it } from "date-fns/locale";
import {
  Shield, ShieldCheck, ShieldAlert, KeyRound, MonitorSmartphone, Ban, UserCog, Network,
} from "lucide-react";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { IpAutorizzatiPanel } from "@/components/admin/settings/IpAutorizzatiPanel";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent } from "@/components/ui/tabs";

interface Sicurezza {
  riepilogo: {
    admin_totali: number;
    mfa_attivi: number;
    utenti_totali: number;
    utenti_bloccati: number;
    account_lockati: number;
    con_tentativi_falliti: number;
    sessioni_attive_24h: number;
    tentativi_falliti_24h: number;
    aziende_con_ip_allowlist: number;
    impersonation_7g: number;
  };
  bloccati: Array<{
    id: string; email: string | null; nome: string | null; azienda: string | null;
    motivo: string | null; bloccato_il: string | null; bloccato_fino: string | null; tentativi: number;
  }>;
  sessioni_attive: Array<{
    id: string; email: string | null; azienda: string | null; ip: string | null;
    browser: string | null; sistema: string | null; dispositivo: string | null; ultima_attivita: string;
  }>;
  tentativi_falliti: Array<{
    email: string; tentativi: number; indirizzi_diversi: number; ultimo: string; motivi: string[];
  }>;
  amministratori: Array<{
    email: string | null; ruolo: string; nome: string | null;
    ha_mfa: boolean; ultimo_accesso: string | null;
  }>;
  calcolato_il: string;
}

const quantoFa = (data: string) => formatDistanceToNow(new Date(data), { addSuffix: true, locale: it });
const motivi = (t: Sicurezza["tentativi_falliti"][number]) => (t.motivi ?? []).filter(Boolean).join(", ") || "—";
const dispositivo = (s: Sicurezza["sessioni_attive"][number]) => [s.browser, s.sistema, s.dispositivo].filter(Boolean).join(" · ");

/**
 * Sicurezza della piattaforma (F2-04).
 *
 * Questa pagina era un file di cinque righe. Ora mostra i fatti che contano:
 * chi ha le chiavi e se le protegge con un secondo fattore, chi è bloccato,
 * quali sessioni sono aperte e da dove, quali email vengono attaccate.
 *
 * Due schede (?scheda= nell'URL): «Situazione» (predefinita) e «IP autorizzati» (?scheda=ip),
 * che monta la lista IP che prima stava solo in /admin/impostazioni/ip-allowlist.
 */
type SchedaSicurezza = "situazione" | "ip";

export default function AdminSettingsSecurity() {
  const [searchParams, setSearchParams] = useSearchParams();
  const scheda: SchedaSicurezza = searchParams.get("scheda") === "ip" ? "ip" : "situazione";
  const cambiaScheda = (prossima: SchedaSicurezza) =>
    setSearchParams(
      (prev) => {
        const sp = new URLSearchParams(prev);
        if (prossima === "situazione") sp.delete("scheda");
        else sp.set("scheda", prossima);
        return sp;
      },
      { replace: true },
    );

  return (
    <PaginaAzienda titolo="Sicurezza" icona={Shield}
      schede={{
        label: "Sezioni sicurezza",
        voci: [
          { id: "situazione", label: "Situazione", icon: ShieldCheck },
          { id: "ip", label: "IP autorizzati", icon: Network },
        ],
        scelta: scheda,
        onCambia: (id) => cambiaScheda(id as SchedaSicurezza),
      }}>
      <TabsContent value={scheda} className="mt-0 space-y-3">
        {scheda === "situazione" ? <SituazioneSicurezza /> : <IpAutorizzatiPanel />}
      </TabsContent>
    </PaginaAzienda>
  );
}

function SituazioneSicurezza() {
  const { data, isLoading, error } = useQuery({
    queryKey: ["admin-security-overview"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_security_overview" as never);
      if (error) throw error;
      return data as unknown as Sicurezza;
    },
    staleTime: 120_000,
  });

  const r = data?.riepilogo;
  const adminSenzaMfa = (data?.amministratori ?? []).filter((a) => !a.ha_mfa);

  return (
    <>
      {error && (
        <Alert variant="destructive" className="p-3 [&>svg]:left-3 [&>svg]:top-3">
          <ShieldAlert className="h-4 w-4" />
          <AlertDescription>
            {/* La funzione arriva con una migrazione: finché non è applicata,
                è più utile dire cosa manca che mostrare un errore tecnico. */}
            {String((error as Error).message).includes("admin_security_overview")
              ? "Il cruscotto sicurezza richiede la migrazione 20280904101300_sicurezza_piattaforma.sql, non ancora applicata al database."
              : (error as Error).message}
          </AlertDescription>
        </Alert>
      )}

      {isLoading && <Skeleton className="h-12 w-full" />}

      {r && (
        <>
          {adminSenzaMfa.length > 0 && (
            <Alert variant="destructive" className="p-3 [&>svg]:left-3 [&>svg]:top-3">
              <ShieldAlert className="h-4 w-4" />
              <AlertDescription>
                <strong>{adminSenzaMfa.length} {adminSenzaMfa.length === 1 ? "amministratore protegge" : "amministratori proteggono"} l'accesso
                con la sola password.</strong>{" "}
                Un account amministrativo compromesso apre l'intera piattaforma: {r.utenti_totali} utenti
                e tutte le aziende. Attivare il secondo fattore è l'intervento che riduce di più il rischio.
              </AlertDescription>
            </Alert>
          )}

          <NumeriPagina titolo="Situazione" icona={ShieldCheck}
            destra={data?.calcolato_il ? <span className="text-xs tabular-nums text-muted-foreground">Calcolato alle {format(new Date(data.calcolato_il), "HH:mm")}</span> : undefined}
            numeri={[
              {
                nome: "Admin con 2FA", valore: `${r.mfa_attivi}/${r.admin_totali}`, spiega: "Amministratori con il secondo fattore attivo",
                tono: r.mfa_attivi === 0 ? "critico" : r.mfa_attivi < r.admin_totali ? "attenzione" : undefined,
              },
              {
                nome: "Account bloccati", valore: r.utenti_bloccati + r.account_lockati,
                dettaglio: `${r.utenti_bloccati} manuali · ${r.account_lockati} automatici`,
                tono: r.utenti_bloccati + r.account_lockati > 0 ? "attenzione" : undefined,
              },
              {
                nome: "Tentativi falliti 24h", valore: r.tentativi_falliti_24h, dettaglio: `${r.con_tentativi_falliti} con contatore aperto`,
                spiega: "Quanti accessi falliti nelle ultime 24 ore e su quanti account il contatore è aperto",
                tono: r.tentativi_falliti_24h > 20 ? "critico" : r.tentativi_falliti_24h > 0 ? "attenzione" : undefined,
              },
              { nome: "Sessioni attive", valore: r.sessioni_attive_24h, spiega: "Nelle ultime 24 ore" },
              { nome: "Assistenze 7 giorni", valore: r.impersonation_7g, spiega: "Accessi per conto di un cliente" },
              { nome: "Aziende con IP allowlist", valore: r.aziende_con_ip_allowlist, spiega: "Accesso limitato a reti note" },
              { nome: "Utenti totali", valore: r.utenti_totali, spiega: "Profili sulla piattaforma" },
            ]} />

          {/* Da xl le tabelle brevi stanno affiancate invece di lasciare metà schermo vuota. */}
          <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-2 [&>*:only-child]:col-span-full">
          <Card className="min-w-0 overflow-hidden">
            <CardHeader className="p-3">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <UserCog className="h-4 w-4 text-muted-foreground" />
                Chi ha le chiavi della piattaforma
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <ElencoTabella nome="Chi ha le chiavi della piattaforma" righe={data?.amministratori ?? []} chiave={(a) => `${a.email}-${a.ruolo}`}
                colonne={[
                  { titolo: "Persona", cella: (a) => a.nome ?? "—", classe: "max-w-48 truncate", suggerimento: (a) => a.nome },
                  { titolo: "Email", cella: (a) => a.email ?? "—", classe: "max-w-60 truncate", suggerimento: (a) => a.email },
                  { titolo: "Ruolo", cella: (a) => a.ruolo, classe: "text-muted-foreground" },
                  {
                    titolo: "Secondo fattore", telefono: "destra",
                    cella: (a) => a.ha_mfa
                      ? <span className="inline-flex items-center gap-1.5"><ShieldCheck aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />attivo</span>
                      : <span className="inline-flex items-center gap-1.5 font-medium text-destructive"><KeyRound aria-hidden="true" className="h-3.5 w-3.5" />solo password</span>,
                  },
                  { titolo: "Ultimo accesso", cella: (a) => a.ultimo_accesso ? quantoFa(a.ultimo_accesso) : "mai", classe: "text-muted-foreground" },
                ]} />
            </CardContent>
          </Card>

          {(data?.tentativi_falliti ?? []).length > 0 && (
            <Card className="min-w-0 overflow-hidden">
              <CardHeader className="p-3">
                <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                  <ShieldAlert className="h-4 w-4 text-muted-foreground" />
                  Tentativi di accesso falliti, ultimi 7 giorni
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <ElencoTabella nome="Tentativi di accesso falliti" righe={data!.tentativi_falliti} chiave={(t) => t.email}
                  colonne={[
                    { titolo: "Email", cella: (t) => t.email },
                    { titolo: "Tentativi", numero: true, cella: (t) => t.tentativi, classe: "font-semibold" },
                    { titolo: "Indirizzi", numero: true, cella: (t) => t.indirizzi_diversi, classe: "text-muted-foreground" },
                    { titolo: "Ultimo", cella: (t) => quantoFa(t.ultimo) },
                    { titolo: "Motivo", cella: motivi, classe: "max-w-56 truncate text-muted-foreground", suggerimento: motivi },
                  ]} />
              </CardContent>
            </Card>
          )}

          {(data?.bloccati ?? []).length > 0 && (
            <Card className="min-w-0 overflow-hidden">
              <CardHeader className="p-3">
                <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                  <Ban className="h-4 w-4 text-destructive" />
                  Account bloccati
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <ElencoTabella nome="Account bloccati" righe={data!.bloccati} chiave={(b) => b.id}
                  colonne={[
                    { titolo: "Persona", cella: (b) => b.nome ?? "—", classe: "max-w-48 truncate", suggerimento: (b) => b.nome },
                    { titolo: "Email", cella: (b) => b.email ?? "—", classe: "max-w-60 truncate", suggerimento: (b) => b.email },
                    { titolo: "Azienda", cella: (b) => b.azienda ?? "—" },
                    { titolo: "Motivo", cella: (b) => b.motivo ?? "blocco automatico", classe: "max-w-64 truncate", suggerimento: (b) => b.motivo },
                    { titolo: "Da", cella: (b) => b.bloccato_il ? quantoFa(b.bloccato_il) : "—", classe: "text-muted-foreground" },
                  ]} />
              </CardContent>
            </Card>
          )}
          </div>

          <Card className="overflow-hidden">
            <CardHeader className="p-3">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <MonitorSmartphone className="h-4 w-4 text-muted-foreground" />
                Sessioni aperte adesso
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {(data?.sessioni_attive ?? []).length === 0
                ? <p className="border-t px-3 py-4 text-center text-sm text-muted-foreground">Nessuna sessione aperta.</p>
                : <ElencoTabella nome="Sessioni aperte adesso" righe={data!.sessioni_attive} chiave={(s) => s.id}
                    colonne={[
                      { titolo: "Persona", cella: (s) => s.email ?? "—" },
                      { titolo: "Azienda", cella: (s) => s.azienda ?? "—" },
                      { titolo: "Indirizzo", cella: (s) => s.ip ?? "—", classe: "font-mono text-xs" },
                      { titolo: "Dispositivo", cella: (s) => dispositivo(s) || "—", classe: "max-w-72 truncate text-muted-foreground", suggerimento: dispositivo },
                      { titolo: "Attività", cella: (s) => quantoFa(s.ultima_attivita) },
                    ]} />}
            </CardContent>
          </Card>
        </>
      )}
    </>
  );
}
