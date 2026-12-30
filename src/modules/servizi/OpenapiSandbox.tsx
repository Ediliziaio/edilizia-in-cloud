import { useEffect, useRef, useState } from "react";
import {
  Plug,
  ShieldCheck,
  CheckCircle2,
  Loader2,
  Trash2,
  ArrowUpRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";

const messaggi: Record<string, string> = {
  salvato:
    "Collegamento verificato. Il token è stato salvato sul server locale.",
  verificato: "Openapi ha confermato l’accesso in lettura alla sandbox.",
  rimosso: "Token locale rimosso. Rimane disponibile il facsimile.",
  accesso: "Accesso non confermato. Rientra come Super Admin locale.",
  formato: "Inserisci il solo token sandbox, senza il prefisso Bearer.",
  ambiente: "Il token è gestito dalla configurazione del server.",
  rifiutato: "Token rifiutato. Controlla che sia valido per la sandbox.",
  negato:
    "Accesso negato. Verifica i permessi di lettura delle visure e l’accesso alla rete.",
  limite: "Limite di richieste raggiunto. Riprova tra poco.",
  risposta:
    "Risposta inattesa da Openapi. Verifica le autorizzazioni della sandbox.",
  timeout: "La sandbox non ha risposto entro 15 secondi.",
  rete: "Impossibile raggiungere la sandbox. Controlla la rete.",
  locale: "Gateway locale non disponibile. Riprova.",
};
type Config = { presente: boolean; ambiente: boolean };
type Azione = "stato" | "salva" | "verifica" | "rimuovi";
export function OpenapiSandbox() {
  const [cfg, aggiorna] = useState<Config>();
  const [esito, mostra] = useState("");
  const [busy, lavora] = useState<Azione | null>(null);
  const [conferma, chiedi] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  async function esegui(azione: Azione) {
    if (busy) return;
    lavora(azione);
    mostra("");
    chiedi(false);
    try {
      if (!import.meta.env.DEV || location.origin !== "http://127.0.0.1:58985")
        throw Error();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        mostra("accesso");
        return;
      }
      const res = await fetch("/openapi-sandbox", {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        headers: {
          Authorization: "Bearer " + session.access_token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          azione,
          token: azione === "salva" ? campo.current?.value.trim() : undefined,
        }),
        signal: AbortSignal.timeout(35000),
      });
      const dati = await res.json();
      if (typeof dati.presente === "boolean")
        aggiorna({ presente: dati.presente, ambiente: dati.ambiente });
      mostra(dati.esito === "stato" ? "" : dati.esito || "locale");
    } catch {
      mostra("locale");
    } finally {
      if (campo.current && azione === "salva") campo.current.value = "";
      lavora(null);
    }
  }
  useEffect(() => {
    const timer = setTimeout(() => void esegui("stato"), 0);
    return () => clearTimeout(timer);
  }, []);
  const ok = ["salvato", "verificato", "rimosso"].includes(esito);
  return (
    <section
      data-editor-servizi
      className="grid items-start gap-4 lg:grid-cols-[1.65fr_1fr]"
    >
      <Card className="space-y-5 p-5 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-xl bg-orange-50 p-3 text-orange-700">
            <Plug />
          </span>
          <div className="flex-1">
            <h2 className="text-xl font-bold">Openapi Sandbox</h2>
            <p className="text-muted-foreground">
              Visura camerale ordinaria · Società di capitali
            </p>
          </div>
          <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium">
            {!cfg
              ? "Stato da verificare"
              : cfg.presente
                ? "Token configurato"
                : "Token assente"}
          </span>
        </div>
        {cfg && !cfg.ambiente && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void esegui("salva");
            }}
          >
            <label className="grid gap-2 font-medium">
              {cfg.presente ? "Nuovo token sandbox" : "Token sandbox"}
              <Input
                ref={campo}
                type="password"
                autoComplete="new-password"
                spellCheck={false}
                required
                maxLength={8192}
                disabled={!!busy}
                placeholder="Incolla il token di test senza Bearer"
              />
            </label>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Il server salva il token solo se Openapi conferma l’accesso in
              lettura. Il valore resta fuori dal repository e non viene mostrato
              di nuovo.
            </p>
            <Button variant="brand" type="submit" disabled={!!busy}>
              {busy === "salva" ? (
                <Loader2 className="animate-spin" />
              ) : (
                <ShieldCheck />
              )}
              Verifica e salva
            </Button>
          </form>
        )}
        {cfg?.ambiente && <p>{messaggi.ambiente}</p>}
        {cfg?.presente && (
          <div className="flex flex-wrap gap-2 border-t pt-4">
            <Button
              variant="outline"
              disabled={!!busy}
              onClick={() => void esegui("verifica")}
            >
              Testa collegamento
            </Button>
            {!cfg.ambiente &&
              (conferma ? (
                <>
                  <Button
                    variant="destructive"
                    disabled={!!busy}
                    onClick={() => void esegui("rimuovi")}
                  >
                    Conferma rimozione
                  </Button>
                  <Button variant="ghost" onClick={() => chiedi(false)}>
                    Annulla
                  </Button>
                </>
              ) : (
                <Button
                  variant="ghost"
                  disabled={!!busy}
                  onClick={() => chiedi(true)}
                >
                  <Trash2 />
                  Rimuovi token
                </Button>
              ))}
          </div>
        )}
        {busy && <p role="status">Verifica in corso…</p>}
        {esito && (
          <div
            role={ok ? "status" : "alert"}
            className={
              ok
                ? "rounded-lg bg-emerald-50 p-3 text-emerald-900"
                : "rounded-lg bg-muted p-3 text-destructive"
            }
          >
            {ok && <CheckCircle2 className="mr-2 inline size-4" />}
            {messaggi[esito] || messaggi.locale}
          </div>
        )}
        {!cfg && !busy && (
          <Button variant="outline" onClick={() => void esegui("stato")}>
            Riprova
          </Button>
        )}
      </Card>
      <Card className="space-y-3 p-5 text-sm">
        <h3 className="font-semibold">Prova una visura</h3>
        <p>
          Il test legge l’elenco delle richieste senza creare ordini. Per
          completare la prova abilita anche richiesta, stato e download degli
          allegati.
        </p>
        <p className="text-muted-foreground">
          Usa solo credenziali sandbox. Il laboratorio consente l’accesso
          automatico agli utenti locali.
        </p>
        <Button asChild variant="outline">
          <a
            href="http://127.0.0.1:58986/entra"
            target="_blank"
            rel="noreferrer"
          >
            Apri Cantieri Verdi <ArrowUpRight />
          </a>
        </Button>
        <p className="text-xs text-muted-foreground">
          In Servizi rapidi scegli Visura camerale. Il PDF sarà disponibile in
          Documenti.
        </p>
      </Card>
    </section>
  );
}
