import { soloContatto } from "./contatto";
import { useEffect, useRef, useState } from "react";
import {
  Sparkles,
  Undo2,
  ArrowRight,
  Loader2,
  Check,
  Monitor,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { campo, testo, type Scheda } from "./modello";
import { sectorLabels } from "@/lib/companyUtils";
import { supabase } from "@/integrations/supabase/client";
import {
  applicaCopy,
  perSettore,
  testiPopup,
  type Popup,
  type CopyPopup,
} from "./configPopup";
import { proposte } from "./propostePopup";
const nomi = {
  titolo: "Titolo sulla foto",
  intro: "Introduzione",
  descrizione: "Descrizione della prestazione",
  invia: "Pulsante di invio",
};
const limiti = { titolo: 50, intro: 350, descrizione: 175, invia: 44 };
const azioni = {
  migliora: "Migliora il testo",
  commerciale: "Rendilo più commerciale",
  settore: "Adatta al settore",
};
type Chiave = keyof CopyPopup;
const campi = Object.keys(nomi) as Chiave[];
export function AssistentePopup({
  s,
  voce,
  seleziona,
  cambia,
  settore,
  settoreSet,
}: {
  s: Scheda;
  voce: string;
  seleziona: (v: string) => void;
  cambia: (p: Popup) => void;
  settore: string;
  settoreSet: (v: string) => void;
}) {
  const [modo, imposta] = useState<keyof typeof azioni>("settore");
  const [busy, attendi] = useState(false);
  const [errore, avvisa] = useState("");
  const [esito, notifica] = useState("");
  const [prima, ricorda] = useState<Popup>();
  const [proposta, modifica] = useState<CopyPopup>();
  const [inclusi, scegli] = useState<Chiave[]>(campi);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const p = s.popup || {};
  const attuale = perSettore(s, settore);
  const t = testiPopup(attuale, voce);
  const originale: CopyPopup = {
    titolo: t.titolo,
    intro: t.intro,
    descrizione:
      attuale.popup?.voci?.[voce]?.descrizione || proposte[voce]?.[1] || "",
    invia: t.invia,
  };
  const target = settore ? sectorLabels[settore] : "Tutti i settori";
  const riparti = () => {
    modifica(undefined);
    avvisa("");
    notifica("");
    ricorda(undefined);
    scegli(campi);
  };
  const validi =
    proposta &&
    inclusi.length &&
    inclusi.every((k) => proposta[k].trim() && proposta[k].length <= limiti[k]);
  async function genera() {
    const c = new AbortController();
    controller.current = c;
    attendi(true);
    avvisa("");
    notifica("");
    const timeout = setTimeout(() => c.abort(), 80000);
    try {
      const { data } = await supabase.auth.getSession();
      if (!data.session) throw Error();
      const r = await fetch("/copy-popup", {
        method: "POST",
        headers: {
          authorization: "Bearer " + data.session.access_token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          modo,
          settore: target,
          servizio: s.titolo,
          contatto: soloContatto(s),
          prestazione: voce,
          ...originale,
        }),
        signal: c.signal,
        redirect: "error",
      });
      if (!r.ok) {
        avvisa(
          r.status === 429
            ? "Il modello è occupato. Riprova tra poco."
            : r.status === 403
              ? "Verifica la sessione del Super Admin locale."
              : "Modello locale non disponibile. Riprova o modifica i testi manualmente.",
        );
        return;
      }
      const json = await r.json();
      if (campi.some((k) => typeof json[k] !== "string")) throw Error();
      modifica(json);
      scegli(campi);
    } catch {
      avvisa(
        c.signal.aborted
          ? "Generazione interrotta. I testi sono invariati."
          : "Non è stato possibile generare la proposta. Riprova.",
      );
    } finally {
      clearTimeout(timeout);
      attendi(false);
    }
  }
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border p-4 bg-orange-50/40 dark:bg-orange-950/20 space-y-3">
        <div className="flex items-center flex-wrap justify-between gap-2">
          <h3 className="flex items-center gap-2 font-semibold text-base">
            <Sparkles className="text-orange-600 size-5" />
            Assistente AI
          </h3>
          <span className="text-xs text-muted-foreground flex items-center gap-1">
            <Monitor className="size-4" />
            Sul tuo Mac
          </span>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <label>
            Prestazione
            <select
              className={campo}
              disabled={busy}
              value={voce}
              onChange={(e) => {
                riparti();
                seleziona(e.target.value);
              }}
            >
              {s.opzioni.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Obiettivo
            <select
              className={campo}
              disabled={busy}
              value={modo}
              onChange={(e) => {
                riparti();
                imposta(e.target.value as keyof typeof azioni);
              }}
            >
              {Object.entries(azioni).map(([v, n]) => (
                <option key={v} value={v}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label>
            Settore dell’impresa
            <select
              className={campo}
              disabled={busy}
              value={settore}
              onChange={(e) => {
                riparti();
                settoreSet(e.target.value);
              }}
            >
              <option value="">Tutti i settori</option>
              {Object.entries(sectorLabels).map(([v, n]) => (
                <option key={v} value={v}>
                  {n}
                  {p.settori?.[v] ? " · Personalizzato" : ""}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap gap-3 items-center justify-between">
          <p className="text-muted-foreground flex-1 min-w-48">
            {settore
              ? "Solo per il settore " +
                target +
                ". Gli altri settori mantengono i propri testi."
              : "Stai modificando il testo generale. Le varianti specifiche hanno la precedenza."}
          </p>
          {busy ? (
            <Button
              variant="outline"
              onClick={() => controller.current?.abort()}
            >
              <Loader2 className="animate-spin" />
              Interrompi
            </Button>
          ) : (
            <Button
              variant="brand"
              disabled={!voce || (modo === "settore" && !settore)}
              onClick={genera}
            >
              <Sparkles />
              {proposta ? "Genera un’altra proposta" : "Genera proposta"}
            </Button>
          )}
        </div>
        {modo === "settore" && !settore && (
          <p>Scegli il settore a cui adattare il testo.</p>
        )}
      </div>
      {busy && <p role="status">Il modello locale sta riscrivendo i testi…</p>}
      {errore && (
        <p role="alert" className="text-destructive">
          {errore}
        </p>
      )}
      {esito && (
        <p role="status" className="font-medium text-emerald-700">
          {esito}
        </p>
      )}
      {proposta ? (
        <>
          <div className="flex gap-2 items-center justify-between flex-wrap">
            <h3 className="text-base font-bold">Confronta e scegli i testi</h3>
            <Button
              variant="brand"
              disabled={busy || !validi}
              onClick={() => {
                ricorda(p);
                cambia(
                  applicaCopy(
                    p,
                    settore,
                    voce,
                    Object.fromEntries(
                      inclusi.map((k) => [k, proposta[k].trim()]),
                    ),
                  ),
                );
                modifica(undefined);
                notifica(
                  "Proposta applicata alla bozza. Controlla l’anteprima e salva il servizio.",
                );
              }}
            >
              <Check />
              Applica alla bozza ({inclusi.length})
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            Titolo e introduzione valgono per il servizio. Descrizione e
            pulsante riguardano solo la prestazione scelta.
          </p>
          {campi.map((k) => (
            <div key={k} className="border rounded-xl p-3 space-y-2">
              <div className="flex items-center gap-2">
                <input
                  id={"copy-" + k}
                  type="checkbox"
                  className="accent-orange-600 size-4"
                  checked={inclusi.includes(k)}
                  onChange={() =>
                    scegli(
                      inclusi.includes(k)
                        ? inclusi.filter((x) => x !== k)
                        : [...inclusi, k],
                    )
                  }
                />
                <label className="font-semibold" htmlFor={"copy-" + k}>
                  {nomi[k]}
                </label>
              </div>
              <div className="grid md:grid-cols-[1fr_auto_1fr] gap-3 items-center">
                <div className="text-muted-foreground break-words">
                  <span className="block text-xs mb-1">Testo attuale</span>
                  {originale[k] || "Nessun testo"}
                </div>
                <ArrowRight className="hidden md:block size-4 text-orange-500" />
                <label>
                  <span
                    className={
                      "text-xs " +
                      (proposta[k].length > limiti[k]
                        ? "text-destructive"
                        : "text-muted-foreground")
                    }
                  >
                    Proposta modificabile · {proposta[k].length}/{limiti[k]}
                  </span>
                  <textarea
                    rows={k === "intro" ? 4 : 2}
                    aria-label={"Proposta " + nomi[k]}
                    className={testo}
                    value={proposta[k]}
                    disabled={busy}
                    onChange={(e) =>
                      modifica({ ...proposta, [k]: e.target.value })
                    }
                  />
                </label>
              </div>
            </div>
          ))}
          {!validi && (
            <p role="alert">
              Seleziona almeno un testo e verifica la lunghezza dei campi
              selezionati.
            </p>
          )}
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => modifica(undefined)}
          >
            Scarta proposta
          </Button>
        </>
      ) : (
        <div className="rounded-xl border p-4 space-y-2">
          <span className="text-xs text-muted-foreground">
            Testi attuali · {target}
          </span>
          <h3 className="font-bold text-lg">{t.titolo}</h3>
          <p>{t.intro}</p>
          <p>
            <strong>{voce}</strong> · {originale.descrizione}
          </p>
          <span className="inline-block text-orange-700 font-medium">
            {t.invia}
          </span>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {prima && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              cambia(prima);
              riparti();
            }}
          >
            <Undo2 />
            Annulla modifica
          </Button>
        )}
        {settore && p.settori?.[settore] && !proposta && (
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              ricorda(p);
              const settori = { ...p.settori };
              delete settori[settore];
              cambia({ ...p, settori });
              notifica("Testo generale ripristinato nella bozza.");
            }}
          >
            Usa il testo generale per {target}
          </Button>
        )}
      </div>
    </div>
  );
}
