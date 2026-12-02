"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { cn } from "@/lib/utils";
import { createDictationController, type DictationState, type Recognition } from "@/lib/voice/dictation";

type SpeechWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
export function VoiceDictationButton({ onTranscript, onLiveTranscript, onStateChange, className, label = "Dicter", stopLabel = "Terminer", autoStart = false, autoStopAfterPause = false, large = false, disabled = false }: {
  onTranscript: (transcript: string) => void;
  onLiveTranscript?: (transcript: string) => void;
  onStateChange?: (state: DictationState) => void;
  className?: string; label?: string; stopLabel?: string; autoStart?: boolean; autoStopAfterPause?: boolean; large?: boolean; disabled?: boolean;
}) {
  const callbacks = useRef({ onTranscript, onLiveTranscript, onStateChange });
  callbacks.current = { onTranscript, onLiveTranscript, onStateChange };
  const controller = useRef<ReturnType<typeof createDictationController> | null>(null);
  const [state, setState] = useState<DictationState>("idle");
  const [message, setMessage] = useState("");
  useEffect(() => {
    const speech = window as SpeechWindow;
    const session = createDictationController({
      create: () => { const Constructor = speech.SpeechRecognition || speech.webkitSpeechRecognition; return Constructor ? new Constructor() : null; },
      state: (next, text) => { setState(next); setMessage(text); callbacks.current.onStateChange?.(next); },
      live: text => callbacks.current.onLiveTranscript?.(text),
      complete: text => callbacks.current.onTranscript(text),
      silenceMs: autoStopAfterPause ? 2000 : undefined,
    });
    controller.current = session;
    if (autoStart && !disabled) session.start();
    return () => { session.dispose(); controller.current = null; };
  }, [autoStart, autoStopAfterPause, disabled]);
  const listening = state === "listening";
  return <div className={cn("flex flex-col items-stretch gap-2", className)}>
    <button type="button" aria-pressed={listening} disabled={disabled || state === "starting" || state === "transcribing"} onClick={() => listening ? controller.current?.stop() : controller.current?.start()} className={cn("inline-flex min-h-11 items-center justify-center gap-3 rounded-2xl border font-bold transition disabled:opacity-60", large ? "min-h-16 px-6 text-base" : "px-3 py-2 text-xs", listening ? "border-red-700 bg-red-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200")}>
      {listening ? <Square className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
      {listening ? stopLabel : state === "starting" ? "Autorisation…" : state === "transcribing" ? "Transcription…" : state === "error" ? "Réessayer le micro" : label}
    </button>
    {message ? <p role={state === "error" ? "alert" : "status"} className={cn("text-center text-xs", state === "error" ? "text-red-600 dark:text-red-300" : "text-slate-500 dark:text-slate-400")}>{message}</p> : null}
  </div>;
}
