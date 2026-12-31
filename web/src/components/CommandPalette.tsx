import * as React from "react";
import {
  Archive,
  FolderKanban,
  Keyboard,
  Laptop,
  Moon,
  PanelLeft,
  PanelRight,
  Plus,
  Settings,
  Sun,
} from "lucide-react";
import { PaloMark } from "@/components/PaloMark";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { useI18n } from "@/i18n";
import { formatShortcut } from "@/lib/shortcuts";
import { workspaceTitle } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";

export function CommandPalette() {
  const [open, setOpen] = React.useState(false);

  const settings = useAppStore((s) => s.settings);
  const pals = useAppStore((s) => s.pals);
  const workspaces = useAppStore((s) => s.workspaces);
  const colorMode = useAppStore((s) => s.colorMode);

  const selectAssistant = useAppStore((s) => s.selectAssistant);
  const selectWorkspace = useAppStore((s) => s.selectWorkspace);
  const selectPal = useAppStore((s) => s.selectPal);
  const setColorMode = useAppStore((s) => s.setColorMode);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const toggleInspector = useAppStore((s) => s.toggleInspector);
  const openCreateDialog = useAppStore((s) => s.openCreateDialog);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const setShortcutsOpen = useAppStore((s) => s.setShortcutsOpen);
  const setDevicesOpen = useAppStore((s) => s.setDevicesOpen);
  const setArchivedOpen = useAppStore((s) => s.setArchivedOpen);
  const { t } = useI18n();

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const run = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  const assistantName = settings?.assistantName || "Palo";

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title={t("cmd.title")}
      description={t("cmd.desc")}
    >
      <CommandInput placeholder={t("cmd.placeholder")} />
      <CommandList>
        <CommandEmpty>{t("cmd.empty")}</CommandEmpty>

        <CommandGroup heading={t("cmd.group.jump")}>
          <CommandItem
            value={`palo ${assistantName} 助理 对话 assistant`}
            onSelect={() => run(selectAssistant)}
          >
            <PaloMark size={16} />
            <span>{assistantName}</span>
            <CommandShortcut>{t("cmd.assistantTag")}</CommandShortcut>
          </CommandItem>

          {workspaces.map((ws) => (
            <CommandItem
              key={ws.id}
              value={`工作区 workspace ${ws.name}`}
              onSelect={() => run(() => selectWorkspace(ws.id))}
            >
              <FolderKanban />
              <span>{workspaceTitle(ws, pals)}</span>
              <CommandShortcut>{t("common.screens", { n: ws.memberIds.length })}</CommandShortcut>
            </CommandItem>
          ))}

          {pals.map((pal) => (
            <CommandItem
              key={pal.id}
              value={`agent ${pal.name} ${pal.cwd}`}
              onSelect={() => run(() => selectPal(pal.id))}
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{
                  backgroundColor:
                    pal.attention === "waiting"
                      ? "var(--status-waiting)"
                      : pal.attention === "working"
                        ? "var(--status-working)"
                        : pal.attention === "done"
                          ? "var(--status-done)"
                          : "var(--status-idle)",
                }}
              />
              <span>{pal.name}</span>
              <span className="ml-auto truncate font-mono text-[11px]/[16px] text-[var(--ink-tertiary)]">
                {pal.cwd.split("/").pop()}
              </span>
            </CommandItem>
          ))}
        </CommandGroup>

        <CommandSeparator />

        <CommandGroup heading={t("cmd.group.actions")}>
          <CommandItem
            value="新建 agent new agent"
            onSelect={() => run(() => openCreateDialog("pal"))}
          >
            <Plus />
            <span>{t("cmd.newAgent")}</span>
            <CommandShortcut>{formatShortcut(["alt", "N"])}</CommandShortcut>
          </CommandItem>
          <CommandItem
            value="新建工作区 new workspace"
            onSelect={() => run(() => openCreateDialog("workspace"))}
          >
            <FolderKanban />
            <span>{t("cmd.newWorkspace")}</span>
            <CommandShortcut>{formatShortcut(["alt", "shift", "N"])}</CommandShortcut>
          </CommandItem>
          <CommandItem
            value={colorMode === "dark" ? "切换到浅色外观 light" : "切换到深色外观 dark"}
            onSelect={() =>
              run(() => setColorMode(colorMode === "dark" ? "light" : "dark"))
            }
          >
            {colorMode === "dark" ? <Sun /> : <Moon />}
            <span>{colorMode === "dark" ? t("cmd.toLight") : t("cmd.toDark")}</span>
          </CommandItem>
          <CommandItem
            value="切换侧边栏 toggle sidebar"
            onSelect={() => run(toggleSidebar)}
          >
            <PanelLeft />
            <span>{t("cmd.toggleSidebar")}</span>
            <CommandShortcut>{formatShortcut(["mod", "B"])}</CommandShortcut>
          </CommandItem>
          <CommandItem
            value="切换右侧面板 toggle inspector"
            onSelect={() => run(toggleInspector)}
          >
            <PanelRight />
            <span>{t("cmd.toggleInspector")}</span>
            <CommandShortcut>{formatShortcut(["mod", "I"])}</CommandShortcut>
          </CommandItem>
          <CommandItem
            value="设备 额度 devices usage"
            onSelect={() => run(() => setDevicesOpen(true))}
          >
            <Laptop />
            <span>{t("cmd.devices")}</span>
          </CommandItem>
          <CommandItem
            value="已归档 archived"
            onSelect={() => run(() => setArchivedOpen(true))}
          >
            <Archive />
            <span>{t("cmd.archived")}</span>
          </CommandItem>
          <CommandItem
            value="快捷键 keyboard shortcuts"
            onSelect={() => run(() => setShortcutsOpen(true))}
          >
            <Keyboard />
            <span>{t("cmd.shortcuts")}</span>
            <CommandShortcut>{formatShortcut(["mod", "/"])}</CommandShortcut>
          </CommandItem>
          <CommandItem
            value="设置 主题 settings theme"
            onSelect={() => run(() => setSettingsOpen(true))}
          >
            <Settings />
            <span>{t("cmd.settings")}</span>
            <CommandShortcut>{formatShortcut(["mod", ","])}</CommandShortcut>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
