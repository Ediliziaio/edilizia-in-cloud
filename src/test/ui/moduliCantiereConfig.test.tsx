import { changeFormControl } from "@/test/helpers/changeFormControl";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ModuliCantiereConfig, type StatoModulo } from "@/components/settings/ModuliCantiereConfig";
import { SCHEMA_COME_OGGI, type CampoModulo, type ModuloSchema } from "../../../supabase/functions/_shared/moduliCantiere";
import type { CampoRegistro } from "@/lib/custom-fields/registroCampi";

const stato = vi.hoisted(() => ({
  salva: vi.fn(async (_m: unknown) => "id"),
  rapportino: [] as unknown[], verbale: [] as unknown[], uso: {} as Record<string, number>,
  assegnazioni: [] as unknown[],
  assegna: vi.fn(), togliAssegnazione: vi.fn(), predefinito: vi.fn(), clienti: [] as unknown[],
  role: "company_staff", azione: undefined as "deny" | "allow" | undefined,
  puoModificare: true, mobile: false, guard: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1" }, role: stato.role }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({
  isLoading: false, isAdmin: stato.role !== "company_staff", canEditSettingsOrders: stato.puoModificare,
  actionPolicy: stato.azione && { actions: { "can_view_settings_orders.5": { decision: stato.azione } } },
}) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => stato.mobile }));
vi.mock("@/hooks/useSettingsDraftGuard", () => ({ useSettingsDraftGuard: (d: boolean) => { stato.guard(d); return { confermaUscita: () => true }; } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// Le lingue dell'azienda si leggono da profiles con react-query: qui niente provider, e il pannello delle
// traduzioni ha solo bisogno di sapere quali lingue offrire.
vi.mock("@/lib/campo/lingua/useLingueAzienda", () => ({
  LINGUE_TRADUCIBILI: [{ codice: "ro", nome: "Română", nomeItaliano: "Rumeno", locale: "ro-RO" }],
  useLingueAzienda: () => ({ data: [{ codice: "ro", nome: "Română", nomeItaliano: "Rumeno", locale: "ro-RO" }], isLoading: false }),
}));
// Il rimando al registro unico legge la vista: qui non serve, e senza il mock servirebbe un QueryClient.
vi.mock("@/hooks/useRegistroCampi", () => ({ useRegistroCampi: () => ({ data: [] as CampoRegistro[] }) }));
// La libreria di settore e il parametro ?modello= (lotto 7): qui bastano i modelli della copia di scorta.
vi.mock("@/hooks/useLibreriaModuli", async () => {
  const { PRESET_RAPPORTINO, PRESET_VERBALE } = await import("@/lib/campo/moduliPreset");
  return {
    useLibreriaModuli: (tipo: "rapportino" | "verbale") => ({
      data: (tipo === "rapportino" ? PRESET_RAPPORTINO : PRESET_VERBALE)
        .map((p, i) => ({ ...p, tipo, ordine: (i + 1) * 10, attivo: true, diSistema: true })),
    }),
  };
});
vi.mock("react-router-dom", () => ({ useSearchParams: () => [new URLSearchParams(), vi.fn()] }));
vi.mock("@/hooks/useModuliCantiere", () => ({
  useModuliAzienda: (_c: string, tipo: "rapportino" | "verbale") => ({ data: tipo === "rapportino" ? stato.rapportino : stato.verbale, isLoading: false, isError: false, refetch: vi.fn() }),
  useUsoModulo: () => ({ data: stato.uso }),
  useAssegnazioniModuli: () => ({ data: stato.assegnazioni }),
  useSalvaModulo: () => ({ isPending: false, mutateAsync: stato.salva }),
  useImpostaPredefinito: () => ({ isPending: false, mutate: stato.predefinito }),
  useAssegnaModulo: () => ({ isPending: false, mutate: stato.assegna }),
  useTogliAssegnazione: () => ({ isPending: false, mutate: stato.togliAssegnazione }),
  CRITERI_ASSEGNAZIONE: ["committente", "lavorazione", "tipo_commessa"],
}));
vi.mock("@/hooks/useCompanyCustomers", () => ({ useCompanyCustomers: () => ({ data: stato.clienti }) }));

const campo = (p: Partial<CampoModulo> = {}): CampoModulo => ({
  chiave: "pezzi", etichetta: "Pezzi posati", tipo: "number", obbligatorio: false,
  chi: "tutti", ditte: "tutti", quando: "sempre", livello: "rapportino", stampa: "interno", ...p,
});
const conModello = (schema: Partial<ModuloSchema>) => { stato.rapportino = [{ id: "m1", tipo: "rapportino", nome: "Rapportino", attivo: true, predefinito: true, schema: { ...SCHEMA_COME_OGGI, ...schema } }]; };
const modulo = (p: Record<string, unknown>) => ({ id: "x", tipo: "rapportino", nome: "Altro", attivo: true, predefinito: false, schema: SCHEMA_COME_OGGI, ...p });
const salvato = () => stato.salva.mock.calls[0][0] as { id?: string | null; tipo: string; nome: string; schema: ModuloSchema; attivo?: boolean };
const salva = () => fireEvent.click(screen.getByRole("button", { name: "Salva" }));

beforeEach(() => {
  vi.clearAllMocks();
  stato.rapportino = []; stato.verbale = []; stato.uso = {}; stato.assegnazioni = []; stato.clienti = [];
  stato.role = "company_staff"; stato.azione = undefined;
  stato.puoModificare = true; stato.mobile = false;
});
afterEach(cleanup);

describe("con la barra della pagina", () => {
  it("non mostra un secondo «Salva» e salva quando glielo chiede la pagina", async () => {
    let stato: { modificato: boolean; salva: () => Promise<boolean> } | undefined;
    render(<ModuliCantiereConfig tipo="rapportino" onStato={s => { stato = s; }} />);
    expect(stato?.modificato).toBe(false);
    fireEvent.click(await screen.findByRole("button", { name: "Parti dal modello Serramenti e infissi" }));
    await waitFor(() => expect(stato?.modificato).toBe(true));
    expect(screen.queryByRole("button", { name: "Salva" })).toBeNull();
    await expect(stato!.salva()).resolves.toBe(true);
  });
});

describe("Parti del rapportino", () => {
  it("ore e descrizione sono sempre attive, senza interruttore", () => {
    render(<ModuliCantiereConfig tipo="rapportino" />);
    expect(screen.getByText("Ore")).toBeInTheDocument();
    expect(screen.getByText("Descrizione dei lavori")).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "Ore" })).toBeNull();
    expect(screen.getByRole("switch", { name: "Mezzi e attrezzi" })).toBeChecked();
  });
  it.each([
    ["Materiali", "Il consumo materiali della commessa non si aggiorna più dai rapportini."],
    ["Mezzi e attrezzi", "Le giornate e i costi dei mezzi non si registrano più dai rapportini."],
    ["Fasi e lavorazioni", "Avanzamento fasi e cronoprogramma non si aggiornano più dai rapportini."],
    ["Avanzamento", "La percentuale di avanzamento non si aggiorna più dai rapportini."],
  ])("spegnere %s spiega la conseguenza", (parte, testo) => {
    render(<ModuliCantiereConfig tipo="rapportino" />);
    expect(screen.queryByText(testo)).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: parte }));
    expect(screen.getByText(testo)).toBeInTheDocument();
  });
  it("salva la parte spenta e chiede conferma uscendo con modifiche", async () => {
    render(<ModuliCantiereConfig tipo="rapportino" />);
    expect(stato.guard).toHaveBeenLastCalledWith(false);
    fireEvent.click(screen.getByRole("switch", { name: "Mezzi e attrezzi" }));
    expect(stato.guard).toHaveBeenLastCalledWith(true);
    salva();
    await waitFor(() => expect(stato.salva).toHaveBeenCalled());
    expect(salvato()).toMatchObject({ tipo: "rapportino", nome: "Rapportino" });
    expect(salvato().schema.blocchi.mezzi).toBe(false);
  });
});

describe("Campi propri", () => {
  it("aggiungere un campo genera la chiave, rinominarlo non la cambia", async () => {
    conModello({ campi: [campo()] });
    render(<ModuliCantiereConfig tipo="rapportino" />);
    changeFormControl(screen.getByLabelText("Nome del campo 1"), { target: { value: "Pezzi montati" } });
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi un campo" }));
    changeFormControl(screen.getByLabelText("Nome del campo 2"), { target: { value: "Pezzi montati" } });
    salva();
    await waitFor(() => expect(stato.salva).toHaveBeenCalled());
    const { campi } = salvato().schema;
    expect(campi[0]).toMatchObject({ chiave: "pezzi", etichetta: "Pezzi montati" });
    expect(campi[1].chiave).toBe("pezzi_montati");
  });
  it("una scelta senza opzioni blocca il salvataggio", async () => {
    const { toast } = await import("sonner");
    render(<ModuliCantiereConfig tipo="rapportino" />);
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi un campo" }));
    changeFormControl(screen.getByLabelText("Nome del campo 1"), { target: { value: "Esito" } });
    changeFormControl(screen.getByLabelText("Tipo del campo 1"), { target: { value: "select" } });
    salva();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(stato.salva).not.toHaveBeenCalled();
    changeFormControl(screen.getByLabelText("Opzioni del campo 1"), { target: { value: "Sì, No, Forse" } });
    salva();
    await waitFor(() => expect(stato.salva).toHaveBeenCalled());
    expect(salvato().schema.campi[0].opzioni).toEqual(["Sì", "No", "Forse"]);
  });
  it("un campo con dati ha il tipo bloccato e lo dice", () => {
    conModello({ campi: [campo()] }); stato.uso = { pezzi: 3 };
    render(<ModuliCantiereConfig tipo="rapportino" />);
    expect(screen.getByLabelText("Tipo del campo 1")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Altre scelte del campo 1" }));
    expect(screen.getByLabelText("Dove, campo 1")).toBeDisabled();
    expect(screen.getByText("Il tipo non si cambia: 3 documenti contengono già questo campo.")).toBeInTheDocument();
  });
  it("eliminare un campo con dati lo archivia dopo conferma e si può riattivare", async () => {
    conModello({ campi: [campo()] }); stato.uso = { pezzi: 3 };
    const conferma = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<ModuliCantiereConfig tipo="rapportino" />);
    fireEvent.click(screen.getByRole("button", { name: "Elimina il campo 1" }));
    expect(conferma).toHaveBeenCalled();
    expect(screen.queryByLabelText("Nome del campo 1")).toBeNull();
    const archiviati = screen.getByRole("region", { name: "Archiviati" });
    expect(within(archiviati).getByText("Pezzi posati")).toBeInTheDocument();
    fireEvent.click(within(archiviati).getByRole("button", { name: "Riattiva Pezzi posati" }));
    expect(screen.getByLabelText("Nome del campo 1")).toHaveValue("Pezzi posati");
    fireEvent.click(screen.getByRole("button", { name: "Elimina il campo 1" }));
    salva();
    await waitFor(() => expect(stato.salva).toHaveBeenCalled());
    expect(salvato().schema.campi[0].archiviato).toBe(true);
    conferma.mockRestore();
  });
  it("eliminare un campo senza dati lo toglie davvero", async () => {
    conModello({ campi: [campo()] });
    render(<ModuliCantiereConfig tipo="rapportino" />);
    fireEvent.click(screen.getByRole("button", { name: "Elimina il campo 1" }));
    salva();
    await waitFor(() => expect(stato.salva).toHaveBeenCalled());
    expect(salvato().schema.campi).toEqual([]);
  });
  it("le altre scelte stanno dietro un pulsante, riassunte in una riga", () => {
    conModello({ campi: [campo({ chi: "capo", quando: "fine_lavori", stampa: "cliente" })] });
    render(<ModuliCantiereConfig tipo="rapportino" />);
    // Chiuse si leggono lo stesso: il riassunto dice cosa è stato scelto senza aprire niente.
    expect(screen.getByText(/solo il capo/)).toBeInTheDocument();
    expect(screen.getByText(/a fine lavori/)).toBeInTheDocument();
    expect(screen.getByText(/anche per il cliente/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Chi lo compila, campo 1")).toBeNull();
  });
  it("mostra le scelte di ogni campo e l'unità solo per i numeri", () => {
    conModello({ campi: [campo()] });
    render(<ModuliCantiereConfig tipo="rapportino" />);
    fireEvent.click(screen.getByRole("button", { name: "Altre scelte del campo 1" }));
    for (const n of ["Chi lo compila, campo 1", "Quali ditte, campo 1", "Quando, campo 1", "Dove, campo 1", "Nel PDF, campo 1"]) expect(screen.getByLabelText(n)).toBeInTheDocument();
    expect(screen.getByLabelText("Unità del campo 1")).toBeInTheDocument();
    changeFormControl(screen.getByLabelText("Tipo del campo 1"), { target: { value: "text" } });
    expect(screen.queryByLabelText("Unità del campo 1")).toBeNull();
  });
  it("si riordina con su e giù", async () => {
    conModello({ campi: [campo(), campo({ chiave: "b", etichetta: "Secondo", tipo: "text" })] });
    render(<ModuliCantiereConfig tipo="rapportino" />);
    fireEvent.click(screen.getByRole("button", { name: "Sposta su il campo 2" }));
    expect(screen.getByLabelText("Nome del campo 1")).toHaveValue("Secondo");
  });
});

describe("Modelli pronti", () => {
  it("riempie la bozza senza salvare", () => {
    render(<ModuliCantiereConfig tipo="rapportino" />);
    fireEvent.click(screen.getByRole("button", { name: "Parti dal modello Serramenti e infissi" }));
    expect(screen.getByLabelText("Nome del campo 1")).toHaveValue("Pezzi posati");
    expect(stato.salva).not.toHaveBeenCalled();
  });
  it("se ci sono già campi chiede conferma, e tenendo i dati li archivia", async () => {
    conModello({ campi: [campo({ chiave: "vecchio", etichetta: "Vecchio", tipo: "text" })] }); stato.uso = { vecchio: 2 };
    const conferma = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<ModuliCantiereConfig tipo="rapportino" />);
    fireEvent.click(screen.getByRole("button", { name: "Parti dal modello Edile e ristrutturazioni" }));
    expect(screen.getByLabelText("Nome del campo 1")).toHaveValue("Vecchio");
    conferma.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Parti dal modello Edile e ristrutturazioni" }));
    expect(screen.getByLabelText("Nome del campo 1")).toHaveValue("Sicurezza verificata");
    salva();
    await waitFor(() => expect(stato.salva).toHaveBeenCalled());
    expect(salvato().schema.campi.find(c => c.chiave === "vecchio")?.archiviato).toBe(true);
    conferma.mockRestore();
  });
});

describe("Anteprima", () => {
  it("mostra la vista operaio e la vista capo senza scrivere dati", () => {
    conModello({ campi: [campo({ etichetta: "Per tutti", chiave: "a", tipo: "text" }), campo({ etichetta: "Solo capo", chiave: "b", tipo: "text", chi: "capo" })] });
    render(<ModuliCantiereConfig tipo="rapportino" />);
    const a = screen.getByRole("region", { name: "Anteprima del modulo" });
    expect(within(a).getByLabelText("Per tutti")).toBeInTheDocument();
    expect(within(a).queryByLabelText("Solo capo")).toBeNull();
    fireEvent.click(within(a).getByRole("button", { name: "Vista capo" }));
    expect(within(a).getByLabelText("Solo capo")).toBeInTheDocument();
    changeFormControl(within(a).getByLabelText("Solo capo"), { target: { value: "prova" } });
    expect(stato.salva).not.toHaveBeenCalled();
    expect(stato.guard).toHaveBeenLastCalledWith(false);
  });
});

describe("Permessi e telefono", () => {
  it("Configurare rapportini negata lascia consultare i campi senza aprire una bozza", async () => {
    stato.azione = "deny";
    conModello({ campi: [campo()] });
    let pagina: StatoModulo | undefined;
    render(<ModuliCantiereConfig tipo="rapportino" onStato={s => { pagina = s; }} />);
    expect(screen.getByLabelText("Nome del modulo")).toBeDisabled();
    expect(screen.getByLabelText("Nome del campo 1")).toBeDisabled();
    expect(screen.queryByLabelText("Unità di misura nuova")).toBeNull();
    expect(screen.queryByRole("button", { name: /Duplica/ })).toBeNull();
    expect(pagina!.guida?.()).toBeNull();
    expect(pagina!.modificato).toBe(false);
    await expect(pagina!.salva()).resolves.toBe(false);
    expect(stato.salva).not.toHaveBeenCalled();
  });

  it("Configurare rapportini consentita permette di cambiare il nome e salvare dalla pagina", async () => {
    stato.azione = "allow";
    conModello({});
    let pagina: StatoModulo | undefined;
    render(<ModuliCantiereConfig tipo="rapportino" onStato={s => { pagina = s; }} />);
    changeFormControl(screen.getByLabelText("Nome del modulo"), { target: { value: "Infissi" } });
    expect(pagina!.modificato).toBe(true);
    await act(async () => { expect(await pagina!.salva()).toBe(true); });
    expect(salvato()).toMatchObject({ id: "m1", nome: "Infissi" });
  });

  it("Configurare rapportini consentita non sostituisce il permesso di modifica degli ordini", () => {
    stato.azione = "allow";
    stato.puoModificare = false;
    render(<ModuliCantiereConfig tipo="rapportino" />);
    expect(screen.getByLabelText("Nome del modulo")).toBeDisabled();
  });

  it.each(["company_admin", "super_admin"])("mantiene la modifica per %s", role => {
    stato.role = role;
    stato.puoModificare = false;
    stato.azione = "deny";
    render(<ModuliCantiereConfig tipo="rapportino" />);
    expect(screen.getByLabelText("Nome del modulo")).toBeEnabled();
  });

  it("senza permesso è tutto in sola lettura", () => {
    stato.puoModificare = false;
    conModello({ campi: [campo()] });
    render(<ModuliCantiereConfig tipo="rapportino" />);
    expect(screen.getByRole("switch", { name: "Mezzi e attrezzi" })).toBeDisabled();
    expect(screen.getByLabelText("Nome del campo 1")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Salva" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Aggiungi un campo" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Parti dal modello/ })).toBeNull();
  });
  it("da telefono la sezione non c'è", () => {
    stato.mobile = true;
    const { container } = render(<ModuliCantiereConfig tipo="rapportino" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("Verbali", () => {
  const verbale = (p = {}) => ({ id: "v1", tipo: "verbale", nome: "Serramenti", attivo: true, predefinito: true, schema: { ...SCHEMA_COME_OGGI, voci: ["Vetri integri"], campi: [] as CampoModulo[], dal_cantiere: false }, ...p });
  it("crea un modello da uno pronto, senza salvarlo finché non si conferma", async () => {
    render(<ModuliCantiereConfig tipo="verbale" />);
    fireEvent.click(screen.getByRole("button", { name: "Nuovo verbale da Collaudo fotovoltaico" }));
    expect(screen.getByLabelText("Nome del modello")).toHaveValue("Collaudo fotovoltaico");
    expect(screen.getByLabelText("Voce 1")).toHaveValue("Moduli e fissaggi");
    expect(stato.salva).not.toHaveBeenCalled();
    salva();
    await waitFor(() => expect(stato.salva).toHaveBeenCalled());
    expect(salvato()).toMatchObject({ id: null, tipo: "verbale", nome: "Collaudo fotovoltaico" });
    expect(salvato().schema.dal_cantiere).toBe(true);
  });
  it("Configurare rapportini negata permette di aprire un verbale solo in lettura", () => {
    stato.azione = "deny";
    stato.verbale = [verbale()];
    render(<ModuliCantiereConfig tipo="verbale" />);
    fireEvent.click(screen.getByRole("button", { name: "Apri il modello Serramenti" }));
    expect(screen.getByLabelText("Voce 1")).toHaveValue("Vetri integri");
    expect(screen.getByLabelText("Voce 1")).toBeDisabled();
    expect(screen.getByLabelText("Nome del modello")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Aggiungi una voce" })).toBeNull();
  });
  it("modifica voci e permesso dal cantiere di un modello esistente", async () => {
    stato.verbale = [verbale()];
    render(<ModuliCantiereConfig tipo="verbale" />);
    fireEvent.click(screen.getByRole("button", { name: "Apri il modello Serramenti" }));
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi una voce" }));
    changeFormControl(screen.getByLabelText("Voce 2"), { target: { value: "Maniglie" } });
    fireEvent.click(screen.getByRole("switch", { name: "Compilabile dal capo in cantiere" }));
    salva();
    await waitFor(() => expect(stato.salva).toHaveBeenCalled());
    expect(salvato().id).toBe("v1");
    expect(salvato().schema.voci).toEqual(["Vetri integri", "Maniglie"]);
    expect(salvato().schema.dal_cantiere).toBe(true);
  });
  it("disattivare un modello lo salva spento", async () => {
    stato.verbale = [verbale()];
    render(<ModuliCantiereConfig tipo="verbale" />);
    fireEvent.click(screen.getByRole("button", { name: "Apri il modello Serramenti" }));
    fireEvent.click(screen.getByRole("switch", { name: "Modello attivo" }));
    salva();
    await waitFor(() => expect(stato.salva).toHaveBeenCalled());
    expect(salvato().attivo).toBe(false);
  });
  it("nei campi del verbale chiede solo cosa serve al verbale, e per il cliente di partenza", async () => {
    stato.verbale = [verbale()];
    render(<ModuliCantiereConfig tipo="verbale" />);
    fireEvent.click(screen.getByRole("button", { name: "Apri il modello Serramenti" }));
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi un campo" }));
    expect(screen.queryByLabelText("Chi lo compila, campo 1")).toBeNull();
    expect(screen.queryByLabelText("Dove, campo 1")).toBeNull();
    expect(screen.getByLabelText("Nel PDF, campo 1")).toHaveValue("cliente");
  });
});

describe("Più moduli per azienda", () => {
  it("con un modulo solo la pagina è quella di prima, e lo dice", () => {
    conModello({});
    render(<ModuliCantiereConfig tipo="rapportino" />);
    expect(screen.getByRole("list", { name: "Moduli del rapportino" })).toBeInTheDocument();
    expect(screen.getByText("Con un modulo solo vale sempre quello. Aggiungine un altro se lavori su settori diversi, poi dì a cosa serve.")).toBeInTheDocument();
    expect(screen.getByLabelText("Nome del modulo")).toHaveValue("Rapportino");
    expect(screen.getByText("Predefinito")).toBeInTheDocument();
  });
  it("senza nessun modulo l'elenco non c'è: si parte da una bozza", () => {
    render(<ModuliCantiereConfig tipo="rapportino" />);
    expect(screen.queryByRole("list", { name: "Moduli del rapportino" })).toBeNull();
    expect(screen.getByLabelText("Nome del modulo")).toHaveValue("Rapportino");
  });
  it("un modulo nuovo da un modello pronto nasce accanto a quelli che ci sono", async () => {
    conModello({});
    render(<ModuliCantiereConfig tipo="rapportino" />);
    fireEvent.click(screen.getByRole("button", { name: "Nuovo modulo da Serramenti e infissi" }));
    expect(screen.getByLabelText("Nome del modulo")).toHaveValue("Serramenti e infissi");
    expect(screen.getByText("Modulo nuovo, non ancora salvato.")).toBeInTheDocument();
    salva();
    await waitFor(() => expect(stato.salva).toHaveBeenCalled());
    // id null: è un modulo in più, non la modifica di quello che c'era.
    expect(salvato()).toMatchObject({ id: null, tipo: "rapportino", nome: "Serramenti e infissi" });
  });
  it("duplicare un modulo copia lo schema e lascia il nome riconoscibile", async () => {
    conModello({ campi: [campo()] });
    render(<ModuliCantiereConfig tipo="rapportino" />);
    fireEvent.click(screen.getByRole("button", { name: "Duplica Rapportino" }));
    expect(screen.getByLabelText("Nome del modulo")).toHaveValue("Rapportino (copia)");
    salva();
    await waitFor(() => expect(stato.salva).toHaveBeenCalled());
    expect(salvato().id).toBeNull();
    expect(salvato().schema.campi[0]).toMatchObject({ chiave: "pezzi" });
  });
  it("si apre il modulo che si vuole, e il predefinito si sposta con un clic", () => {
    stato.rapportino = [modulo({ id: "m1", nome: "Edile", predefinito: true }), modulo({ id: "m2", nome: "Serramenti" })];
    render(<ModuliCantiereConfig tipo="rapportino" />);
    expect(screen.getByLabelText("Nome del modulo")).toHaveValue("Edile");
    expect(screen.queryByRole("button", { name: "Rendi predefinito Edile" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Apri il modello Serramenti" }));
    expect(screen.getByLabelText("Nome del modulo")).toHaveValue("Serramenti");
    fireEvent.click(screen.getByRole("button", { name: "Rendi predefinito Serramenti" }));
    expect(stato.predefinito).toHaveBeenCalledWith("m2", expect.anything());
  });
  it("un modulo non assegnato e non predefinito lo dice", () => {
    stato.rapportino = [modulo({ id: "m1", nome: "Edile", predefinito: true }), modulo({ id: "m2", nome: "Serramenti" })];
    render(<ModuliCantiereConfig tipo="rapportino" />);
    expect(screen.getByText("non assegnato: non si usa da nessuna parte")).toBeInTheDocument();
  });
  it("senza permesso non si crea, non si duplica e non si sposta il predefinito", () => {
    stato.puoModificare = false;
    stato.rapportino = [modulo({ id: "m1", nome: "Edile", predefinito: true }), modulo({ id: "m2", nome: "Serramenti" })];
    render(<ModuliCantiereConfig tipo="rapportino" />);
    expect(screen.queryByRole("button", { name: /Nuovo modulo da/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Duplica/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Rendi predefinito/ })).toBeNull();
  });
});

describe("Quando si usa questo modulo", () => {
  const apri = () => {
    stato.rapportino = [modulo({ id: "m1", nome: "Edile", predefinito: true }), modulo({ id: "m2", nome: "Serramenti" })];
    render(<ModuliCantiereConfig tipo="rapportino" />);
    fireEvent.click(screen.getByRole("button", { name: "Apri il modello Serramenti" }));
    return screen.getByRole("region", { name: "Quando si usa questo modulo" });
  };
  it("assegna per tipo di commessa", () => {
    const r = apri();
    changeFormControl(within(r).getByLabelText("Assegna per"), { target: { value: "tipo_commessa" } });
    changeFormControl(within(r).getByLabelText("Quale tipo di commessa"), { target: { value: "appaltatore_lavoro" } });
    fireEvent.click(within(r).getByRole("button", { name: "Assegna" }));
    expect(stato.assegna).toHaveBeenCalledWith({ moduloId: "m2", criterio: "tipo_commessa", valore: "appaltatore_lavoro" }, expect.anything());
  });
  it("assegna per lavorazione, e senza valore non chiama il server", async () => {
    const { toast } = await import("sonner");
    const r = apri();
    changeFormControl(within(r).getByLabelText("Assegna per"), { target: { value: "lavorazione" } });
    fireEvent.click(within(r).getByRole("button", { name: "Assegna" }));
    expect(stato.assegna).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
    changeFormControl(within(r).getByLabelText("Quale lavorazione"), { target: { value: " serramenti " } });
    fireEvent.click(within(r).getByRole("button", { name: "Assegna" }));
    expect(stato.assegna).toHaveBeenCalledWith({ moduloId: "m2", criterio: "lavorazione", valore: "serramenti" }, expect.anything());
  });
  it("mostra le assegnazioni del modulo aperto col nome del committente, e le toglie", () => {
    stato.clienti = [{ id: "c9", business_name: "Techbau", first_name: null, last_name: null }];
    stato.assegnazioni = [
      { id: "a1", modulo_id: "m2", tipo: "rapportino", criterio: "committente", valore: "c9" },
      { id: "a2", modulo_id: "m1", tipo: "rapportino", criterio: "lavorazione", valore: "facciata" },
    ];
    const r = apri();
    expect(within(r).getByText("Committente: Techbau")).toBeInTheDocument();
    expect(within(r).queryByText("Lavorazione: facciata")).toBeNull();
    fireEvent.click(within(r).getByRole("button", { name: "Togli l’assegnazione Committente: Techbau" }));
    expect(stato.togliAssegnazione).toHaveBeenCalledWith("a1", expect.anything());
  });
  it("dice quale regola vince", () => {
    expect(within(apri()).getByText(/Vince la regola più precisa/)).toBeInTheDocument();
  });
});

it("nelle impostazioni integrate il telefono può provare un modello senza salvarlo", () => {
  stato.mobile = true;
  render(<ModuliCantiereConfig tipo="rapportino" onStato={vi.fn()} />);
  expect(screen.getByText("Dati di esempio")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"In ufficio"}));
  expect(screen.getByText(/Operatore di esempio/)).toBeInTheDocument();
  expect(stato.salva).not.toHaveBeenCalled();
});

it("riordina le voci del verbale senza perdere le precedenti e prepara un unico salvataggio", async () => {
  stato.verbale = [modulo({id:"v1",tipo:"verbale", nome:"Consegna",schema:{...SCHEMA_COME_OGGI,voci:["Vetri","Maniglie"]}})];
  let prepara: (()=>unknown) | undefined;
  render(<ModuliCantiereConfig tipo="verbale" onStato={s=>{prepara=s.prepara;}} />);
  fireEvent.click(screen.getByRole("button",{name:"Apri il modello Consegna"}));
  expect(screen.getByRole("button",{name:"Sposta su la voce 1"})).toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:"Sposta su la voce 2"}));
  expect(screen.getByLabelText("Voce 1")).toHaveValue("Maniglie");
  await waitFor(()=>expect(prepara?.()).toMatchObject({id:"v1",tipo:"verbale",schema:{voci:["Maniglie","Vetri"]}}));
  expect(stato.salva).not.toHaveBeenCalled();
});

it("aggiorna l’anteprima laterale sulla bozza e conserva la vista senza salvare", () => {
  render(<ModuliCantiereConfig tipo="rapportino" onStato={vi.fn()} />);
  const lato = within(screen.getByRole("complementary", { name: "Anteprima" }));
  expect(lato.getByText("Collante · 3 sacchi")).toBeVisible();
  fireEvent.click(lato.getByRole("button", { name: "In ufficio" }));
  const materiali = screen.getByRole("switch", { name: "Materiali" });
  fireEvent.click(materiali);
  expect(lato.queryByText("Collante · 3 sacchi")).toBeNull();
  expect(lato.getByRole("button", { name: "In ufficio" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(materiali);
  expect(lato.getByText("Collante · 3 sacchi")).toBeVisible();
  expect(stato.salva).not.toHaveBeenCalled();
});

it("confronta il modulo precedente con la bozza e prova le ore senza scrivere", () => {
  render(<ModuliCantiereConfig tipo="rapportino" onStato={vi.fn()} />);
  const lato = within(screen.getByRole("complementary", { name: "Anteprima" }));
  fireEvent.change(lato.getByLabelText("Ore di prova"), {target:{value:"6.5"}});
  fireEvent.change(lato.getByLabelText("Lavori di prova"), {target:{value:"Posa telai"}});
  fireEvent.click(screen.getByRole("switch", {name:"Materiali"}));
  fireEvent.click(lato.getByRole("button", {name:"Prima"}));
  expect(lato.getByText("Collante · 3 sacchi")).toBeVisible();
  fireEvent.click(lato.getByRole("button", {name:"Bozza"}));
  expect(lato.queryByText("Collante · 3 sacchi")).toBeNull();
  fireEvent.click(lato.getByRole("button", {name:"In ufficio"}));
  expect(lato.getByText("6.5")).toBeVisible();
  expect(lato.getByText("Posa telai")).toBeVisible();
  fireEvent.click(lato.getByRole("button", {name:"Ripristina esempio"}));
  expect(lato.getByText("8")).toBeVisible();
  expect(lato.queryByText("Collante · 3 sacchi")).toBeNull();
  expect(stato.salva).not.toHaveBeenCalled();
});

it("trascina i campi della bozza mantenendo gli archiviati e segnala il campo attivo", () => {
  conModello({campi:[campo(),campo({chiave:"metri",etichetta:"Metri"}),campo({chiave:"old",archiviato:true})]});
  let prepara: (()=>unknown) | undefined;
  render(<ModuliCantiereConfig tipo="rapportino" onStato={s=>{prepara=s.prepara;}} />);
  const maniglie = screen.getAllByTitle("Trascina per spostare il campo");
  fireEvent.dragStart(maniglie[0], {dataTransfer:{setData:vi.fn()}});
  fireEvent.dragOver(maniglie[1]);
  fireEvent.drop(maniglie[1]);
  expect(screen.getByLabelText("Nome del campo 1")).toHaveValue("Metri");
  expect(prepara?.()).toMatchObject({schema:{campi:[{chiave:"metri"},{chiave:"pezzi"},{chiave:"old",archiviato:true}]}});
  expect(screen.getByRole("complementary",{name:"Anteprima"}).querySelector('[data-evidenza="true"]')).toHaveTextContent("Pezzi posati");
  expect(stato.salva).not.toHaveBeenCalled();
});

it("la guida prepara il modello aperto e rifiuta una bozza superata", () => {
  conModello({ campi: [campo()] });
  const ricevi = vi.fn<(stato: StatoModulo) => void>();
  render(<ModuliCantiereConfig tipo="rapportino" onStato={ricevi} />);
  const statoOra = () => ricevi.mock.calls.at(-1)![0];
  const prima = statoOra().guida!()!;
  const campi = [...prima.schema.campi, campo({chiave:"note",etichetta:"Note aggiuntive",tipo:"text"})];
  act(() => { expect(prima.aggiorna({...prima.schema, campi})).toBe(true); });
  expect(statoOra().prepara()?.schema.campi).toEqual(campi);
  expect(prima.aggiorna(prima.schema)).toBe(false);
  expect(stato.salva).not.toHaveBeenCalled();
});
