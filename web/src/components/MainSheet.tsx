import { Composer } from "@/components/Composer";
import { MessageList } from "@/components/MessageList";
import { useAppStore } from "@/store/appStore";

export function MainSheet() {
  const activeView = useAppStore((s) => s.activeView);
  const settings = useAppStore((s) => s.settings);
  const messages = useAppStore((s) => s.messages);
  const palMessages = useAppStore((s) => s.palMessages);
  const streaming = useAppStore((s) => s.streaming);
  const pals = useAppStore((s) => s.pals);
  const sendAssistantMessage = useAppStore((s) => s.sendAssistantMessage);
  const sendPalMessage = useAppStore((s) => s.sendPalMessage);

  const isPal = activeView.kind === "pal";
  const pal = isPal ? pals.find((p) => p.id === activeView.palId) : undefined;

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

  const title = isPal ? pal?.name ?? "agent" : settings?.assistantName || "Palo";

  return (
    <main
      data-slot="main-sheet-card"
      className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[var(--r-sheet)] bg-[var(--bg-sheet)] shadow-[var(--shadow-sheet)]"
    >
      {/* Subtle 5-stop solid-to-transparent top edge fade (zero blur) */}
      <div className="edge-fade-top absolute top-0 right-0 left-0 z-10 h-7" />

      {/* Scrollable Conversation */}
      <div className="soft-scroll flex-1 overflow-y-auto">
        <MessageList
          messages={currentMessages}
          streamingText={streamingText}
          palId={pal?.id}
          emptyHint={isPal ? `给「${title}」发句话开始任务` : "向 Palo 说点什么"}
        />
      </div>

      {/* 5-stop solid-to-transparent bottom edge fade (zero blur) */}
      <div className="edge-fade-bottom absolute right-0 bottom-0 left-0 z-10 h-20" />

      {/* Full-width Concentric Composer: R28 sheet = R20 composer + 8px inset = (R15 btn + 5px pad) + 8px */}
      <div className="pointer-events-none absolute right-0 bottom-0 left-0 z-20 px-2 pb-2">
        <div className="pointer-events-auto">
          <Composer
            variant="main"
            placeholder={isPal ? `告诉 ${title} 要做什么…` : `和 ${title} 说点什么…`}
            onSend={(text) =>
              isPal && pal ? sendPalMessage(pal.id, text) : sendAssistantMessage(text)
            }
          />
        </div>
      </div>
    </main>
  );
}
