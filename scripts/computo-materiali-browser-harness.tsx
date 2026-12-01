/** Local synthetic UI fixture, served only by qa-computo-materiali-browser.mjs. */
import React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import GeneraMaterialiDialog from "../src/components/orders/materiali/GeneraMaterialiDialog";
// @ts-expect-error Virtual module exists only inside the isolated QA runner.
import { fixtureState } from "computo-materiali-qa-stubs";
import "../src/index.css";
const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false }, mutations: { retry: false } } });
Object.defineProperty(window, "__computoQA", { value: fixtureState });
Object.defineProperty(window, "__computoQAClient", { value: client });
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={client}>
  <main>Collaudo locale computo: dati sintetici, nessun account reale.</main>
  <GeneraMaterialiDialog orderId="ordine-qa" open onOpenChange={() => {}} />
  <Toaster />
</QueryClientProvider>);
