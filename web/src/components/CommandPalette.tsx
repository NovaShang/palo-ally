import * as React from "react";
import {
  Archive,
  FolderKanban,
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
  const setDevicesOpen = useAppStore((s) => s.setDevicesOpen);
  const setArchivedOpen = useAppStore((s) => s.setArchivedOpen);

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
      title="命令面板"
      description="快速跳转对话、工作区或执行操作"
    >
      <CommandInput placeholder="搜索工作区、agent 或快捷操作…" />
      <CommandList>
        <CommandEmpty>没有找到匹配的项目</CommandEmpty>

        <CommandGroup heading="跳转">
          <CommandItem
            value={`palo ${assistantName} 助理 对话`}
            onSelect={() => run(selectAssistant)}
          >
            <PaloMark size={16} />
            <span>{assistantName}</span>
            <CommandShortcut>主助理</CommandShortcut>
          </CommandItem>

          {workspaces.map((ws) => (
            <CommandItem
              key={ws.id}
              value={`工作区 ${ws.name}`}
              onSelect={() => run(() => selectWorkspace(ws.id))}
            >
              <FolderKanban />
              <span>{workspaceTitle(ws, pals)}</span>
              <CommandShortcut>{ws.memberIds.length} 屏</CommandShortcut>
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
              <span className="ml-auto truncate font-mono text-[11px] text-[var(--ink-tertiary)]">
                {pal.cwd.split("/").pop()}
              </span>
            </CommandItem>
          ))}
        </CommandGroup>

        <CommandSeparator />

        <CommandGroup heading="操作">
          <CommandItem
            value="新建 agent"
            onSelect={() => run(() => openCreateDialog("pal"))}
          >
            <Plus />
            <span>新建 agent</span>
          </CommandItem>
          <CommandItem
            value="新建工作区"
            onSelect={() => run(() => openCreateDialog("workspace"))}
          >
            <FolderKanban />
            <span>新建工作区</span>
          </CommandItem>
          <CommandItem
            value={colorMode === "dark" ? "切换到浅色外观 light" : "切换到深色外观 dark"}
            onSelect={() =>
              run(() => setColorMode(colorMode === "dark" ? "light" : "dark"))
            }
          >
            {colorMode === "dark" ? <Sun /> : <Moon />}
            <span>{colorMode === "dark" ? "切换到浅色外观" : "切换到深色外观"}</span>
          </CommandItem>
          <CommandItem value="切换侧边栏" onSelect={() => run(toggleSidebar)}>
            <PanelLeft />
            <span>切换侧边栏</span>
            <CommandShortcut>⌘B</CommandShortcut>
          </CommandItem>
          <CommandItem value="切换右侧面板" onSelect={() => run(toggleInspector)}>
            <PanelRight />
            <span>切换右侧面板</span>
            <CommandShortcut>⌘I</CommandShortcut>
          </CommandItem>
          <CommandItem value="设备 额度" onSelect={() => run(() => setDevicesOpen(true))}>
            <Laptop />
            <span>设备与额度</span>
          </CommandItem>
          <CommandItem value="已归档" onSelect={() => run(() => setArchivedOpen(true))}>
            <Archive />
            <span>已归档</span>
          </CommandItem>
          <CommandItem value="设置 主题" onSelect={() => run(() => setSettingsOpen(true))}>
            <Settings />
            <span>设置</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
