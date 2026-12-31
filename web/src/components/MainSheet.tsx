import { ChatSearchBar } from "@/components/chat/ChatSearchBar";
import { ConversationSurface } from "@/components/ConversationSurface";
import { useI18n } from "@/i18n";
import { useAppStore } from "@/store/appStore";

export function MainSheet() {
  const activeView = useAppStore((s) => s.activeView);
  const settings = useAppStore((s) => s.settings);
  const status = useAppStore((s) => s.status);
  const messages = useAppStore((s) => s.messages);
  const palMessages = useAppStore((s) => s.palMessages);
  const streaming = useAppStore((s) => s.streaming);
  const pals = useAppStore((s) => s.pals);
  const chatSearchOpen = useAppStore((s) => s.chatSearchOpen);
  const hasMoreHistory = useAppStore((s) => s.hasMoreHistory);
  const loadingHistory = useAppStore((s) => s.loadingHistory);
  const { t } = useI18n();

  const sendAssistantMessage = useAppStore((s) => s.sendAssistantMessage);
  const sendPalMessage = useAppStore((s) => s.sendPalMessage);
  const stopAssistant = useAppStore((s) => s.stopAssistant);
  const stopPal = useAppStore((s) => s.stopPal);
  const handleNow = useAppStore((s) => s.handleNow);
  const withdrawQueued = useAppStore((s) => s.withdrawQueued);
  const loadOlderHistory = useAppStore((s) => s.loadOlderHistory);

  const isPal = activeView.kind === "pal";
  const pal = isPal ? pals.find((p) => p.id === activeView.palId) : undefined;
  const convKey = isPal && pal ? pal.id : "assistant";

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
  const title = isPal ? pal?.name ?? "agent" : settings?.assistantName || "Palo";

  return (
    <main
      data-slot="main-sheet-card"
      className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[var(--r-sheet)] bg-[var(--bg-sheet)] shadow-[var(--shadow-sheet)]"
    >
      {/* In-conversation floating search bar */}
      {chatSearchOpen && (
        <div className="pointer-events-none absolute top-3 right-0 left-0 z-30 flex justify-center px-4">
          <ChatSearchBar palId={pal?.id} />
        </div>
      )}

      <ConversationSurface
        convKey={convKey}
        palId={pal?.id}
        variant="main"
        messages={currentMessages}
        streamingText={streamingText}
        title={title}
        isBusy={isBusy}
        isStreaming={isStreaming}
        queued={queued}
        showSuggestions={!isPal}
        hasMoreHistory={Boolean(hasMoreHistory[convKey])}
        loadingHistory={Boolean(loadingHistory[convKey])}
        onLoadOlder={() => void loadOlderHistory(pal?.id)}
        emptyHint={
          isPal
            ? t("chat.emptyPal", { name: title })
            : t("chat.emptyAssistant", { name: title })
        }
        onSend={(text, opts) =>
          isPal && pal
            ? sendPalMessage(pal.id, text, opts)
            : sendAssistantMessage(text, opts)
        }
        onStop={() => (isPal && pal ? stopPal(pal.id) : stopAssistant())}
        onHandleNow={() => handleNow(pal?.id)}
        onWithdrawQueued={(qid) => withdrawQueued(qid, pal?.id)}
      />
    </main>
  );
}
