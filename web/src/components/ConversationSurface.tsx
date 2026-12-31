import * as React from "react";
import { ArrowDown, Upload, X } from "lucide-react";
import { NextUpBar } from "@/components/chat/NextUpBar";
import { RewindPanel } from "@/components/chat/RewindPanel";
import { Composer } from "@/components/Composer";
import { MessageList } from "@/components/MessageList";
import { Button } from "@/components/ui/button";
import { useStickToBottom } from "@/hooks/useStickToBottom";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import type { Attachment, ChatMessage, QueuedMessage, ReplyTo } from "@/protocol/types";
import { useAppStore } from "@/store/appStore";

export interface ConversationSurfaceProps {
  convKey: string;
  palId?: string;
  variant: "main" | "pane";
  messages: ChatMessage[];
  streamingText?: string;
  title: string;
  isBusy: boolean;
  isStreaming: boolean;
  queued?: QueuedMessage[];
  emptyHint?: string;
  hasMoreHistory?: boolean;
  loadingHistory?: boolean;
  onLoadOlder?: () => void;
  showSuggestions?: boolean;
  placeholder?: string;
  onSend: (
    text: string,
    opts?: { attachments?: Attachment[]; replyTo?: ReplyTo },
  ) => void | Promise<void>;
  onStop: () => void | Promise<void>;
  onHandleNow: () => void | Promise<void>;
  onWithdrawQueued: (queuedId: string) => void | Promise<void>;
}

/**
 * Unified conversation viewport shared identically by single-view (`MainSheet`)
 * and split-view panes (`WorkspaceSplitView`).
 * Guarantees identical stick-to-bottom behavior, attachment upload, drag-drop,
 * slash commands, rewind panel, queued bar, and NextUpBar in both modes.
 */
export function ConversationSurface({
  convKey,
  palId,
  variant,
  messages,
  streamingText,
  title,
  isBusy,
  isStreaming,
  queued,
  emptyHint,
  hasMoreHistory = false,
  loadingHistory = false,
  onLoadOlder,
  showSuggestions = false,
  placeholder,
  onSend,
  onStop,
  onHandleNow,
  onWithdrawQueued,
}: ConversationSurfaceProps) {
  const isMain = variant === "main";
  const { t } = useI18n();
  const rewindTarget = useAppStore((s) => s.rewindTargets[convKey] ?? null);
  const highlightedMessageId = useAppStore((s) => s.highlightedMessageId);
  const suggestions = useAppStore((s) => s.suggestions);
  const dismissSuggestion = useAppStore((s) => s.dismissSuggestion);
  const sendAssistantMessage = useAppStore((s) => s.sendAssistantMessage);
  const composerDraft = useAppStore((s) => s.composerDrafts[convKey] ?? "");

  const [dragOver, setDragOver] = React.useState(false);
  const [droppedFiles, setDroppedFiles] = React.useState<File[]>([]);
  const dragDepthRef = React.useRef(0);

  const { scrollRef, contentRef, showScrollBottom, scrollToBottom } =
    useStickToBottom({
      convKey,
      itemCount: messages.length,
      firstItemId: messages[0]?.id ?? null,
      lastItemId: messages[messages.length - 1]?.id ?? null,
      scrollLockKey: highlightedMessageId,
      hasMoreHistory,
      loadingHistory,
      onLoadOlder,
      bottomThreshold: 40,
    });

  const typingSlash = composerDraft.trimStart().startsWith("/");
  const renderSuggestions =
    showSuggestions &&
    !palId &&
    !isBusy &&
    !isStreaming &&
    !rewindTarget &&
    !typingSlash &&
    suggestions.length > 0;

  const handleSend = async (
    text: string,
    opts?: { attachments?: Attachment[]; replyTo?: ReplyTo },
  ) => {
    scrollToBottom("instant");
    await onSend(text, opts);
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragOver(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const files = Array.from(e.dataTransfer?.files ?? []);
    dragDepthRef.current = 0;
    setDragOver(false);
    if (files.length === 0) return;
    e.preventDefault();
    setDroppedFiles(files);
  };

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      {/* Top 5-stop solid-to-transparent edge fade (zero blur) */}
      <div
        className={cn(
          "absolute top-0 right-0 left-0 z-10",
          isMain ? "edge-fade-top h-7" : "edge-fade-pane-top h-[52px]",
        )}
      />

      {/* Scrollable viewport */}
      <div ref={scrollRef} className="soft-scroll flex-1 overflow-y-auto">
        <MessageList
          convKey={convKey}
          messages={messages}
          streamingText={streamingText}
          compact={!isMain}
          palId={palId}
          contentRef={contentRef}
          hasMoreHistory={hasMoreHistory}
          loadingHistory={loadingHistory}
          onLoadOlder={onLoadOlder}
          emptyHint={emptyHint}
        />
      </div>

      {/* Bottom 5-stop solid-to-transparent edge fade (zero blur) */}
      <div
        className={cn(
          "absolute right-0 bottom-0 left-0 z-10",
          isMain ? "edge-fade-bottom h-24" : "edge-fade-pane-bottom h-[68px]",
        )}
      />

      {/* Concentric Bottom Stack */}
      <div
        className={cn(
          "pointer-events-none absolute right-0 bottom-0 left-0 z-20 flex flex-col gap-1.5",
          isMain ? "px-2 pb-2" : "px-2.5 pb-2.5",
        )}
      >
        {showScrollBottom && (
          <div className="flex justify-center pb-0.5">
            <Button
              type="button"
              size="xs"
              variant="secondary"
              data-slot="scroll-to-bottom"
              onClick={() => scrollToBottom("smooth")}
              className="pointer-events-auto gap-1 bg-[var(--bg-composer)] px-3 text-[12px]/[16px] text-[var(--ink-primary)] shadow-[var(--shadow-popover)] ring-1 ring-[var(--ring-subtle)] hover:bg-[var(--bg-hover)]"
            >
              <ArrowDown className="size-3" />
              {t("chat.scrollBottom")}
            </Button>
          </div>
        )}
        <div className="pointer-events-auto flex flex-col gap-1.5">
          {rewindTarget ? (
            <RewindPanel
              compact={!isMain}
              convKey={convKey}
              palId={palId}
              target={rewindTarget}
            />
          ) : (
            <>
              {palId && <NextUpBar palId={palId} />}
              {renderSuggestions && (
                <div
                  data-slot="suggestion-chips"
                  className="flex flex-wrap items-center gap-1.5 px-2"
                >
                  {suggestions.map((sug) => (
                    <div
                      key={sug.id}
                      className="inline-flex items-center rounded-full bg-[var(--bg-composer)] pr-1 pl-3 shadow-[var(--shadow-composer)] ring-1 ring-[var(--ring-subtle)]"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          void dismissSuggestion(sug.id);
                          void sendAssistantMessage(sug.text);
                        }}
                        className="cursor-pointer py-1 text-[12px]/[18px] font-medium text-[var(--ink-secondary)] transition-colors hover:text-[var(--accent)]"
                      >
                        {sug.label || sug.text}
                      </button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={t("chat.dismissSuggestion")}
                        onClick={() => void dismissSuggestion(sug.id)}
                        className="ml-0.5 h-5 w-5 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]"
                      >
                        <X className="size-3" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
              <Composer
                convKey={convKey}
                palId={palId}
                variant={variant}
                isBusy={isBusy}
                isStreaming={isStreaming}
                queued={queued}
                externalFiles={droppedFiles}
                onExternalFilesConsumed={() => setDroppedFiles([])}
                placeholder={
                  placeholder ??
                  (palId
                    ? isMain
                      ? t("chat.placeholderPalEmpty", { name: title })
                      : t("chat.placeholderPal", { name: title })
                    : t("chat.placeholderAssistant", { name: title }))
                }
                onSend={handleSend}
                onStop={onStop}
                onHandleNow={onHandleNow}
                onWithdrawQueued={onWithdrawQueued}
              />
            </>
          )}
        </div>
      </div>

      {/* Solid Soft Minimal file drop overlay (zero blur) */}
      {dragOver && (
        <div
          className={cn(
            "pointer-events-none absolute inset-2 z-40 flex items-center justify-center border-2 border-dashed border-[var(--accent)] bg-[var(--bg-sheet)]/95",
            isMain ? "rounded-[22px]" : "rounded-[18px]",
          )}
        >
          <div className="flex flex-col items-center gap-1.5 text-[var(--accent)]">
            <Upload className={isMain ? "size-7" : "size-5"} />
            <p className={isMain ? "text-[14px]/[20px] font-semibold" : "text-[13px]/[20px] font-semibold"}>
              {t("chat.dropAttach")}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
