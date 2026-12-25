"use client";

import type React from "react";
import { useState, useRef } from "react";
import { Mic, ArrowUp, Loader2, Square, Paperclip } from "lucide-react";
import { SilvioAvatar } from "@/components/silvio/SilvioAvatar";
import { SilvioVivo } from "@/components/silvio/SilvioVivo";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * AIAssistantInterface — la pagina di Silvio quando nessuna conversazione è aperta: saluto,
 * campo per scrivere ed esempi. Gli esempi li passa la pagina; sceglierne uno riempie il campo controllato.
 */
export function AIAssistantInterface({
  onSend,
  disabled = false,
  userName,
  onAttach,
  value,
  onValueChange,
  esempi,
}: {
  onSend: (message: string) => void;
  disabled?: boolean;
  userName?: string;
  /** Graffetta nella barra: senza, una chat nuova non poteva partire da un contratto o da una foto. */
  onAttach?: () => void;
  /** Permette alle azioni della pagina di usare la descrizione già digitata. */
  value?: string;
  onValueChange?: (value: string) => void;
  esempi?: React.ReactNode;
}) {
  const tr = useT();
  const [localValue, setLocalValue] = useState("");
  const inputValue = value ?? localValue;
  const setInputValue = (next: string | ((previous: string) => string)) => {
    const updated = typeof next === "function" ? next(inputValue) : next;
    if (value === undefined) setLocalValue(updated);
    onValueChange?.(updated);
  };
  const isMobile = useIsMobile();
  const inputRef = useRef<HTMLInputElement>(null);
  const voice = useVoiceInput((t) => setInputValue((p) => (p ? `${p} ${t}` : t)));
  // Autofocus solo da md in su: su mobile apriva la tastiera (mezzo schermo)
  // a ogni ingresso nella pagina, coprendo i suggerimenti.
  const [autoFocusDesktop] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches,
  );

  const send = (text: string) => {
    const t = text.trim();
    if (!t || disabled) return;
    onSend(t);
    // In modalità controllata il chiamante conserva il testo finché l'ingresso è accettato.
    if (value === undefined) setInputValue("");
  };

  return (
    <div className="w-full max-w-2xl mx-auto flex flex-col items-center px-4 max-sm:px-0">
      {/* Logo Silvio */}
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.4, ease: "easeOut" }}
        className="mb-3 sm:mb-5"
      >
        <span className="silvio-stacco block max-md:hidden"><SilvioVivo altezza={64} benvenuto="saluto" title="Silvio AI" /></span>
        <SilvioAvatar size={64} className="md:hidden" />
      </motion.div>

      <motion.div
        initial={false}
        className="mb-4 sm:mb-6 text-center"
      >
        <h1 className="text-xl sm:text-2xl md:text-[28px] leading-tight font-bold text-slate-800 sm:mb-1.5">
          {userName ? tr("A cosa stai pensando, {nome}?", { nome: userName }) : tr("A cosa stai pensando?")}
        </h1>
        {/* Mobile: la domanda sopra basta, la spiegazione no. */}
        <p className="hidden sm:block text-slate-500 text-sm md:text-[15px]">
          {(() => {
            const [prima, dopo = ""] = tr("Chiedi a {nome} di cantieri, finanza, clienti e molto altro.", { nome: "Silvio" }).split("Silvio");
            return <>{prima}<span className="font-medium text-slate-800">Silvio</span>{dopo}</>;
          })()}
        </p>
      </motion.div>

      {/* Input pill */}
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1 }}
        // Mobile: barra più bassa (≈40px) e icone più piccole; prima superava i 56px.
        className="w-full flex items-center gap-2 bg-white border border-slate-300 rounded-xl pl-4 pr-2 py-1.5 focus-within:border-blue-600 focus-within:ring-1 focus-within:ring-blue-600 max-sm:gap-1 max-sm:py-1 max-sm:pl-4 max-sm:pr-1"
      >
        <input
          ref={inputRef}
          autoFocus={autoFocusDesktop}
          type="text"
          // Mobile: il testo lungo si troncava in «Fai una domanda a Si».
          placeholder={isMobile ? tr("Chiedi a Silvio…") : tr("Fai una domanda a Silvio…")}
          value={inputValue}
          disabled={disabled}
          enterKeyHint="send"
          onChange={(e) => setInputValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(inputValue);
            }
          }}
          className="flex-1 min-w-0 bg-transparent text-slate-700 text-base md:text-[15px] outline-none placeholder:text-slate-400 disabled:opacity-60"
        />
        {onAttach && (
          <button
            type="button"
            onClick={onAttach}
            disabled={disabled}
            className="tap-compact p-2 rounded-full text-slate-400 transition-colors hover:text-slate-600 max-sm:p-2.5"
            aria-label={tr("Allega un documento o una foto")}
            title={tr("Allega contratto, bolla, fattura o foto")}
          >
            <Paperclip className="w-5 h-5 max-sm:h-4 max-sm:w-4" />
          </button>
        )}
        <button
          type="button"
          onClick={voice.toggle}
          disabled={disabled || voice.transcribing}
          className={cn(
            "tap-compact p-2 rounded-full transition-colors max-sm:p-2.5",
            voice.recording ? "text-rose-500 bg-rose-50 animate-pulse" : "text-slate-400 hover:text-slate-600",
          )}
          aria-label={voice.recording ? tr("Ferma registrazione") : tr("Detta con la voce")}
          title={voice.recording ? tr("Ferma e trascrivi") : tr("Detta con la voce")}
        >
          {voice.transcribing ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : voice.recording ? (
            <Square className="w-4 h-4 fill-current" />
          ) : (
            <Mic className="w-5 h-5 max-sm:h-4 max-sm:w-4" />
          )}
        </button>
        <button
          type="button"
          onClick={() => send(inputValue)}
          disabled={!inputValue.trim() || disabled}
          className={cn(
            "tap-compact w-9 h-9 flex items-center justify-center rounded-full transition-colors shrink-0 max-sm:h-8 max-sm:w-8",
            inputValue.trim() && !disabled
              ? "bg-orange-500 text-white hover:bg-orange-600"
              : "bg-slate-100 text-slate-400 cursor-not-allowed",
          )}
          aria-label={tr("Invia")}
        >
          <ArrowUp className="w-4 h-4" />
        </button>
      </motion.div>

      {esempi && <div className="mt-4 w-full md:mt-5">{esempi}</div>}
    </div>
  );
}

export default AIAssistantInterface;
