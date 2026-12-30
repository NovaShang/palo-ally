import * as React from "react";

interface BrowserSpeechRecognitionAlternative {
  readonly transcript: string;
  readonly confidence: number;
}

interface BrowserSpeechRecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionResultList {
  readonly length: number;
  [index: number]: BrowserSpeechRecognitionResult;
}

interface BrowserSpeechRecognitionEvent {
  readonly resultIndex: number;
  readonly results: BrowserSpeechRecognitionResultList;
}

interface BrowserSpeechRecognitionErrorEvent {
  readonly error: string;
  readonly message?: string;
}

export interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((ev: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

export type VoiceErrorCode =
  | "permission"
  | "noSpeech"
  | "audioCapture"
  | "network"
  | "generic";

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function mapErrorCode(raw: string): VoiceErrorCode | null {
  switch (raw) {
    case "aborted":
      return null;
    case "not-allowed":
    case "service-not-allowed":
      return "permission";
    case "no-speech":
      return "noSpeech";
    case "audio-capture":
      return "audioCapture";
    case "network":
      return "network";
    default:
      return "generic";
  }
}

export interface UseVoiceInputOptions {
  lang: string;
  onFinalTranscript: (text: string) => void;
  disabled?: boolean;
}

export interface UseVoiceInputResult {
  supported: boolean;
  listening: boolean;
  interimText: string;
  error: VoiceErrorCode | null;
  start: () => void;
  stop: () => void;
  toggle: () => void;
  clearError: () => void;
}

/**
 * Wraps the browser Web Speech API (SpeechRecognition / webkitSpeechRecognition)
 * with continuous interim streaming, safe cleanup, and graceful fallback when unsupported.
 */
export function useVoiceInput({
  lang,
  onFinalTranscript,
  disabled = false,
}: UseVoiceInputOptions): UseVoiceInputResult {
  const [ctor, setCtor] = React.useState<SpeechRecognitionCtor | null>(() =>
    getSpeechRecognitionCtor(),
  );
  const [listening, setListening] = React.useState(false);
  const [interimText, setInterimText] = React.useState("");
  const [error, setError] = React.useState<VoiceErrorCode | null>(null);

  const recognitionRef = React.useRef<BrowserSpeechRecognition | null>(null);
  const onFinalRef = React.useRef(onFinalTranscript);
  onFinalRef.current = onFinalTranscript;
  const langRef = React.useRef(lang);
  langRef.current = lang;

  // Sync constructor if injected after initial module load (e.g. browser extensions/tests)
  React.useEffect(() => {
    setCtor(() => getSpeechRecognitionCtor());
  }, []);

  const stop = React.useCallback(() => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        // Ignore invalid state errors on already-stopped instances
      }
    }
    setListening(false);
    setInterimText("");
  }, []);

  const start = React.useCallback(() => {
    if (disabled) return;
    const Recognition = getSpeechRecognitionCtor();
    if (!Recognition) return;
    if (recognitionRef.current) return;

    setError(null);
    setInterimText("");

    try {
      const rec = new Recognition();
      rec.lang = langRef.current;
      rec.continuous = true;
      rec.interimResults = true;

      rec.onresult = (ev) => {
        let interim = "";
        let finalChunk = "";
        for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
          const result = ev.results[i];
          const text = result?.[0]?.transcript ?? "";
          if (!text) continue;
          if (result.isFinal) {
            finalChunk += text;
          } else {
            interim += text;
          }
        }
        setInterimText(interim.trim());
        const trimmedFinal = finalChunk.trim();
        if (trimmedFinal) {
          onFinalRef.current(trimmedFinal);
        }
      };

      rec.onerror = (ev) => {
        const mapped = mapErrorCode(ev.error);
        if (mapped) {
          setError(mapped);
        }
        if (ev.error !== "no-speech") {
          recognitionRef.current = null;
          setListening(false);
          setInterimText("");
        }
      };

      rec.onend = () => {
        recognitionRef.current = null;
        setListening(false);
        setInterimText("");
      };

      recognitionRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setInterimText("");
      setError("generic");
    }
  }, [disabled]);

  const toggle = React.useCallback(() => {
    if (listening) {
      stop();
    } else {
      start();
    }
  }, [listening, start, stop]);

  const clearError = React.useCallback(() => {
    setError(null);
  }, []);

  // Update active language cleanly
  React.useEffect(() => {
    if (recognitionRef.current) {
      recognitionRef.current.lang = lang;
    }
  }, [lang]);

  // Stop cleanly if disabled while listening
  React.useEffect(() => {
    if (disabled && recognitionRef.current) {
      stop();
    }
  }, [disabled, stop]);

  // Always release microphone session on unmount
  React.useEffect(() => {
    return () => {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      if (rec) {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        try {
          rec.abort();
        } catch {
          // Ignore teardown errors
        }
      }
    };
  }, []);

  return {
    supported: Boolean(ctor),
    listening,
    interimText,
    error,
    start,
    stop,
    toggle,
    clearError,
  };
}
