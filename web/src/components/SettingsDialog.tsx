import * as React from "react";
import { Check, Moon, Sun } from "lucide-react";
import { PaloMark } from "@/components/PaloMark";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { THEME_PRESETS } from "@/theme/themes";

export function SettingsDialog() {
  const open = useAppStore((s) => s.settingsOpen);
  const setOpen = useAppStore((s) => s.setSettingsOpen);
  const colorMode = useAppStore((s) => s.colorMode);
  const setColorMode = useAppStore((s) => s.setColorMode);
  const themeId = useAppStore((s) => s.themeId);
  const setThemeId = useAppStore((s) => s.setThemeId);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);

  const [nameDraft, setNameDraft] = React.useState(settings?.assistantName ?? "Palo");

  React.useEffect(() => {
    if (open && settings?.assistantName) {
      setNameDraft(settings.assistantName);
    }
  }, [open, settings?.assistantName]);

  const handleNameBlur = () => {
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== settings?.assistantName) {
      void updateSettings({ assistantName: trimmed });
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--accent-soft)]">
              <PaloMark size={26} />
            </div>
            <div>
              <DialogTitle>设置</DialogTitle>
              <DialogDescription>外观与助理偏好会实时生效</DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-5 pt-1">
          {/* Appearance: Light / Dark */}
          <div className="space-y-2">
            <p className="text-[12px] font-semibold text-[var(--ink-secondary)]">外观</p>
            <ToggleGroup
              type="single"
              value={colorMode}
              onValueChange={(val) => {
                if (val === "light" || val === "dark") setColorMode(val);
              }}
              className="grid w-full grid-cols-2"
            >
              <ToggleGroupItem value="light" size="lg" className="w-full gap-2">
                <Sun className="size-4" />
                浅色
              </ToggleGroupItem>
              <ToggleGroupItem value="dark" size="lg" className="w-full gap-2">
                <Moon className="size-4" />
                深色
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          {/* Exact 9 assistant theme presets */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[12px] font-semibold text-[var(--ink-secondary)]">
                主题色
              </p>
              <span className="text-[11px] text-[var(--ink-tertiary)]">
                {THEME_PRESETS.find((t) => t.id === themeId)?.name}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-2.5 rounded-[18px] bg-[var(--bg-subtle)] p-3">
              {THEME_PRESETS.map((preset) => {
                const selected = themeId === preset.id;
                const swatch = colorMode === "dark" ? preset.dark : preset.light;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-label={preset.name}
                    aria-pressed={selected}
                    onClick={() => setThemeId(preset.id)}
                    className="group flex cursor-pointer flex-col items-center gap-1.5 rounded-[12px] py-1 transition-colors outline-none hover:bg-[var(--bg-hover)] focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)] active:scale-95"
                  >
                    <span
                      className="flex h-8 w-8 items-center justify-center rounded-full transition-transform duration-150 group-hover:scale-105"
                      style={{
                        background: `linear-gradient(135deg, ${swatch} 0%, ${preset.partner} 100%)`,
                        boxShadow: selected
                          ? `0 0 0 2px var(--bg-subtle), 0 0 0 4px ${swatch}`
                          : "none",
                      }}
                    >
                      {selected && <Check className="h-4 w-4 stroke-[2.5] text-white" />}
                    </span>
                    <span
                      className={cn(
                        "text-[11px]",
                        selected
                          ? "font-semibold text-[var(--ink-primary)]"
                          : "text-[var(--ink-tertiary)]",
                      )}
                    >
                      {preset.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Assistant name */}
          <div className="space-y-1.5">
            <label
              htmlFor="assistant-name"
              className="block text-[12px] font-semibold text-[var(--ink-secondary)]"
            >
              助理名称
            </label>
            <Input
              id="assistant-name"
              type="text"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={handleNameBlur}
              className="h-9"
            />
          </div>

          {/* Credit guard toggle */}
          {settings && (
            <div className="flex items-center justify-between gap-3 rounded-[16px] bg-[var(--bg-subtle)] px-3.5 py-2.5">
              <div>
                <p className="text-[13px] font-medium text-[var(--ink-primary)]">
                  超额时使用额外额度
                </p>
                <p className="text-[11px] text-[var(--ink-tertiary)]">
                  关闭时接近套餐上限会自动暂停，等恢复后继续
                </p>
              </div>
              <Switch
                aria-label="超额时使用额外额度"
                checked={settings.useCredit}
                onCheckedChange={(checked) => void updateSettings({ useCredit: checked })}
              />
            </div>
          )}

          {/* Host version & update */}
          <HostUpdateSection />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function HostUpdateSection() {
  const hostVersion = useAppStore((s) => s.hostVersion);
  const connectionMode = useAppStore((s) => s.connectionMode);
  const connected = useAppStore((s) => s.connected);
  const hostUpdateState = useAppStore((s) => s.hostUpdateState);
  const checkHostUpdate = useAppStore((s) => s.checkHostUpdate);

  const canApply = hostUpdateState.result?.status === "available";

  return (
    <div
      data-slot="host-update-section"
      className="space-y-2 rounded-[16px] bg-[var(--bg-subtle)] px-3.5 py-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-[13px] font-medium text-[var(--ink-primary)]">
            主机版本 {hostVersion ? `v${hostVersion}` : "—"}
          </p>
          <p className="text-[11px] text-[var(--ink-tertiary)]">
            {connectionMode === "demo" ? "演示主机" : "已配对主机"}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {canApply && (
            <button
              type="button"
              disabled={!connected || hostUpdateState.checking}
              onClick={() => void checkHostUpdate(false)}
              className="cursor-pointer rounded-full bg-[var(--accent)] px-3 py-1 text-[11.5px] font-medium text-[var(--ink-on-accent)] transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              立即更新
            </button>
          )}
          <button
            type="button"
            data-slot="host-update-check-btn"
            disabled={!connected || hostUpdateState.checking}
            onClick={() => void checkHostUpdate(true)}
            className="cursor-pointer rounded-full bg-[var(--bg-sheet)] px-3 py-1 text-[11.5px] font-medium text-[var(--ink-primary)] shadow-[var(--shadow-tab)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50"
          >
            {hostUpdateState.checking ? "检查中…" : "检查主机更新"}
          </button>
        </div>
      </div>

      {hostUpdateState.result && (
        <p data-slot="host-update-status" className="text-[11px] text-[var(--ink-secondary)]">
          {hostUpdateState.result.detail ||
            (hostUpdateState.result.status === "latest"
              ? `已经是最新版（${hostUpdateState.result.current}）`
              : hostUpdateState.result.status === "available"
                ? `发现新版本 ${hostUpdateState.result.latest ?? ""}`
                : hostUpdateState.result.status === "staged"
                  ? `新版本 ${hostUpdateState.result.latest ?? ""} 已准备好，空闲时自动重启`
                  : hostUpdateState.result.status)}
        </p>
      )}
      {hostUpdateState.error && (
        <p className="text-[11px] text-[var(--status-danger)]">
          {hostUpdateState.error}
        </p>
      )}
    </div>
  );
}
