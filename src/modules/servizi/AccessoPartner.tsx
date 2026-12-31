import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import type { Dati, Partner } from "./modello";
export const portaleLocale = "http://127.0.0.1:58990/entra";
export type Credenziali = { email: string; codice: string };
export async function genera(chiave: string): Promise<Credenziali> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (
    !session ||
    !import.meta.env.DEV ||
    location.origin !== "http://127.0.0.1:58985"
  )
    throw Error("Apri il Super Admin locale per creare l’accesso.");
  const res = await fetch("/credenziali-partner", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + session.access_token,
    },
    body: JSON.stringify({ chiave }),
  });
  if (!res.ok)
    throw Error(
      res.status === 409
        ? "Email già utilizzata. Scegli un indirizzo diverso."
        : "Accesso non completato. Riprova dalla scheda partner.",
    );
  return res.json();
}
export function CodicePartner({
  valore,
  chiudi,
}: {
  valore: Credenziali;
  chiudi: () => void;
}) {
  const [esito, set] = useState("");
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) chiudi();
      }}
    >
      <DialogContent>
        <DialogTitle>Accesso al portale partner</DialogTitle>
        <DialogDescription>
          Il codice è monouso. Copialo prima di chiudere. Non è stata inviata
          alcuna email.
        </DialogDescription>
        <strong className="break-all">{valore.email}</strong>
        <label className="grid gap-2 text-sm">
          Codice di attivazione
          <Input
            readOnly
            value={valore.codice}
            onFocus={(e) => e.target.select()}
          />
        </label>
        <Button
          variant="brand"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(valore.codice);
              set("Codice copiato");
            } catch {
              set("Seleziona e copia il codice dal campo.");
            }
          }}
        >
          Copia codice
        </Button>
        <p role="status" className="text-sm">
          {esito}
        </p>
        <a
          href={portaleLocale}
          target="_blank"
          rel="noreferrer"
          className="text-sm underline"
        >
          Apri il portale locale in una nuova scheda
        </a>
        <Button variant="outline" onClick={chiudi}>
          Chiudi
        </Button>
      </DialogContent>
    </Dialog>
  );
}
export function ConfiguraPartner({
  dati,
  partner,
}: {
  dati: Dati;
  partner: Partner;
}) {
  const [attiva, cambia] = useState(!partner.portale && !partner.account);
  return (
    <>
      <fieldset className="space-y-2">
        <legend className="font-semibold">Servizi assegnati</legend>
        <p className="text-xs text-muted-foreground">
          La selezione modifica il partner predefinito per le nuove richieste.
          Le pratiche esistenti restano invariate.
        </p>
        <div className="max-h-40 space-y-2 overflow-auto rounded-lg border p-3">
          {dati.schede.map((s) => {
            const precedente = dati.partner.find(
              (p) => p.id === s.partnerId && p.id !== partner.id,
            );
            return (
              <label key={s.id} className="!flex items-center gap-2">
                <input
                  type="checkbox"
                  name="servizi"
                  value={s.id}
                  defaultChecked={s.partnerId === partner.id}
                />
                <span>
                  {s.titolo}
                  {precedente && (
                    <small className="block text-muted-foreground">
                      Attualmente assegnato a {precedente.nome}
                    </small>
                  )}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      {import.meta.env.DEV && <fieldset className="space-y-2 rounded-lg bg-muted/50 p-3">
        <legend className="font-semibold">Portale partner</legend>
        {partner.account && (
          <label className="!flex items-center">
            <input
              type="checkbox"
              name="abilitato"
              defaultChecked={partner.portale}
            />
            Abilita accesso al portale
          </label>
        )}
        {partner.account || !partner.portale ? (
          <>
            <label className="!flex items-center">
              <input
                type="checkbox"
                name="genera"
                checked={attiva}
                onChange={(e) => cambia(e.target.checked)}
              />
              {partner.account
                ? "Genera un nuovo codice per impostare la password"
                : "Crea accesso e genera codice monouso"}
            </label>
            {attiva && (
              <p className="text-xs text-muted-foreground">
                Usa un’email di prova. Il codice apparirà dopo il salvataggio.
                Nessuna email verrà inviata.
              </p>
            )}
          </>
        ) : (
          <p>Profilo dimostrativo con accesso automatico.</p>
        )}
      </fieldset>}
    </>
  );
}
