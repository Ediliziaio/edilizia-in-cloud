import { useState } from "react";
import { Phone, Mail, Send, CheckCircle2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { testo, type Salva } from "./modello";
import { datiContatto } from "./contatto";
export function RichiediContatto({
  id,
  servizio,
  voce,
  invia,
  titolo,
  pulsante,
}: {
  id: string;
  servizio: string;
  voce: string;
  invia?: Salva;
  titolo: string;
  pulsante: string;
}) {
  const { profile, user, effectiveCompany } = useAuth();
  const [nome, cambiaNome] = useState(() =>
    invia
      ? [profile?.first_name, profile?.last_name].filter(Boolean).join(" ")
      : "",
  );
  const [tel, telefono] = useState(() =>
    invia ? profile?.phone || effectiveCompany?.phone || "" : "",
  );
  const [email, posta] = useState(() =>
    invia ? user?.email || effectiveCompany?.email || "" : "",
  );
  const [canale, scegli] = useState<"Email" | "Telefono">(
    tel || !email ? "Telefono" : "Email",
  );
  const [nota, scrivi] = useState("");
  const [busy, attendi] = useState(false);
  const [errore, avvisa] = useState("");
  const chiamata = canale === "Telefono";
  return (
    <form
      className="space-y-4 text-sm [&_label]:grid [&_label]:gap-1.5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!invia || busy) return;
        avvisa("");
        if (chiamata && !/^\+?[0-9]{6,15}$/.test(tel.replace(/[\s().-]/g, "")))
          return avvisa("Controlla il numero di telefono.");
        attendi(true);
        try {
          const ok = await invia({
            tipo: "richiesta",
            op: id,
            dati: {
              id,
              servizio,
              voce,
              cantiere: "",
              risposte: datiContatto(
                nome,
                canale,
                chiamata ? tel : email,
                nota,
              ),
              file: {},
            },
          });
          if (!ok)
            avvisa(
              "Invio non confermato. Controlla le tue richieste prima di riprovare.",
            );
        } finally {
          attendi(false);
        }
      }}
    >
      <div>
        <h3 className="text-xl font-bold tracking-tight">{titolo}</h3>
        <p className="mt-1 text-muted-foreground">
          <strong className="text-foreground">{voce}</strong> · Scegli come
          preferisci essere ricontattato.
        </p>
      </div>
      <div className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="size-4 shrink-0" />
        Nessun impegno di acquisto o incarico.
      </div>
      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="sr-only">Come vuoi essere ricontattato?</legend>
        {(["Telefono", "Email"] as const).map((c) => (
          <Button
            type="button"
            key={c}
            variant="outline"
            aria-pressed={c === canale}
            className={
              c === canale
                ? "border-orange-400 bg-orange-50 text-orange-800 dark:bg-orange-950 dark:text-orange-200"
                : ""
            }
            onClick={() => {
              scegli(c);
              avvisa("");
            }}
          >
            {c === "Telefono" ? <Phone /> : <Mail />}
            {c}
          </Button>
        ))}
      </fieldset>
      <label>
        Nome e cognome
        <Input
          autoComplete="name"
          maxLength={100}
          value={nome}
          placeholder="Chi dobbiamo contattare?"
          onChange={(e) => cambiaNome(e.target.value)}
        />
      </label>
      {chiamata ? (
        <label>
          Numero di telefono
          <Input
            type="tel"
            required
            autoComplete="tel"
            maxLength={30}
            value={tel}
            onChange={(e) => telefono(e.target.value)}
          />
        </label>
      ) : (
        <label>
          Indirizzo email
          <Input
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            value={email}
            onChange={(e) => posta(e.target.value)}
          />
        </label>
      )}
      <label>
        Messaggio facoltativo
        <textarea
          rows={2}
          className={testo}
          maxLength={500}
          placeholder="Ad esempio, un orario comodo per sentirci"
          value={nota}
          onChange={(e) => scrivi(e.target.value)}
        />
      </label>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {import.meta.env.DEV && "Prova locale. Usa recapiti di esempio. "}Il team di Edilizia in Cloud riceverà la richiesta e potrà condividere i recapiti con il partner per ricontattarti. Nessun addebito.
      </p>
      {errore && (
        <p role="alert" className="text-destructive">
          {errore}
        </p>
      )}
      <Button
        type="submit"
        className="w-full whitespace-normal h-auto min-h-11"
        variant="brand"
        disabled={!invia || busy}
      >
        <Send />
        {busy ? "Invio in corso…" : pulsante}
      </Button>
    </form>
  );
}
