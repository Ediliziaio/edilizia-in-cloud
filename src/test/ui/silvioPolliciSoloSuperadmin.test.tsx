import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { SilvioRatingButtons } from "@/components/silvio/SilvioRatingButtons";

const auth = vi.hoisted(() => ({ role: "company_admin" }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));
afterEach(cleanup);

const monta = () => render(
  <QueryClientProvider client={new QueryClient()}><SilvioRatingButtons messageId="m1" /></QueryClientProvider>,
);

it("agli utenti dell'azienda i pollici non compaiono (il database li rifiuta)", () => {
  auth.role = "company_admin";
  monta();
  expect(screen.queryByRole("button")).toBeNull();
});

it("il superadmin li vede", () => {
  auth.role = "super_admin";
  monta();
  expect(screen.getAllByRole("button")).toHaveLength(2);
});
