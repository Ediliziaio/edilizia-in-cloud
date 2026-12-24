import { afterEach, describe, expect, it, vi } from "vitest";

/** Vale per tutta la vita della pagina: ogni prova apre una pagina nuova. */
const apriPagina = () => { vi.resetModules(); return import("@/lib/aperturaPagina"); };
const ORA = 3_600_000;

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("l'ora del server", () => {
  it("finché il server non la dice non si sa niente, e si rilegge", async () => {
    const { aperturaSulServer, fermoDaPrima } = await apriPagina();
    expect(aperturaSulServer()).toBeNull();
    expect(fermoDaPrima("2020-01-01T00:00:00Z", aperturaSulServer())).toBe(false);
  });

  it("con l'orologio del computer avanti di un'ora, una modifica di adesso non sembra vecchia", async () => {
    const { APERTURA_PAGINA_MS, aperturaSulServer, fermoDaPrima, segnaOraServer } = await apriPagina();
    const adessoSulServer = Date.now() - ORA;
    segnaOraServer(new Date(adessoSulServer).toUTCString());
    const modifica = new Date(adessoSulServer).toISOString();
    expect(fermoDaPrima(modifica, APERTURA_PAGINA_MS)).toBe(true); // com'era prima: sbagliato
    expect(fermoDaPrima(modifica, aperturaSulServer())).toBe(false);
    expect(fermoDaPrima(new Date(adessoSulServer - 24 * ORA).toISOString(), aperturaSulServer())).toBe(true);
  });

  it("non è mai dopo l'apertura vera, nemmeno se la risposta arriva tardi", async () => {
    vi.spyOn(performance, "now").mockReturnValue(8_000);
    const { aperturaSulServer, segnaOraServer } = await apriPagina();
    segnaOraServer("Thu, 24 Dec 2026 08:52:09 GMT");
    expect(aperturaSulServer()).toBe(Date.parse("2026-12-24T08:52:01Z"));
    vi.restoreAllMocks();
  });

  it("vale la prima risposta che si legge", async () => {
    const { aperturaSulServer, segnaOraServer } = await apriPagina();
    segnaOraServer(null);
    segnaOraServer("ieri");
    expect(aperturaSulServer()).toBeNull();
    segnaOraServer("Thu, 24 Dec 2026 08:52:09 GMT");
    const prima = aperturaSulServer();
    expect(prima).not.toBeNull();
    segnaOraServer("Thu, 24 Dec 2026 10:52:09 GMT");
    expect(aperturaSulServer()).toBe(prima);
  });
});

describe("chi la legge", () => {
  const apriConRisposta = async (risposta: () => Response) => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://prova.test");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "chiave-di-prova");
    vi.stubGlobal("fetch", vi.fn(async () => risposta()));
    const { aperturaSulServer } = await apriPagina();
    const { supabase } = await import("@/integrations/supabase/client");
    return { aperturaSulServer, supabase };
  };
  const conData = (corpo: string, status = 200) => () =>
    new Response(corpo, { status, headers: { date: new Date().toUTCString(), "content-type": "application/json" } });

  it("il client, da ogni risposta del database", async () => {
    const { aperturaSulServer, supabase } = await apriConRisposta(conData("[]"));
    await supabase.from("orders").select("id");
    expect(aperturaSulServer()).not.toBeNull();
  });

  it("anche se la risposta è un errore", async () => {
    const { aperturaSulServer, supabase } = await apriConRisposta(conData('{"code":"42501","message":"permission denied"}', 403));
    const { error } = await supabase.from("orders").select("id");
    expect(error).not.toBeNull();
    expect(aperturaSulServer()).not.toBeNull();
  });

  it("non da un file: il browser può averlo tenuto da parte, con l'ora di allora", async () => {
    const { aperturaSulServer, supabase } = await apriConRisposta(conData("{}"));
    await supabase.storage.from("allegati").download("foto.jpg");
    expect(fetch).toHaveBeenCalled();
    expect(aperturaSulServer()).toBeNull();
  });
});
