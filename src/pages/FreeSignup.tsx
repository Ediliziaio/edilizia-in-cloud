import { type FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { GuscioAccesso } from "@/components/auth/accesso/GuscioAccesso";
import { STILE_BOTTONE, STILE_LINK } from "@/components/auth/accesso/pezzi";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function FreeSignup() {
  const { user, isLoading, role } = useAuth();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [sent, setSent] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || isLoading || role) return;
    const form = new FormData(event.currentTarget);
    const field = (key: string) => String(form.get(key) ?? "");
    setBusy(true);
    setNotice("");
    try {
      if (!user) {
        const { error, data } = await supabase.auth.signUp({
          email: field("email").trim(),
          password: field("password"),
          options: { emailRedirectTo: window.location.origin + "/registrati" },
        });
        if (error) throw error;
        setSent(!data.session);
        return;
      }
      const client = supabase as unknown as {
        rpc: (
          name: "start_free_workspace",
          args: {
            company_name: string;
            given_name: string;
            family_name: string;
          },
        ) => Promise<{ data: string | null; error: unknown }>;
      };
      const { error, data } = await client.rpc("start_free_workspace", {
        company_name: field("company"),
        given_name: field("first"),
        family_name: field("last"),
      });
      if (error || !data) throw new Error();
      window.location.replace("/azienda/attivita");
    } catch {
      setNotice(
        user
          ? "Creazione non completata. Verifica la conferma email e i dati aziendali. Se il problema persiste, contatta l’assistenza."
          : "Registrazione non riuscita. Controlla email e password o riprova più tardi.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <GuscioAccesso porta="azienda">
      <div className="space-y-5">
        <h1 className="text-2xl font-bold tracking-tight">
          {role
            ? "Hai già un account"
            : user
            ? "Crea la tua azienda"
            : sent
            ? "Controlla la tua email"
            : "Inizia gratis"}
        </h1>
        {isLoading
          ? <p>Verifica in corso…</p>
          : role
          ? <Link to="/login" className={STILE_LINK}>Accedi al gestionale</Link>
          : sent && !user
          ? (
            <p>
              Apri il link ricevuto per confermare il tuo indirizzo. Se hai già
              un account, accedi.
            </p>
          )
          : (
            <form
              className="space-y-4"
              onSubmit={submit}
              key={user?.id ?? "signup"}
            >
              <p className="text-sm text-muted-foreground">
                Nessuna carta richiesta. Ricevi 10 € di credito AI una sola
                volta per la tua azienda.
              </p>
              {user
                ? (
                  <>
                    <p>{user.email}</p>
                    <label className="block space-y-1.5 text-sm font-medium">
                      Nome<Input
                        className="h-12 rounded-lg text-base font-normal md:text-[15px]"
                        required
                        name="first"
                        autoComplete="given-name"
                        maxLength={80}
                      />
                    </label>
                    <label className="block space-y-1.5 text-sm font-medium">
                      Cognome<Input
                        className="h-12 rounded-lg text-base font-normal md:text-[15px]"
                        required
                        name="last"
                        autoComplete="family-name"
                        maxLength={80}
                      />
                    </label>
                    <label className="block space-y-1.5 text-sm font-medium">
                      Ragione sociale<Input
                        className="h-12 rounded-lg text-base font-normal md:text-[15px]"
                        required
                        name="company"
                        maxLength={150}
                        autoComplete="organization"
                      />
                    </label>
                  </>
                )
                : (
                  <>
                    <label className="block space-y-1.5 text-sm font-medium">
                      Email di lavoro<Input
                        className="h-12 rounded-lg text-base font-normal md:text-[15px]"
                        required
                        name="email"
                        type="email"
                        autoComplete="email"
                      />
                    </label>
                    <label className="block space-y-1.5 text-sm font-medium">
                      Password<Input
                        className="h-12 rounded-lg text-base font-normal md:text-[15px]"
                        required
                        name="password"
                        type="password"
                        autoComplete="new-password"
                        minLength={8}
                      />
                    </label>
                  </>
                )}
              {notice && <p role="alert" className="text-sm font-medium text-destructive">{notice}</p>}
              <Button className={STILE_BOTTONE} disabled={busy}>
                {busy ? "Attendi…" : user ? "Crea azienda" : "Conferma email"}
              </Button>
            </form>
          )}
        {!role && (
          <Link className={`${STILE_LINK} block text-sm`} to="/login">
            Hai già un account? Accedi
          </Link>
        )}
      </div>
    </GuscioAccesso>
  );
}
