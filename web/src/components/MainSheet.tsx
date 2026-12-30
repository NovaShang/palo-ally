import * as React from "react";
import { ArrowDown, Upload, X } from "lucide-react";
import { ChatSearchBar } from "@/components/chat/ChatSearchBar";
import { NextUpBar } from "@/components/chat/NextUpBar";
import { RewindPanel } from "@/components/chat/RewindPanel";
import { Composer } from "@/components/Composer";
import { MessageList } from "@/components/MessageList";
import { Button } from "@/components/ui/button";
import { useAppStore } from "@/store/appStore";

export function MainSheet() {
  const activeView = useAppStore((s) => s.activeView);
  const settings = useAppStore((s) => s.settings);
  const status = useAppStore((s) => s.status);
  const messages = useAppStore((s) => s.messages);
  const palMessages = useAppStore((s) => s.palMessages);
  const streaming = useAppStore((s) => s.streaming);
  const pals = useAppStore((s) => s.pals);
  const suggestions = useAppStore((s) => s.suggestions);
  const chatSearchOpen = useAppStore((s) => s.chatSearchOpen);
  const rewindTargets = useAppStore((s) => s.rewindTargets);
  const hasMoreHistory = useAppStore((s) => s.hasMoreHistory);
  const loadingHistory = useAppStore((s) => s.loadingHistory);

  const sendAssistantMessage = useAppStore((s) => s.sendAssistantMessage);
  const sendPalMessage = useAppStore((s) => s.sendPalMessage);
  const stopAssistant = useAppStore((s) => s.stopAssistant);
  const stopPal = useAppStore((s) => s.stopPal);
  const handleNow = useAppStore((s) => s.handleNow);
  const withdrawQueued = useAppStore((s) => s.withdrawQueued);
  const dismissSuggestion = useAppStore((s) => s.dismissSuggestion);
  const loadOlderHistory = useAppStore((s) => s.loadOlderHistory);

  const scrollRef = React.useRef<HTMLDivElement>(null);
  const [dragOver, setDragOver] = React.useState(false);
  const [droppedFiles, setDroppedFiles] = React.useState<File[]>([]);
  const [showScrollBottom, setShowScrollBottom] = React.useState(false);
  const dragDepthRef = React.useRef(0);

  const isPal = activeView.kind === "pal";
  const pal = isPal ? pals.find((p) => p.id === activeView.palId) : undefined;
  const convKey = isPal && pal ? pal.id : "assistant";
  const composerDraft = useAppStore((s) => s.composerDrafts[convKey] ?? "");

  const currentMessages = isPal
    ? pal
      ? palMessages[pal.id] ?? []
      : []
    : messages;
  const streamingText = isPal
    ? pal
      ? streaming[pal.id]?.text
      : undefined
    : streaming.assistant?.text;

  const isStreaming = Boolean(streamingText);
  const isBusy = isPal
    ? Boolean(pal && (pal.status === "busy" || pal.status === "starting"))
    : Boolean(status?.busy);
  const queued = isPal ? pal?.queued : status?.queued;
  const rewindTarget = rewindTargets[convKey] ?? null;

  const title = isPal ? pal?.name ?? "agent" : settings?.assistantName || "Palo";
  const typingSlash = composerDraft.trimStart().startsWith("/");
  const showSuggestions =
    !isPal &&
    !isBusy &&
    !isStreaming &&
    !rewindTarget &&
    !typingSlash &&
    suggestions.length > 0;

  const scrollToBottom = () => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  };

  const handleDragEnter = (e: React.DragEvent<HTMLElement>) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLElement>) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
  };

  const handleDragLeave = (e: React.DragEvent<HTMLElement>) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragOver(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLElement>) => {
    const files = Array.from(e.dataTransfer?.files ?? []);
    dragDepthRef.current = 0;
    setDragOver(false);
    if (files.length === 0) return;
    e.preventDefault();
    setDroppedFiles(files);
  };

  return (
    <main
      data-slot="main-sheet-card"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[var(--r-sheet)] bg-[var(--bg-sheet)] shadow-[var(--shadow-sheet)]"
    >
      {/* Subtle 5-stop solid-to-transparent top edge fade (zero blur) */}
      <div className="edge-fade-top absolute top-0 right-0 left-0 z-10 h-7" />

      {/* In-conversation floating search bar */}
      {chatSearchOpen && (
        <div className="pointer-events-none absolute top-3 right-0 left-0 z-30 flex justify-center px-4">
          <ChatSearchBar palId={pal?.id} />
        </div>
      )}

      {/* Scrollable Conversation */}
      <div ref={scrollRef} className="soft-scroll flex-1 overflow-y-auto">
        <MessageList
          convKey={convKey}
          messages={currentMessages}
          streamingText={streamingText}
          palId={pal?.id}
          scrollContainerRef={scrollRef}
          hasMoreHistory={Boolean(hasMoreHistory[convKey])}
          loadingHistory={Boolean(loadingHistory[convKey])}
          onLoadOlder={() => void loadOlderHistory(pal?.id)}
          onShowScrollBottomChange={setShowScrollBottom}
          emptyHint={isPal ? `给「${title}」发句话开始任务` : "向 Palo 说点什么"}
        />
      </div>

      {/* 5-stop solid-to-transparent bottom edge fade (zero blur) */}
      <div className="edge-fade-bottom absolute right-0 bottom-0 left-0 z-10 h-24" />

      {/* Full-width Concentric Bottom Stack */}
      <div className="pointer-events-none absolute right-0 bottom-0 left-0 z-20 flex flex-col gap-1.5 px-2 pb-2">
        {showScrollBottom && (
          <div className="flex justify-center pb-0.5">
            <Button
              type="button"
              size="xs"
              variant="secondary"
              data-slot="scroll-to-bottom"
              onClick={scrollToBottom}
              className="pointer-events-auto gap-1 bg-[var(--bg-composer)] px-3 text-[11.5px] text-[var(--ink-primary)] shadow-[var(--shadow-popover)] ring-1 ring-[var(--ring-subtle)] hover:bg-[var(--bg-hover)]"
            >
              <ArrowDown className="size-3" />
              回到底部
            </Button>
          </div>
        )}
        <div className="pointer-events-auto flex flex-col gap-1.5">
          {rewindTarget ? (
            <RewindPanel
              convKey={convKey}
              palId={pal?.id}
              target={rewindTarget}
            />
          ) : (
            <>
              {isPal && pal && <NextUpBar palId={pal.id} />}
              {showSuggestions && (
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
                        className="cursor-pointer py-1 text-[12px] font-medium text-[var(--ink-secondary)] transition-colors hover:text-[var(--accent)]"
                      >
                        {sug.label || sug.text}
                      </button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label="忽略建议"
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
                palId={pal?.id}
                variant="main"
                isBusy={isBusy}
                isStreaming={isStreaming}
                queued={queued}
                externalFiles={droppedFiles}
                onExternalFilesConsumed={() => setDroppedFiles([])}
                placeholder={isPal ? `告诉 ${title} 要做什么…` : `和 ${title} 说点什么…`}
                onSend={(text, opts) =>
                  isPal && pal
                    ? sendPalMessage(pal.id, text, opts)
                    : sendAssistantMessage(text, opts)
                }
                onStop={() => (isPal && pal ? stopPal(pal.id) : stopAssistant())}
                onHandleNow={() => handleNow(pal?.id)}
                onWithdrawQueued={(qid) => withdrawQueued(qid, pal?.id)}
              />
            </>
          )}
        </div>
      </div>

      {/* Solid Soft Minimal file drop overlay (zero blur) */}
      {dragOver && (
        <div className="pointer-events-none absolute inset-2 z-40 flex items-center justify-center rounded-[22px] border-2 border-dashed border-[var(--accent)] bg-[var(--bg-sheet)]/95">
          <div className="flex flex-col items-center gap-2 text-[var(--accent)]">
            <Upload className="size-7" />
            <p className="text-[14px] font-semibold">松开即可添加到附件</p>
          </div>
        </div>
      )}
    </main>
  );
}
