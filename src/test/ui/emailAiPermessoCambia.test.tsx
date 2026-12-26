// Se il permesso cambia a pagina aperta, il numero degli hook deve restare lo stesso: altrimenti la pagina va in errore.
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

const stato = vi.hoisted(() => ({ puo: false, avvisa: (_v: boolean): void => undefined }));
vi.mock("@/hooks/useEmailRulesAccess", () => ({ useEmailRulesAccess: () => ({}) }));
vi.mock("@/hooks/useNativeEmailAction", async () => {
  const { useState } = await import("react");
  return { useNativeEmailAction: () => { const [puo, set] = useState(stato.puo); stato.avvisa = set; return puo; } };
});
vi.mock("@/components/email-ai/EmailLearningDashboard", () => ({ EmailLearningDashboard: (): null => null }));
vi.mock("@/components/email-ai/EmailRulesSettings", () => ({ EmailRulesSettings: (): null => null }));
vi.mock("@/components/email-ai/BonificaPanel", () => ({ BonificaPanel: (): null => null }));
vi.mock("@/components/email-ai/DigestCard", () => ({ DigestCard: () => <p>Giornata aperta</p> }));
vi.mock("@/components/email-ai/DeliverabilityPanel", () => ({ DeliverabilityPanel: (): null => null }));
vi.mock("@/components/email-ai/SequenzeManager", () => ({ SequenzeManager: (): null => null }));
vi.mock("@/components/silvio/SilvioHub", () => ({ SilvioHub: (): null => null }));
vi.mock("@/components/email-ai/EmailPipelineStatus", () => ({ EmailPipelineStatus: (): null => null }));

import EmailAiSettingsPage from "@/pages/azienda/email/EmailAiSettingsPage";

afterEach(cleanup);

it.each([[false, true], [true, false]])("il permesso passa da %s a %s senza mandare in errore la pagina", (prima, dopo) => {
  stato.puo = prima;
  render(<MemoryRouter><EmailAiSettingsPage /></MemoryRouter>);
  act(() => stato.avvisa(dopo));
  if (dopo) expect(screen.getByText("Giornata aperta")).toBeTruthy();
  else expect(screen.getByRole("status").textContent).toContain("Non hai il permesso");
});
