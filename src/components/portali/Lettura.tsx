import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Risposta } from "@/lib/portali/lettura";
import { dataBreve } from "@/lib/periodoReport";

// Il modello locale seleziona un argomento. I valori vengono sempre dalle righe del report.
type Modello = {
  availability: () => Promise<string>;
  create: () => Promise<{ prompt: (s: string) => Promise<string>; destroy: () => void }>;
};
async function seleziona(domanda: string, righe: Risposta[]) {
  const modello = (globalThis as typeof globalThis & { LanguageModel?: Modello }).LanguageModel;
  if (!modello || (await modello.availability()) !== "available") return;
  const sessione = await modello.create();
  try {
    const elenco = righe.map((r, i) => i + " " + r.tema).join("\n");
    const scelta = await sessione.prompt(
      "Choose the topic matching this Italian question. Output only its index or X if unrelated.\n" +
        elenco +
        "\nQuestion: " +
        domanda,
    );
    return /^\d+$/.test(scelta.trim()) ? righe[Number(scelta)]?.tema : undefined;
  } finally {
    sessione.destroy();
  }
}
export function Lettura({
  righe,
  aggiungi,
  spazio,
}: {
  righe: Risposta[];
  aggiungi?: (s: string) => void;
  spazio: number;
}) {
  const [testo, scrivi] = useState("");
  const [tema, scegli] = useState("");
  const [attesa, aspetta] = useState(false);
  const risposta = righe.find((r) => r.tema === tema);
  const bozza = righe
    .filter((r) => !["IVA", "Differenza"].includes(r.tema))
    .map((r) => r.testo)
    .join(" ");
  return (
    <details className="my-2 rounded-lg border bg-muted/30 p-3 text-sm print:hidden">
      <summary className="cursor-pointer font-medium">Interroga il report e prepara una sintesi</summary>
      <div className="my-2 flex flex-wrap gap-2">
        {righe.map((r) => (
          <Button
            type="button"
            size="sm"
            key={r.tema}
            variant="outline"
            aria-pressed={tema === r.tema}
            disabled={attesa}
            onClick={() => scegli(r.tema)}
          >
            {r.tema}
          </Button>
        ))}
      </div>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!testo.trim() || attesa) return;
          aspetta(true);
          const scelta = await seleziona(testo, righe).catch((): undefined => undefined);
          scegli(scelta ?? righe.find((r) => r.parole.test(testo))?.tema ?? "?");
          aspetta(false);
        }}
      >
        <Input
          className="min-w-0 flex-[1_1_12rem]"
          value={testo}
          maxLength={300}
          disabled={attesa}
          onChange={(e) => scrivi(e.target.value)}
          aria-label="Domanda sul report"
          placeholder="Chiedi un dato del periodo"
        />
        <Button type="submit" disabled={!testo.trim() || attesa}>
          {attesa ? "Cerco…" : "Cerca"}
        </Button>
      </form>
      <p className="my-2 text-xs text-muted-foreground">
        Ricerca locale per argomento, con IA del browser se già disponibile. Verifica i dati prima della
        condivisione.
      </p>
      <p role="status">{tema === "?" ? "Argomento non riconosciuto. Scegli una voce sopra." : risposta?.testo}</p>
      {aggiungi && (
        <>
          <p className="my-2 border-t pt-2">{bozza}</p>
          <Button type="button" variant="outline" disabled={bozza.length > spazio} onClick={() => aggiungi(bozza)}>
            Aggiungi al commento
          </Button>
        </>
      )}
    </details>
  );
}
export function Annota({
  dal,
  al,
  aggiungi,
  spazio,
}: {
  dal: string;
  al: string;
  aggiungi: (s: string) => void;
  spazio: number;
}) {
  const [data, cambia] = useState(al);
  const [testo, scrivi] = useState("");
  const riga = data ? "[" + dataBreve(data) + "] " + testo.trim() : "";
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer">Annota un intervento sul grafico dei lead</summary>
      <p className="my-2 text-xs">
        L’intervento compare nel commento e sul grafico del giorno. Salva il report per conservarlo.
      </p>
      <div className="grid gap-2 sm:grid-cols-[10rem_1fr_auto]">
        <Input
          type="date"
          aria-label="Data intervento"
          min={dal}
          max={al}
          value={data}
          onChange={(e) => cambia(e.target.value)}
        />
        <Input
          aria-label="Intervento"
          placeholder="Es. Nuova campagna"
          value={testo}
          maxLength={160}
          onChange={(e) => scrivi(e.target.value)}
        />
        <Button
          type="button"
          variant="outline"
          disabled={!testo.trim() || data < dal || data > al || riga.length > spazio}
          onClick={() => {
            aggiungi(riga);
            scrivi("");
          }}
        >
          Annota
        </Button>
      </div>
    </details>
  );
}
