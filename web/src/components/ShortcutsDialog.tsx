import { Keyboard } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n, type MessageKey } from "@/i18n";
import { useAppStore } from "@/store/appStore";

interface ShortcutItem {
  labelKey: MessageKey;
  keys: string[];
}

interface ShortcutGroup {
  titleKey: MessageKey;
  items: ShortcutItem[];
}

const GROUPS: ShortcutGroup[] = [
  {
    titleKey: "shortcuts.group.nav",
    items: [
      { labelKey: "shortcuts.item.palette", keys: ["⌘", "K"] },
      { labelKey: "shortcuts.item.sidebar", keys: ["⌘", "B"] },
      { labelKey: "shortcuts.item.inspector", keys: ["⌘", "I"] },
      { labelKey: "shortcuts.item.settings", keys: ["⌘", ","] },
      { labelKey: "shortcuts.item.shortcuts", keys: ["⌘", "/"] },
      { labelKey: "shortcuts.item.escape", keys: ["Esc"] },
    ],
  },
  {
    titleKey: "shortcuts.group.chat",
    items: [
      { labelKey: "shortcuts.item.newAgent", keys: ["⌘", "N"] },
      { labelKey: "shortcuts.item.newWorkspace", keys: ["⌘", "⇧", "N"] },
      { labelKey: "shortcuts.item.search", keys: ["⌘", "F"] },
    ],
  },
  {
    titleKey: "shortcuts.group.inspector",
    items: [
      { labelKey: "shortcuts.item.tabPending", keys: ["⌘", "1"] },
      { labelKey: "shortcuts.item.tabLibrary", keys: ["⌘", "2"] },
      { labelKey: "shortcuts.item.tabBacklog", keys: ["⌘", "3"] },
      { labelKey: "shortcuts.item.tabFiles", keys: ["⌘", "4"] },
    ],
  },
];

export function ShortcutsDialog() {
  const open = useAppStore((s) => s.shortcutsOpen);
  const setOpen = useAppStore((s) => s.setShortcutsOpen);
  const { t } = useI18n();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        data-slot="shortcuts-dialog"
        className="w-[calc(100%-2rem)] sm:max-w-[540px]"
      >
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)]">
              <Keyboard className="size-4 text-[var(--accent)]" />
            </div>
            <div>
              <DialogTitle>{t("shortcuts.title")}</DialogTitle>
              <DialogDescription>{t("shortcuts.desc")}</DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="soft-scroll max-h-[76vh] space-y-3 overflow-y-auto pr-0.5">
          {GROUPS.map((group) => (
            <div key={group.titleKey} className="space-y-1">
              <p className="px-1 text-[11px]/[16px] font-semibold tracking-wide text-[var(--ink-tertiary)]">
                {t(group.titleKey)}
              </p>
              <div className="divide-y divide-[var(--divider-soft)] rounded-[18px] bg-[var(--bg-subtle)] px-3.5 py-0.5">
                {group.items.map((item) => (
                  <div
                    key={item.labelKey}
                    className="flex items-center justify-between gap-3 py-1.5 text-[13px]/[20px]"
                  >
                    <span className="text-[var(--ink-primary)]">
                      {t(item.labelKey)}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      {item.keys.map((k) => (
                        <kbd
                          key={k}
                          className="inline-flex h-5 min-w-5 items-center justify-center rounded-[6px] bg-[var(--bg-sheet)] px-1.5 font-mono text-[11px]/[16px] font-medium text-[var(--ink-secondary)] shadow-[var(--shadow-tab)]"
                        >
                          {k}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
