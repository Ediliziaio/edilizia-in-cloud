import { createContext } from "react";
const auth = {
  user: { id: "demo", email: "demo@esempio.it" }, role: "accountant", isLoading: false, multiCompanyAccesses: [0, 1, 2, 3, 4].map((i) => ({ company_id: `az-${i}`, access_role: "accountant" })) as unknown[],
  // Serve solo alla cornice del gestionale: il menu del commercialista dentro l'azienda di un cliente.
  effectiveCompany: { id: "az-0", name: "Edil Nord Esempio Srl", onboarding_vertical_completed: true, billing_mode: "native", billing_mode_set_at: "2026-01-01" }, selectedMultiCompanyId: "az-0", userRoles: ["accountant"], refreshAuth: async () => {},
  signOut: async () => {},
  switchMultiCompany: async (id: string) => { sessionStorage.setItem("multi_company_selected", id); },
};
export const AuthContext = createContext(auth);
export const useAuth = () => auth;
export const useAuthSelector = <T,>(s: (a: typeof auth) => T) => s(auth);
export const useAuthUser = () => auth;
