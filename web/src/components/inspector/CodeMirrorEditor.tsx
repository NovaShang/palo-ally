import * as React from "react";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, highlightActiveLine, keymap, lineNumbers } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { useAppStore } from "@/store/appStore";

function languageExtension(filename: string) {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".tsx")) return javascript({ typescript: true, jsx: true });
  if (lower.endsWith(".ts")) return javascript({ typescript: true });
  if (lower.endsWith(".jsx")) return javascript({ jsx: true });
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) return javascript();
  if (lower.endsWith(".json")) return json();
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return markdown();
  if (lower.endsWith(".html") || lower.endsWith(".htm") || lower.endsWith(".svg") || lower.endsWith(".xml")) {
    return html();
  }
  if (lower.endsWith(".css")) return css();
  if (lower.endsWith(".py")) return python();
  return [];
}

function softMinimalTheme(isDark: boolean) {
  return EditorView.theme(
    {
      "&": {
        height: "100%",
        backgroundColor: "var(--bg-code)",
        color: "var(--ink-primary)",
        fontSize: "12px",
        fontFamily: "var(--font-mono)",
      },
      ".cm-scroller": {
        overflow: "auto",
        lineHeight: "1.6",
        fontFamily: "var(--font-mono)",
      },
      ".cm-content": {
        padding: "12px 0",
      },
      ".cm-line": {
        padding: "0 12px 0 8px",
      },
      ".cm-gutters": {
        backgroundColor: "transparent",
        color: "var(--ink-tertiary)",
        border: "none",
        paddingLeft: "6px",
        minWidth: "36px",
      },
      ".cm-activeLine": {
        backgroundColor: isDark ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.03)",
      },
      ".cm-activeLineGutter": {
        backgroundColor: "transparent",
        color: "var(--ink-secondary)",
      },
      "&.cm-focused .cm-cursor": {
        borderLeftColor: "var(--accent)",
        borderLeftWidth: "1.5px",
      },
      "&.cm-focused .cm-selectionBackground, ::selection": {
        backgroundColor: isDark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.1)",
      },
      "&.cm-focused": {
        outline: "none",
      },
    },
    { dark: isDark },
  );
}

function softHighlightStyle(isDark: boolean) {
  return HighlightStyle.define([
    { tag: [tags.keyword, tags.operatorKeyword], color: isDark ? "#f472b6" : "#be185d" },
    { tag: [tags.string, tags.special(tags.string)], color: isDark ? "#6ee7b7" : "#0f766e" },
    { tag: [tags.number, tags.bool, tags.null], color: isDark ? "#fbbf24" : "#b45309" },
    { tag: [tags.comment], color: isDark ? "#71717a" : "#8b8e9b", fontStyle: "italic" },
    { tag: [tags.function(tags.variableName), tags.labelName], color: isDark ? "#93c5fd" : "#1d4ed8" },
    { tag: [tags.typeName, tags.className, tags.tagName], color: isDark ? "#c4b5fd" : "#6d28d9" },
    { tag: [tags.propertyName, tags.attributeName], color: isDark ? "#fca5a5" : "#9f1239" },
    { tag: [tags.heading], fontWeight: "700", color: "var(--ink-primary)" },
  ]);
}

export function CodeMirrorEditor({
  filename,
  value,
  readOnly = false,
  onChange,
  onSave,
}: {
  filename: string;
  value: string;
  readOnly?: boolean;
  onChange?: (next: string) => void;
  onSave?: () => void;
}) {
  const colorMode = useAppStore((s) => s.colorMode);
  const isDark = colorMode === "dark";

  const containerRef = React.useRef<HTMLDivElement>(null);
  const viewRef = React.useRef<EditorView | null>(null);
  const onChangeRef = React.useRef(onChange);
  const onSaveRef = React.useRef(onSave);
  onChangeRef.current = onChange;
  onSaveRef.current = onSave;

  const langComp = React.useMemo(() => new Compartment(), []);
  const themeComp = React.useMemo(() => new Compartment(), []);
  const readOnlyComp = React.useMemo(() => new Compartment(), []);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        history(),
        EditorView.lineWrapping,
        keymap.of([
          {
            key: "Mod-s",
            run: () => {
              onSaveRef.current?.();
              return true;
            },
          },
          indentWithTab,
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current?.(update.state.doc.toString());
          }
        }),
        langComp.of(languageExtension(filename)),
        themeComp.of([softMinimalTheme(isDark), syntaxHighlighting(softHighlightStyle(isDark))]),
        readOnlyComp.of(EditorState.readOnly.of(readOnly)),
      ],
    });

    const view = new EditorView({ state, parent: el });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Initialize editor once per mounted pane; external changes sync below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: langComp.reconfigure(languageExtension(filename)) });
  }, [filename, langComp]);

  React.useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeComp.reconfigure([
        softMinimalTheme(isDark),
        syntaxHighlighting(softHighlightStyle(isDark)),
      ]),
    });
  }, [isDark, themeComp]);

  React.useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: readOnlyComp.reconfigure(EditorState.readOnly.of(readOnly)) });
  }, [readOnly, readOnlyComp]);

  React.useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  return (
    <div
      ref={containerRef}
      data-slot="codemirror-editor"
      className="h-full min-h-[260px] w-full overflow-hidden rounded-[16px] border border-[var(--ring-subtle)] bg-[var(--bg-code)]"
    />
  );
}
