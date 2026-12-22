import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProspettiInterniDialog } from "@/components/planimetrie/ProspettiInterniDialog";
import { bagnoRettangolare } from "@/lib/planimetrie/esempiBagno";
import { paretiDelLocale, rispettoAllaParete } from "@/lib/planimetrie/prospettoInterno";
import { daPlanimetria, aPlanimetria } from "@/components/planimetrie/editor/adattatore";
import { aggiungiDalProspetto, correggiDalProspetto, rinominaStanza } from "@/components/planimetrie/editor/comandi";
import { nuovaPlanimetria, type Elemento, type Punto } from "../../../shared/planimetrie/modello";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: null as never }) }));
vi.mock("@/hooks/useBranding", () => ({ useBranding: () => ({ branding: null as never }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

function apri(extra: Partial<Parameters<typeof ProspettiInterniDialog>[0]> = {}) {
  const { locale, stato } = bagnoRettangolare();
  const onSposta = vi.fn<(id: string, campi: { posizione?: Punto; quotaDaPavimento?: number }) => void>();
  const onAggiungi = vi.fn<(e: Elemento) => void>(), onElimina = vi.fn<(id: string) => void>();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProspettiInterniDialog aperto onChiudi={() => undefined} stato={stato} titolo="Casa di prova" localeIniziale={locale.id}
        onSposta={onSposta} onAggiungi={onAggiungi} onElimina={onElimina} {...extra} />
    </QueryClientProvider>,
  );
  return { locale, stato, onSposta, onAggiungi, onElimina };
}

describe("vista Prospetti nell'editor", () => {
  it("senza altezza del rivestimento la si imposta dal prospetto", () => {
    const { stato } = bagnoRettangolare();
    const senza = { ...stato, locali: stato.locali.map(l => ({ ...l, finiture: { ...l.finiture, rivestimento: undefined as never } })) };
    const onRivestimento = vi.fn();
    const { locale } = apri({ stato: senza, onRivestimento });
    fireEvent.change(screen.getByLabelText("Altezza delle piastrelle (cm)"), { target: { value: "120" } });
    fireEvent.click(screen.getByRole("button", { name: "Imposta" }));
    expect(onRivestimento).toHaveBeenCalledWith(locale.id, 120);
  });
  it("i tratti corti e vuoti stanno da parte finché non si chiedono", () => {
    const { stato, locale } = bagnoRettangolare();
    const c = locale.contorno, x = Math.max(...c.map(q => q.x)), y = Math.max(...c.map(q => q.y));
    // Una rientranza di 20 × 15 cm in un angolo.
    const contorno = c.flatMap(q => q.x === x && q.y === y ? [{ x: x - 20, y }, { x: x - 20, y: y - 15 }, { x, y: y - 15 }] : [q]);
    const ordinato = c.findIndex(q => q.x === x && q.y === y) > c.findIndex(q => q.x !== x && q.y === y) ? contorno
      : c.flatMap(q => q.x === x && q.y === y ? [{ x, y: y - 15 }, { x: x - 20, y: y - 15 }, { x: x - 20, y }] : [q]);
    apri({ stato: { ...stato, locali: [{ ...locale, contorno: ordinato }] } });
    const prima = screen.getAllByRole("tab").length;
    fireEvent.click(screen.getByRole("button", { name: "Tratti corti (2)" }));
    expect(screen.getAllByRole("tab")).toHaveLength(prima + 2);
  });
  it("tocca una parete nella piantina e la apre", () => {
    apri();
    fireEvent.click(document.querySelector('[data-parete="B"]')!);
    expect(screen.getByRole("tab", { name: /^Parete B,/ })).toHaveAttribute("aria-selected", "true");
  });
  it("mostra le pareti una per una, dalla A della porta", () => {
    apri();
    expect(screen.getAllByRole("tab").map(b => b.textContent?.[0])).toEqual(["A", "B", "C", "D"]);
    // Ogni parete dice cosa c'è sopra, non solo la lettera.
    expect(screen.getByRole("tab", { name: /^Parete A,/ })).toHaveTextContent("Porta");
    expect(screen.getByRole("tab", { name: /^Parete A,/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/larga 167 cm, alta 281 cm/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /^Parete D,/ }));
    expect(screen.getByText(/larga 232 cm, alta 281 cm/)).toBeInTheDocument();
    expect(screen.getByLabelText("Presa: Da sinistra")).toHaveValue("27");
    expect(screen.getByLabelText("Presa: Da terra")).toHaveValue("110");
    // Gli attacchi dedotti dal lavabo si vedono, con la tilde, ma non si scrivono finché non si fissano.
    expect(screen.getByText("~74,5")).toBeInTheDocument();
  });

  it("scrivere distanza e quota modifica l'elemento della pianta, non una copia", () => {
    const { locale, stato, onSposta } = apri();
    fireEvent.click(screen.getByRole("tab", { name: /^Parete D,/ }));
    const campo = screen.getByLabelText("Presa: Da sinistra");
    fireEvent.change(campo, { target: { value: "40,5" } });
    fireEvent.blur(campo);
    expect(onSposta).toHaveBeenCalledTimes(1);
    const [id, campi] = onSposta.mock.calls[0];
    expect(id).toBe("presa-lavabo");
    const parete = paretiDelLocale(locale, stato)[3];
    expect(rispettoAllaParete(parete, campi.posizione!).u).toBeCloseTo(40.5, 6);
    expect(campi.quotaDaPavimento).toBeUndefined();
    const quota = screen.getByLabelText("Presa: Da terra");
    fireEvent.change(quota, { target: { value: "95" } });
    fireEvent.blur(quota);
    expect(onSposta.mock.calls[1]).toEqual(["presa-lavabo", { quotaDaPavimento: 95 }]);
    // Un testo che non è un numero non scrive niente.
    fireEvent.change(quota, { target: { value: "boh" } });
    fireEvent.blur(quota);
    expect(onSposta).toHaveBeenCalledTimes(2);
  });

  it("riscrivere lo stesso numero su una quota stimata la conferma", () => {
    const { onSposta } = apri();
    // Parete A: l'interruttore ha la quota standard, non una misura.
    const quota = screen.getByLabelText("Interruttore: Da terra");
    expect(quota).toHaveValue("110");
    fireEvent.change(quota, { target: { value: "11" } });
    fireEvent.change(quota, { target: { value: "110" } });
    fireEvent.blur(quota);
    expect(onSposta).toHaveBeenCalledWith("interruttore", { quotaDaPavimento: 110 });
    // Uscire dal campo senza toccarlo non scrive niente.
    fireEvent.blur(screen.getByLabelText("Interruttore: Da sinistra"));
    expect(onSposta).toHaveBeenCalledTimes(1);
  });

  it("fissa un attacco dedotto e toglie un punto", () => {
    const { locale, onAggiungi, onElimina } = apri();
    fireEvent.click(screen.getByRole("tab", { name: /^Parete D,/ }));
    fireEvent.click(screen.getAllByRole("button", { name: "Fissa il punto per correggerlo" })[0]);
    expect(onAggiungi).toHaveBeenCalledTimes(1);
    expect(onAggiungi.mock.calls[0][0]).toMatchObject({ tipo: "punto_acqua", etichetta: "Acqua calda", quotaDaPavimento: 55, localeId: locale.id, origine: "rilevata" });
    const riga = screen.getByLabelText("Presa: Da terra").closest("li")!;
    fireEvent.click(within(riga).getByRole("button", { name: "Togli il punto" }));
    expect(onElimina).toHaveBeenCalledWith("presa-lavabo");
  });

  it("in sola lettura i campi sono fermi e non si aggiunge niente", () => {
    apri({ solaLettura: true });
    fireEvent.click(screen.getByRole("tab", { name: /^Parete D,/ }));
    expect(screen.getByLabelText("Presa: Da sinistra")).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Acqua fredda/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Scarica le schede/ })).toBeEnabled();
  });
});

it("le note arrivano dalla pianta e le modifiche conservano gli altri mestieri", () => {
  const { stato, locale } = bagnoRettangolare();
  locale.finiture = { ...locale.finiture, noteMestieri: { idraulico: "Prova pressione", muratore: "Setto" } };
  const onNote = vi.fn();
  apri({ stato, onNote });
  fireEvent.change(screen.getByDisplayValue("Prova pressione"), { target: { value: "Verifica scarico" } });
  expect(onNote).toHaveBeenCalledWith(locale.id, { idraulico: "Verifica scarico", muratore: "Setto" });
});

it("gli allegati PDF si possono controllare e togliere prima della stampa", () => {
  apri();
  fireEvent.change(screen.getByLabelText("Allegati PDF"), { target: { files: [new File(["x"], "rubinetto.pdf")] } });
  expect(screen.getByText("rubinetto.pdf")).toBeVisible();
  fireEvent.click(screen.getByText("Rimuovi"));
  expect(screen.queryByText("rubinetto.pdf")).toBeNull();
});

it("salva e rilegge le note nel documento senza perdere la finitura del bagno", () => {
  const { stato, locale } = bagnoRettangolare();
  const base = nuovaPlanimetria();
  base.livelli[0].fatto = stato;
  const pianta = daPlanimetria(base);
  const finiture = { ...locale.finiture, noteMestieri: { idraulico: "Prova pressione" } };
  const aggiornata = rinominaStanza(pianta, locale.id, locale, { finiture }, "fatto");
  const salvata = aPlanimetria(aggiornata, base);
  const riaperta = daPlanimetria(JSON.parse(JSON.stringify(salvata)));
  expect(riaperta.locali.find(l => l.id === locale.id)?.finiture).toEqual(finiture);
});

it("rifiuta le quote fuori parete e consente lo zero", () => {
  const { onSposta } = apri();
  const campo = screen.getByLabelText("Interruttore: Da sinistra");
  for (const value of ["-1", "167,5", "0"]) {
    fireEvent.change(campo, { target: { value } });
    fireEvent.blur(campo);
  }
  expect(onSposta).toHaveBeenCalledOnce();
});

it("mantiene allegati e copertina distinti e non duplica una seconda selezione", () => {
  apri();
  const pdf = new File(["a"], "dati.pdf");
  const scegli = (nome: RegExp, files: File[]) => fireEvent.change(screen.getByLabelText(nome), { target: { files } });
  scegli(/Allegati PDF/, [pdf]);
  scegli(/Allegati PDF/, [pdf, new File(["b"], "vasca.pdf")]);
  scegli(/Copertina/, [new File(["c"], "vista.jpg")]);
  expect(screen.getAllByText("dati.pdf")).toHaveLength(1);
  expect(screen.getByText("vasca.pdf")).toBeVisible();
  expect(screen.getByText("vista.jpg")).toBeVisible();
  scegli(/Copertina/, [pdf]);
  expect(screen.getByRole("alert")).toHaveTextContent("File non valido");
});

it("più punti sopravvivono al salvataggio, con precisione e provenienza indipendenti", () => {
  const { stato, locale } = bagnoRettangolare();
  const doc = nuovaPlanimetria();
  doc.livelli[0].fatto = { ...stato, elementi: [] };
  const prima = daPlanimetria(doc);
  const selezione = [39.5, 85.5, 118].map(x => ({
    ...stato.elementi.find(e => e.id === "presa-lavabo")!, localeId: locale.id, posizione: { x, y: 0 },
    origine: "stimata" as const, origineMisure: { posizione: "da_documento" as const, altezza: "stimata" as const },
  }));
  const dopo = aggiungiDalProspetto(prima, "fatto", selezione);
  const corretta = correggiDalProspetto(dopo, dopo.elementi![1].id, { quotaDaPavimento: 112.5 });
  const riletta = daPlanimetria(JSON.parse(JSON.stringify(aPlanimetria(corretta, doc))));
  expect(riletta.elementi?.map(e => e.centro.x)).toEqual([39.5, 85.5, 118]);
  expect(new Set(riletta.elementi?.map(e => e.id)).size).toBe(3);
  expect(riletta.elementi?.[1]).toMatchObject({ localeId: locale.id, quotaDaPavimento: 112.5,
    origineMisure: { posizione: "da_documento", altezza: "rilevata" } });
  expect(riletta.elementi?.[0].origineMisure?.altezza).toBe("stimata");
  expect(prima.elementi ?? []).toHaveLength(0);
});
