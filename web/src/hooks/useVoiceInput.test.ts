import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useVoiceInput,
  type BrowserSpeechRecognition,
  type UseVoiceInputResult,
} from "./useVoiceInput";

class MockSpeechRecognition implements BrowserSpeechRecognition {
  static instances: MockSpeechRecognition[] = [];
  lang = "";
  continuous = false;
  interimResults = false;
  started = false;
  stopped = false;
  aborted = false;
  onresult: BrowserSpeechRecognition["onresult"] = null;
  onerror: BrowserSpeechRecognition["onerror"] = null;
  onend: BrowserSpeechRecognition["onend"] = null;

  constructor() {
    MockSpeechRecognition.instances.push(this);
  }

  start() {
    this.started = true;
  }

  stop() {
    this.stopped = true;
    this.onend?.();
  }

  abort() {
    this.aborted = true;
  }
}

function mountHook(props: {
  lang: string;
  onFinalTranscript: (text: string) => void;
  disabled?: boolean;
}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  let latest!: UseVoiceInputResult;

  function Harness(p: typeof props) {
    latest = useVoiceInput(p);
    return null;
  }

  React.act(() => {
    root.render(React.createElement(Harness, props));
  });

  return {
    get value() {
      return latest;
    },
    rerender(next: typeof props) {
      React.act(() => {
        root.render(React.createElement(Harness, next));
      });
    },
    unmount() {
      React.act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

describe("useVoiceInput", () => {
  const win = window as unknown as {
    SpeechRecognition?: typeof MockSpeechRecognition;
    webkitSpeechRecognition?: typeof MockSpeechRecognition;
  };

  afterEach(() => {
    delete win.SpeechRecognition;
    delete win.webkitSpeechRecognition;
    MockSpeechRecognition.instances = [];
  });

  it("reports unsupported when Web Speech API is unavailable", () => {
    const onFinal = vi.fn();
    const hook = mountHook({ lang: "zh-CN", onFinalTranscript: onFinal });
    expect(hook.value.supported).toBe(false);
    expect(hook.value.listening).toBe(false);
    React.act(() => hook.value.start());
    expect(hook.value.listening).toBe(false);
    expect(onFinal).not.toHaveBeenCalled();
    hook.unmount();
  });

  it("streams interim transcripts and emits final text with configured language", () => {
    win.SpeechRecognition = MockSpeechRecognition;
    const onFinal = vi.fn();
    const hook = mountHook({ lang: "zh-CN", onFinalTranscript: onFinal });
    expect(hook.value.supported).toBe(true);

    React.act(() => hook.value.toggle());
    expect(hook.value.listening).toBe(true);
    const rec = MockSpeechRecognition.instances[0];
    expect(rec.started).toBe(true);
    expect(rec.lang).toBe("zh-CN");
    expect(rec.continuous).toBe(true);
    expect(rec.interimResults).toBe(true);

    React.act(() => {
      rec.onresult?.({
        resultIndex: 0,
        results: {
          length: 1,
          0: {
            isFinal: false,
            length: 1,
            0: { transcript: "你好", confidence: 0.9 },
          },
        },
      });
    });
    expect(hook.value.interimText).toBe("你好");
    expect(onFinal).not.toHaveBeenCalled();

    React.act(() => {
      rec.onresult?.({
        resultIndex: 0,
        results: {
          length: 1,
          0: {
            isFinal: true,
            length: 1,
            0: { transcript: "你好世界", confidence: 0.96 },
          },
        },
      });
    });
    expect(hook.value.interimText).toBe("");
    expect(onFinal).toHaveBeenCalledWith("你好世界");

    React.act(() => hook.value.toggle());
    expect(rec.stopped).toBe(true);
    expect(hook.value.listening).toBe(false);
    hook.unmount();
  });

  it("maps permission errors and aborts cleanly on unmount", () => {
    win.webkitSpeechRecognition = MockSpeechRecognition;
    const onFinal = vi.fn();
    const hook = mountHook({ lang: "en-US", onFinalTranscript: onFinal });

    React.act(() => hook.value.start());
    const rec1 = MockSpeechRecognition.instances[0];
    React.act(() => {
      rec1.onerror?.({ error: "not-allowed" });
    });
    expect(hook.value.error).toBe("permission");
    expect(hook.value.listening).toBe(false);

    React.act(() => hook.value.clearError());
    expect(hook.value.error).toBeNull();

    React.act(() => hook.value.start());
    const rec2 = MockSpeechRecognition.instances[1];
    hook.unmount();
    expect(rec2.aborted).toBe(true);
  });
});
