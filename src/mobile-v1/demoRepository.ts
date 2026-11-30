import { get, set, update, clear, createStore } from "idb-keyval";
import {
  applyCommand,
  type Workspace,
  type Repository,
  type Command,
  type Actor,
} from "./model";
import { createSeed } from "./seed";

const store = createStore("eic-mobile-v1", "workspace");
const KEY = "workspace-v1";
let failNext = false;
export const simulateFailure = () => {
  failNext = true;
  try {
    sessionStorage.setItem("eic-mobile-v1-fail-next", "1");
  } catch {
    /* In-memory fallback. */
  }
};
export function createDemoRepository(): Repository {
  const channel =
    typeof BroadcastChannel !== "undefined"
      ? new BroadcastChannel("eic-mobile-v1")
      : null;
  const listeners = new Set<() => void>();
  channel?.addEventListener("message", () => listeners.forEach((l) => l()));
  let chain: Promise<unknown> = Promise.resolve();
  async function locked<T>(work: () => Promise<T>): Promise<T> {
    if (navigator.locks)
      return navigator.locks.request("eic-mobile-v1-write", work);
    const next = chain.then(work, work);
    chain = next.catch(() => {});
    return next;
  }
  const read = async () =>
    locked(async () => {
      let data = await get<Workspace>(KEY, store);
      if (!data) {
        await update<Workspace>(
          KEY,
          (current) => {
            data = current ?? createSeed();
            return data;
          },
          store,
        );
      }
      return data;
    });
  return {
    mode: "demo",
    read,
    execute: async (command: Command, actor: Actor) =>
      locked(async () => {
        if (!navigator.onLine)
          throw new Error(
            "Sei senza connessione. La bozza resta sul telefono: riprova quando torna la rete.",
          );
        let simulated = failNext;
        try {
          simulated =
            simulated ||
            sessionStorage.getItem("eic-mobile-v1-fail-next") === "1";
          sessionStorage.removeItem("eic-mobile-v1-fail-next");
        } catch {
          /* In-memory fallback. */
        }
        if (simulated) {
          failNext = false;
          throw new Error(
            "Invio di prova fallito. La bozza è conservata: tocca Riprova.",
          );
        }
        // One readwrite transaction serializes tabs even without Web Locks.
        // The reducer runs synchronously inside the transaction; no partial write on error.
        let data!: Workspace;
        await update<Workspace>(
          KEY,
          (before) => {
            data = applyCommand(before ?? createSeed(), command, actor);
            return data;
          },
          store,
        );
        channel?.postMessage({ revision: data.revision });
        return data;
      }),
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}
export async function resetDemo() {
  await clear(store);
  await set(KEY, createSeed(), store);
  const channel = new BroadcastChannel("eic-mobile-v1");
  channel.postMessage({ reset: true });
  channel.close();
}
const fallbackTabId = crypto.randomUUID();
function draftTabId() {
  try {
    const existing = sessionStorage.getItem("eic-mobile-v1-draft-tab");
    if (existing) return existing;
    sessionStorage.setItem("eic-mobile-v1-draft-tab", fallbackTabId);
  } catch {
    /* The in-memory identity still separates editors across tabs. */
  }
  return fallbackTabId;
}
export const draftKey = (actor: Actor, kind: string, context: string) =>
  `demo-mobile-v1:${draftTabId()}:${actor.role}:${kind}:${context}`;
export async function readDraft(key: string) {
  return get<Record<string, unknown>>("draft:" + key, store);
}
export async function writeDraft(key: string, value: unknown) {
  return set("draft:" + key, value, store);
}
