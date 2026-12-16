import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@/index.css";
import { LocalDiagnosis } from "@/components/admin/company/LocalDiagnosis";
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={new QueryClient()}>
    <main className="mx-auto max-w-7xl p-6">
      <p className="text-sm text-muted-foreground">
        Superadmin / Aziende / Riepilogo
      </p>
      <h1 className="my-4 text-2xl font-bold">Demo Azienda 2 S.r.l.</h1>
      <LocalDiagnosis />
    </main>
  </QueryClientProvider>,
);
