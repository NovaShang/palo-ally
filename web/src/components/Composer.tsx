import * as React from "react";
import {
  ArrowUp,
  CornerUpLeft,
  FileText,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Square,
  X,
} from "lucide-react";
import { formatBytes } from "@/components/chat/AttachmentViews";
import { Button } from "@/components/ui/button";
import { useVoiceInput, type VoiceErrorCode } from "@/hooks/useVoiceInput";
import { useI18n, type MessageKey } from "@/i18n";
import { cn } from "@/lib/utils";
import type { Attachment, QueuedMessage, ReplyTo, SlashCommand } from "@/protocol/types";
import { useAppStore } from "@/store/appStore";

const MAX_STAGED = 6;
const EMPTY_ATTACHMENTS: Attachment[] = [];

const VOICE_ERROR_KEYS: Record<VoiceErrorCode, MessageKey> = {
  permission: "voice.error.permission",
  noSpeech: "voice.error.noSpeech",
  audioCapture: "voice.error.audioCapture",
  network: "voice.error.network",
  generic: "voice.error.generic",
};

function appendTranscript(current: string, chunk: string): string {
  const next = chunk.trim();
  if (!next) return current;
  if (!current) return next;
  const joinWithSpace = /[A-Za-z0-9]$/.test(current) && /^[A-Za-z0-9]/.test(next);
  return joinWithSpace ? `${current} ${next}` : `${current}${next}`;
}

function filterSlashCommands(
  all: SlashCommand[],
  typed: string,
  limit = 8,
): SlashCommand[] {
  const q = typed.toLowerCase();
  if (!q) return all.slice(0, limit);
  const prefix = all.filter((c) => c.name.toLowerCase().startsWith(q));
  const contains = all.filter(
    (c) =>
      !c.name.toLowerCase().startsWith(q) &&
      (c.name.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q)),
  );
  return [...prefix, ...contains].slice(0, limit);
}

interface ComposerProps {
  convKey: string;
  palId?: string;
  placeholder?: string;
  variant?: "main" | "pane";
  disabled?: boolean;
  isBusy?: boolean;
  isStreaming?: boolean;
  queued?: QueuedMessage[];
  onSend: (
    text: string,
    opts?: { attachments?: Attachment[]; replyTo?: ReplyTo },
  ) => void | Promise<void>;
  onStop?: () => void | Promise<void>;
  onHandleNow?: () => void | Promise<void>;
  onWithdrawQueued?: (queuedId: string) => void | Promise<void>;
  externalFiles?: File[];
  onExternalFilesConsumed?: () => void;
  className?: string;
}

/**
 * Editable concentric composer enhanced for Phase 2B:
 * - main: R20 outer = R15 inner button + 5px padding (when single-line & no attachments).
 * - pane: R18 outer = R14 inner button + 4px padding.
 * Supports attachments (picker/paste/drop), replyTo quotes, slash command completion,
 * stop button while streaming/busy, and queued message bar (handleNow / withdraw).
 */
export function Composer({
  convKey,
  placeholder = "说点什么…",
  variant = "main",
  disabled = false,
  isBusy = false,
  isStreaming = false,
  queued,
  onSend,
  onStop,
  onHandleNow,
  onWithdrawQueued,
  externalFiles,
  onExternalFilesConsumed,
  className,
}: ComposerProps) {
  const draft = useAppStore((s) => s.composerDrafts[convKey] ?? "");
  const setComposerDraft = useAppStore((s) => s.setComposerDraft);
  const replyDraft = useAppStore((s) => s.replyDrafts[convKey] ?? null);
  const setReplyDraft = useAppStore((s) => s.setReplyDraft);
  const staged = useAppStore((s) => s.stagedAttachments[convKey] ?? EMPTY_ATTACHMENTS);
  const addStagedAttachments = useAppStore((s) => s.addStagedAttachments);
  const removeStagedAttachment = useAppStore((s) => s.removeStagedAttachment);
  const clearStagedAttachments = useAppStore((s) => s.clearStagedAttachments);
  const slashCommands = useAppStore((s) => s.slashCommands);
  const uploadAttachment = useAppStore((s) => s.uploadAttachment);
  const mediaCache = useAppStore((s) => s.mediaCache);

  const [uploading, setUploading] = React.useState(false);
  const [uploadError, setUploadError] = React.useState<string | null>(null);
  const [slashDismissedFor, setSlashDismissedFor] = React.useState<string | null>(null);
  const [slashIndex, setSlashIndex] = React.useState(0);

  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const isMain = variant === "main";
  const working = isBusy || isStreaming;
  const { lang, t } = useI18n();

  const setDraft = React.useCallback(
    (next: string) => setComposerDraft(convKey, next),
    [convKey, setComposerDraft],
  );

  const handleFinalTranscript = React.useCallback(
    (chunk: string) => {
      const latest = useAppStore.getState().composerDrafts[convKey] ?? "";
      setComposerDraft(convKey, appendTranscript(latest, chunk));
    },
    [convKey, setComposerDraft],
  );

  const voice = useVoiceInput({
    lang: lang === "en" ? "en-US" : "zh-CN",
    onFinalTranscript: handleFinalTranscript,
    disabled,
  });

  // Stop active voice session & clear transient error/slash state when switching conversations
  const prevConvKeyRef = React.useRef(convKey);
  React.useEffect(() => {
    if (prevConvKeyRef.current !== convKey) {
      prevConvKeyRef.current = convKey;
      voice.stop();
      setUploadError(null);
      setSlashDismissedFor(null);
      setSlashIndex(0);
    }
  }, [convKey, voice.stop]);

  const syncHeight = React.useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const maxH = isMain ? 168 : 112;
    const minH = isMain ? 30 : 28;
    el.style.height = `${Math.max(minH, Math.min(el.scrollHeight, maxH))}px`;
  }, [isMain]);

  React.useEffect(() => {
    syncHeight();
  }, [draft, syncHeight]);

  const stageFiles = React.useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const room = Math.max(0, MAX_STAGED - staged.length);
      if (room === 0) {
        setUploadError(t("chat.maxAttach", { n: MAX_STAGED }));
        return;
      }
      const batch = files.slice(0, room);
      setUploading(true);
      setUploadError(null);
      try {
        const uploaded: Attachment[] = [];
        for (const f of batch) {
          const att = await uploadAttachment(f);
          uploaded.push(att);
        }
        addStagedAttachments(convKey, uploaded, MAX_STAGED);
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : t("chat.uploadFailed"));
      } finally {
        setUploading(false);
      }
    },
    [addStagedAttachments, convKey, staged.length, t, uploadAttachment],
  );

  React.useEffect(() => {
    if (externalFiles && externalFiles.length > 0) {
      void stageFiles(externalFiles);
      onExternalFilesConsumed?.();
    }
  }, [externalFiles, onExternalFilesConsumed, stageFiles]);

  // Slash command matching
  const slashMatch = /^\/([^\s]*)$/.exec(draft);
  const slashToken = slashMatch ? slashMatch[1] : null;
  const slashResults = React.useMemo(() => {
    if (slashToken === null || slashDismissedFor === draft) return [];
    return filterSlashCommands(slashCommands, slashToken, 8);
  }, [draft, slashCommands, slashDismissedFor, slashToken]);
  const slashOpen = slashResults.length > 0;

  React.useEffect(() => {
    setSlashIndex(0);
  }, [slashToken]);

  const applySlashCommand = React.useCallback(
    (cmd: SlashCommand) => {
      setDraft(`/${cmd.name} `);
      setSlashDismissedFor(null);
      textareaRef.current?.focus();
    },
    [setDraft],
  );

  const hasPayload = draft.trim().length > 0 || staged.length > 0;
  const canSend = hasPayload && !disabled && !uploading;

  const submit = React.useCallback(async () => {
    if (!canSend) return;
    if (voice.listening) voice.stop();
    const text = draft.trim();
    const attachments = staged.length > 0 ? [...staged] : undefined;
    const replyTo = replyDraft ?? undefined;
    setDraft("");
    clearStagedAttachments(convKey);
    setUploadError(null);
    setSlashDismissedFor(null);
    await onSend(text, { attachments, replyTo });
  }, [canSend, clearStagedAttachments, convKey, draft, onSend, replyDraft, setDraft, staged, voice.listening, voice.stop]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (slashOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSlashIndex((i) => (i + 1) % slashResults.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSlashIndex((i) => (i - 1 + slashResults.length) % slashResults.length);
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        const cmd = slashResults[slashIndex];
        if (cmd) applySlashCommand(cmd);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setSlashDismissedFor(draft);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const files: File[] = [];
    for (const item of items) {
      if (item.kind === "file") {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      void stageFiles(files);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      void stageFiles(files);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length > 0) {
      void stageFiles(files);
    }
  };

  const queuedList = queued ?? [];

  return (
    <div className={cn("relative flex flex-col gap-1.5", className)}>
      {/* Slash command floating menu */}
      {slashOpen && (
        <div
          data-slot="slash-command-menu"
          role="listbox"
          aria-label={t("chat.slashMenu")}
          className="flex flex-col gap-0.5 rounded-[18px] bg-[var(--bg-composer)] p-1.5 shadow-[var(--shadow-popover)] ring-1 ring-[var(--ring-subtle)] animate-in fade-in-0 slide-in-from-bottom-1 duration-150"
        >
          {slashResults.map((cmd, idx) => {
            const active = idx === slashIndex;
            return (
              <button
                key={cmd.name}
                type="button"
                role="option"
                aria-selected={active}
                onMouseEnter={() => setSlashIndex(idx)}
                onClick={() => applySlashCommand(cmd)}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-2 rounded-[12px] px-2.5 py-1.5 text-left transition-colors outline-none",
                  active
                    ? "bg-[var(--accent-soft)] text-[var(--ink-primary)]"
                    : "text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]",
                )}
              >
                <span className="shrink-0 font-mono text-[13px]/[20px] font-semibold text-[var(--accent)]">
                  /{cmd.name}
                </span>
                {cmd.argumentHint && (
                  <span className="shrink-0 font-mono text-[11px]/[16px] text-[var(--ink-tertiary)]">
                    {cmd.argumentHint}
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate text-[12px]/[18px] text-[var(--ink-secondary)]">
                  {cmd.description}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Queued messages bar */}
      {queuedList.length > 0 && (
        <div
          data-slot="queued-bar"
          className={cn(
            "flex items-center gap-2 rounded-full bg-[var(--bg-composer)] shadow-[var(--shadow-composer)] ring-1 ring-[var(--ring-subtle)] animate-in fade-in-0 slide-in-from-bottom-1 duration-150",
            isMain ? "mx-2 py-1 pr-1.5 pl-3.5 text-[13px]/[20px]" : "mx-0.5 py-1 pr-1.5 pl-3 text-[12px]/[16px]",
          )}
        >
          <span className="h-[6px] w-[6px] shrink-0 rounded-full bg-[var(--status-working)]" />
          <span className="shrink-0 font-medium text-[var(--ink-secondary)]">
            {t("chat.queuedCount", { n: queuedList.length })}
          </span>
          <span className="min-w-0 flex-1 truncate text-[var(--ink-primary)]">
            {queuedList[0].text}
          </span>
          {onHandleNow && (
            <Button
              type="button"
              size="xs"
              data-slot="queued-handle-now"
              onClick={() => void onHandleNow()}
              className="h-6 shrink-0 px-2.5 text-[12px]/[16px]"
            >
              {t("chat.handleNow")}
            </Button>
          )}
          {onWithdrawQueued && (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              data-slot="queued-withdraw"
              onClick={() => void onWithdrawQueued(queuedList[0].id)}
              className="h-6 shrink-0 bg-[var(--bg-hover)] px-2 text-[12px]/[16px] hover:bg-[var(--bg-active)]"
            >
              {t("chat.withdraw")}
            </Button>
          )}
        </div>
      )}

      {/* Reply quote pill */}
      {replyDraft && (
        <div
          data-slot="reply-draft-bar"
          className={cn(
            "flex items-center gap-2 rounded-full bg-[var(--bg-composer)] shadow-[var(--shadow-composer)] ring-1 ring-[var(--ring-subtle)] animate-in fade-in-0 slide-in-from-bottom-1 duration-150",
            isMain ? "mx-2 py-1 pr-1.5 pl-3 text-[12px]/[18px]" : "mx-0.5 py-0.5 pr-1 pl-2.5 text-[12px]/[16px]",
          )}
        >
          <CornerUpLeft className="size-3.5 shrink-0 text-[var(--accent)]" />
          <span className="min-w-0 flex-1 truncate text-[var(--ink-secondary)]">
            {t("chat.replyingPrefix")}{replyDraft.excerpt}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t("chat.cancelReply")}
            onClick={() => setReplyDraft(convKey, null)}
            className="h-5 w-5 shrink-0 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]"
          >
            <X className="size-3" />
          </Button>
        </div>
      )}

      {/* Voice status / error pill */}
      {(voice.listening || voice.error) && (
        <div
          data-slot="voice-status-bar"
          role="status"
          aria-live="polite"
          className={cn(
            "flex items-center gap-2 rounded-full bg-[var(--bg-composer)] shadow-[var(--shadow-composer)] ring-1 ring-[var(--ring-subtle)] animate-in fade-in-0 slide-in-from-bottom-1 duration-150",
            isMain ? "mx-2 py-1 pr-1.5 pl-3 text-[12px]/[18px]" : "mx-0.5 py-0.5 pr-1 pl-2.5 text-[12px]/[16px]",
          )}
        >
          {voice.listening ? (
            <>
              <span className="h-[7px] w-[7px] shrink-0 animate-pulse rounded-full bg-[var(--status-danger)]" />
              <span className="min-w-0 flex-1 truncate text-[var(--ink-primary)]">
                {voice.interimText || t("voice.listening")}
              </span>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={voice.stop}
                className="h-5 shrink-0 px-2 text-[11px]/[16px]"
              >
                {t("voice.stop")}
              </Button>
            </>
          ) : voice.error ? (
            <>
              <span className="min-w-0 flex-1 truncate text-[var(--status-danger)]">
                {t(VOICE_ERROR_KEYS[voice.error])}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("common.close")}
                onClick={voice.clearError}
                className="h-5 w-5 shrink-0 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]"
              >
                <X className="size-3" />
              </Button>
            </>
          ) : null}
        </div>
      )}

      {/* Composer shell (preserves exact single-line concentric geometry when empty) */}
      <div
        onDragOver={(e) => {
          if (e.dataTransfer?.types.includes("Files")) {
            e.preventDefault();
          }
        }}
        onDrop={handleDrop}
        className={cn(
          "flex flex-col bg-[var(--bg-composer)] shadow-[var(--shadow-composer)] ring-1 ring-[var(--ring-subtle)] transition-[box-shadow,ring-color] duration-150 focus-within:ring-[var(--ring-focus)]",
          isMain
            ? "rounded-[var(--r-composer)] p-[var(--composer-pad)]"
            : "rounded-[var(--r-pane-comp)] p-[var(--pane-composer-pad)]",
        )}
      >
        {/* Staged attachments row */}
        {(staged.length > 0 || uploading || uploadError) && (
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5 px-1 pt-0.5">
            {staged.map((att) => {
              const cached = mediaCache[att.id];
              return (
                <div
                  key={att.id}
                  data-slot="staged-attachment"
                  className="group relative flex items-center gap-1.5 rounded-[11px] bg-[var(--bg-subtle)] pr-1.5 pl-1 py-1 ring-1 ring-[var(--ring-subtle)]"
                >
                  {att.kind === "image" && cached?.dataUrl ? (
                    <img
                      src={cached.dataUrl}
                      alt={att.name ?? "待发图片"}
                      className="h-8 w-8 rounded-[8px] object-cover"
                    />
                  ) : (
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] bg-[var(--bg-sheet)] text-[var(--accent)]">
                      <FileText className="size-3.5" />
                    </span>
                  )}
                  <span className="max-w-[120px] truncate text-[12px]/[16px] text-[var(--ink-primary)]">
                    {att.name ?? "图片"}
                  </span>
                  {att.size != null && att.kind !== "image" && (
                    <span className="text-[10px]/[14px] tabular-nums text-[var(--ink-tertiary)]">
                      {formatBytes(att.size)}
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label={t("chat.removeAttach")}
                    onClick={() => removeStagedAttachment(convKey, att.id)}
                    className="flex h-4 w-4 cursor-pointer items-center justify-center rounded-full text-[var(--ink-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
                  >
                    <X className="size-3" />
                  </button>
                </div>
              );
            })}
            {uploading && (
              <span className="inline-flex items-center gap-1 px-1 text-[12px]/[16px] text-[var(--ink-tertiary)]">
                <Loader2 className="size-3 animate-spin" />
                {t("chat.uploading")}
              </span>
            )}
            {uploadError && (
              <span className="px-1 text-[12px]/[16px] text-[var(--status-danger)]">
                {uploadError}
              </span>
            )}
          </div>
        )}

        {/* Main input row */}
        <div
          className={cn(
            "flex items-end",
            isMain ? "min-h-[30px] gap-1.5" : "min-h-[28px] gap-1",
          )}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={handleFileChange}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            title={t("chat.attachTip")}
            aria-label={t("chat.attach")}
            disabled={disabled || uploading}
            onClick={() => fileInputRef.current?.click()}
            className={cn(
              "shrink-0 text-[var(--ink-tertiary)] hover:text-[var(--ink-secondary)]",
              isMain
                ? "h-[30px] w-[30px] rounded-[var(--r-composer-btn)]"
                : "h-[28px] w-[28px] rounded-[var(--r-pane-btn)]",
            )}
          >
            <Paperclip className={isMain ? "size-4" : "size-3.5"} />
          </Button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={draft}
            disabled={disabled}
            placeholder={
              working ? t("chat.placeholderBusy") : placeholder
            }
            onChange={(e) => {
              setDraft(e.target.value);
              if (slashDismissedFor && slashDismissedFor !== e.target.value) {
                setSlashDismissedFor(null);
              }
            }}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            className={cn(
              "soft-scroll flex-1 resize-none border-0 bg-transparent text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)] outline-none",
              isMain
                ? "min-h-[30px] py-[4px] pl-1 text-[14px] leading-[22px]"
                : "min-h-[28px] py-[5px] pl-1 text-[13px] leading-[18px]",
            )}
          />

          <Button
            type="button"
            variant="ghost"
            size="icon"
            data-slot="composer-voice-btn"
            aria-label={voice.listening ? t("voice.stop") : t("voice.start")}
            aria-pressed={voice.listening}
            title={
              !voice.supported
                ? t("voice.unsupported")
                : voice.listening
                  ? t("voice.stop")
                  : t("voice.start")
            }
            disabled={disabled || !voice.supported}
            onClick={voice.toggle}
            className={cn(
              "shrink-0 transition-[color,background-color,transform] duration-150 ease-[var(--ease-soft)]",
              isMain
                ? "h-[30px] w-[30px] rounded-[var(--r-composer-btn)]"
                : "h-[28px] w-[28px] rounded-[var(--r-pane-btn)]",
              voice.listening
                ? "bg-[var(--status-danger-bg)] text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)]"
                : "text-[var(--ink-tertiary)] hover:text-[var(--ink-secondary)] disabled:opacity-45",
            )}
          >
            {voice.listening ? (
              <MicOff className={isMain ? "size-3.5" : "size-3"} />
            ) : (
              <Mic className={isMain ? "size-3.5" : "size-3"} />
            )}
          </Button>

          {working && onStop && (
            <Button
              type="button"
              variant={hasPayload ? "secondary" : "default"}
              size="icon"
              aria-label={t("chat.stop")}
              data-slot="composer-stop"
              title={t("chat.stopTip")}
              onClick={() => void onStop()}
              className={cn(
                "shrink-0 transition-[color,background-color,transform] duration-150 ease-[var(--ease-soft)]",
                isMain
                  ? "h-[30px] w-[30px] rounded-[var(--r-composer-btn)]"
                  : "h-[28px] w-[28px] rounded-[var(--r-pane-btn)]",
                hasPayload && "bg-[var(--bg-hover)] text-[var(--ink-primary)] hover:bg-[var(--bg-active)]",
              )}
            >
              <Square className={isMain ? "size-3 fill-current" : "size-2.5 fill-current"} />
            </Button>
          )}

          {(!working || hasPayload || !onStop) && (
            <Button
              type="button"
              variant={canSend ? "default" : "secondary"}
              size="icon"
              aria-label={working ? t("chat.queueSend") : t("chat.send")}
              title={working ? t("chat.queueSendTip") : t("chat.sendTip")}
              disabled={!canSend}
              onClick={() => void submit()}
              className={cn(
                "shrink-0 transition-[color,background-color,transform,opacity] duration-150 ease-[var(--ease-soft)] disabled:opacity-100",
                isMain
                  ? "h-[30px] w-[30px] rounded-[var(--r-composer-btn)]"
                  : "h-[28px] w-[28px] rounded-[var(--r-pane-btn)]",
                !canSend && "bg-[var(--bg-hover)] text-[var(--ink-tertiary)]",
              )}
            >
              <ArrowUp className={isMain ? "size-4 stroke-[2.2]" : "size-3.5 stroke-[2.2]"} />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
