import * as React from "react";
import { Bell, Check, Keyboard, Minus, Moon, Plus, Sun } from "lucide-react";
import { PaloMark } from "@/components/PaloMark";
import { Button } from "@/components/ui/button";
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
import { useI18n } from "@/i18n";
import { formatShortcut } from "@/lib/shortcuts";
import { getNotificationPermission } from "@/lib/notifications";
import { cn } from "@/lib/utils";
import { useAppStore, type FontScale } from "@/store/appStore";
import { THEME_PRESETS } from "@/theme/themes";

const FOLD_DAY_OPTIONS = [0, 3, 7, 14, 30] as const;

export function SettingsDialog() {
  const open = useAppStore((s) => s.settingsOpen);
  const setOpen = useAppStore((s) => s.setSettingsOpen);
  const setShortcutsOpen = useAppStore((s) => s.setShortcutsOpen);
  const colorMode = useAppStore((s) => s.colorMode);
  const setColorMode = useAppStore((s) => s.setColorMode);
  const themeId = useAppStore((s) => s.themeId);
  const setThemeId = useAppStore((s) => s.setThemeId);
  const fontScale = useAppStore((s) => s.fontScale);
  const setFontScale = useAppStore((s) => s.setFontScale);
  const notificationsEnabled = useAppStore((s) => s.notificationsEnabled);
  const setNotificationsEnabled = useAppStore((s) => s.setNotificationsEnabled);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const { t } = useI18n();

  const [nameDraft, setNameDraft] = React.useState(settings?.assistantName ?? "Palo");
  const [notifPerm, setNotifPerm] = React.useState(() => getNotificationPermission());

  React.useEffect(() => {
    if (open) {
      if (settings?.assistantName) setNameDraft(settings.assistantName);
      setNotifPerm(getNotificationPermission());
    }
  }, [open, settings?.assistantName]);

  const handleNameBlur = () => {
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== settings?.assistantName) {
      void updateSettings({ assistantName: trimmed });
    }
  };

  const handleToggleNotifications = async (checked: boolean) => {
    if (!checked) {
      setNotificationsEnabled(false);
      return;
    }
    const perm = getNotificationPermission();
    setNotifPerm(perm);
    if (perm === "unsupported") {
      setNotificationsEnabled(false);
      return;
    }
    if (perm === "default" && typeof Notification !== "undefined") {
      try {
        const result = await Notification.requestPermission();
        setNotifPerm(result);
        setNotificationsEnabled(result === "granted");
      } catch {
        setNotificationsEnabled(false);
      }
      return;
    }
    setNotificationsEnabled(perm === "granted");
  };

  const maxAwake = settings?.maxAwake ?? 4;
  const foldDays = settings?.foldDays ?? 7;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        data-slot="settings-dialog"
        className="w-[calc(100%-2rem)] sm:max-w-[500px]"
      >
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)]">
              <PaloMark size={26} />
            </div>
            <div>
              <DialogTitle>{t("settings.title")}</DialogTitle>
              <DialogDescription>{t("settings.desc")}</DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="soft-scroll max-h-[70vh] space-y-4 overflow-y-auto pr-1">
          {/* Appearance: Light / Dark */}
          <div className="space-y-1.5">
            <p className="text-[12px]/[18px] font-semibold text-[var(--ink-secondary)]">
              {t("settings.appearance")}
            </p>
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
                {t("settings.light")}
              </ToggleGroupItem>
              <ToggleGroupItem value="dark" size="lg" className="w-full gap-2">
                <Moon className="size-4" />
                {t("settings.dark")}
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          {/* Exact 9 assistant theme presets */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <p className="text-[12px]/[18px] font-semibold text-[var(--ink-secondary)]">
                {t("settings.accent")}
              </p>
              <span className="text-[11px]/[16px] text-[var(--ink-tertiary)]">
                {THEME_PRESETS.find((p) => p.id === themeId)?.name}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-2 rounded-[18px] bg-[var(--bg-subtle)] p-2.5">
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
                    className="group flex cursor-pointer flex-col items-center gap-1 rounded-[12px] py-1 transition-colors outline-none hover:bg-[var(--bg-hover)] focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)] active:scale-95"
                  >
                    <span
                      className="flex h-7 w-7 items-center justify-center rounded-full transition-transform duration-150 group-hover:scale-105"
                      style={{
                        background: `linear-gradient(135deg, ${swatch} 0%, ${preset.partner} 100%)`,
                        boxShadow: selected
                          ? `0 0 0 2px var(--bg-subtle), 0 0 0 4px ${swatch}`
                          : "none",
                      }}
                    >
                      {selected && <Check className="h-3.5 w-3.5 stroke-[2.5] text-white" />}
                    </span>
                    <span
                      className={cn(
                        "text-[11px]/[16px]",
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

          {/* Language & Font Size */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <p className="text-[12px]/[18px] font-semibold text-[var(--ink-secondary)]">
                {t("settings.language")}
              </p>
              <ToggleGroup
                type="single"
                value={settings?.language || "auto"}
                onValueChange={(val) => {
                  if (val === "auto" || val === "zh" || val === "en") {
                    void updateSettings({ language: val === "auto" ? "" : val });
                  }
                }}
                className="grid w-full grid-cols-3"
              >
                <ToggleGroupItem
                  value="auto"
                  data-slot="settings-lang-auto"
                  className="px-1 text-[11px]/[16px]"
                >
                  {t("settings.langAuto")}
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="zh"
                  data-slot="settings-lang-zh"
                  className="px-1 text-[11px]/[16px]"
                >
                  {t("settings.langZh")}
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="en"
                  data-slot="settings-lang-en"
                  className="px-1 text-[11px]/[16px]"
                >
                  {t("settings.langEn")}
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div className="space-y-1.5">
              <p className="text-[12px]/[18px] font-semibold text-[var(--ink-secondary)]">
                {t("settings.fontSize")}
              </p>
              <ToggleGroup
                type="single"
                value={fontScale}
                onValueChange={(val) => {
                  if (val === "compact" || val === "default" || val === "large") {
                    setFontScale(val as FontScale);
                  }
                }}
                className="grid w-full grid-cols-3"
              >
                <ToggleGroupItem
                  value="compact"
                  data-slot="settings-font-compact"
                  className="px-1 text-[11px]/[16px]"
                >
                  {t("settings.fontCompact")}
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="default"
                  data-slot="settings-font-default"
                  className="px-1 text-[11px]/[16px]"
                >
                  {t("settings.fontDefault")}
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="large"
                  data-slot="settings-font-large"
                  className="px-1 text-[11px]/[16px]"
                >
                  {t("settings.fontLarge")}
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
          </div>

          {/* Assistant name */}
          <div className="space-y-1.5">
            <label
              htmlFor="assistant-name"
              className="block text-[12px]/[18px] font-semibold text-[var(--ink-secondary)]"
            >
              {t("settings.assistantName")}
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

          {/* Session management: foldDays & maxAwake */}
          {settings && (
            <div className="space-y-3 rounded-[18px] bg-[var(--bg-subtle)] p-3.5">
              <p className="text-[12px]/[18px] font-semibold text-[var(--ink-secondary)]">
                {t("settings.sessions")}
              </p>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[13px]/[20px] font-medium text-[var(--ink-primary)]">
                      {t("settings.foldDays")}
                    </p>
                    <p className="text-[11px]/[16px] text-[var(--ink-tertiary)]">
                      {t("settings.foldDaysHint")}
                    </p>
                  </div>
                </div>
                <ToggleGroup
                  type="single"
                  value={String(foldDays)}
                  onValueChange={(val) => {
                    if (!val) return;
                    const n = Number(val);
                    if (Number.isFinite(n)) void updateSettings({ foldDays: n });
                  }}
                  className="grid w-full grid-cols-5 bg-[var(--bg-sheet)]/70"
                >
                  {FOLD_DAY_OPTIONS.map((d) => (
                    <ToggleGroupItem
                      key={d}
                      value={String(d)}
                      data-slot={`settings-fold-${d}`}
                      className="px-1 text-[11px]/[16px] tabular-nums"
                    >
                      {d === 0 ? t("common.never") : t("common.days", { n: d })}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <div>
                  <p className="text-[13px]/[20px] font-medium text-[var(--ink-primary)]">
                    {t("settings.maxAwake")}
                  </p>
                  <p className="text-[11px]/[16px] text-[var(--ink-tertiary)]">
                    {t("settings.maxAwakeHint")}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--bg-sheet)] p-0.5 shadow-[var(--shadow-tab)]">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    data-slot="settings-max-awake-dec"
                    aria-label="减少同时唤醒上限"
                    disabled={maxAwake <= 1}
                    onClick={() => void updateSettings({ maxAwake: Math.max(1, maxAwake - 1) })}
                  >
                    <Minus className="size-3" />
                  </Button>
                  <span
                    data-slot="settings-max-awake-val"
                    className="min-w-6 text-center text-[12px]/[18px] font-semibold tabular-nums text-[var(--ink-primary)]"
                  >
                    {maxAwake}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    data-slot="settings-max-awake-inc"
                    aria-label="增加同时唤醒上限"
                    disabled={maxAwake >= 12}
                    onClick={() => void updateSettings({ maxAwake: Math.min(12, maxAwake + 1) })}
                  >
                    <Plus className="size-3" />
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Desktop Notifications */}
          <div className="space-y-1.5 rounded-[16px] bg-[var(--bg-subtle)] px-3.5 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <Bell className="size-3.5 shrink-0 text-[var(--ink-secondary)]" />
                <div className="min-w-0">
                  <p className="text-[13px]/[20px] font-medium text-[var(--ink-primary)]">
                    {t("settings.notifications")}
                  </p>
                  <p className="text-[11px]/[16px] text-[var(--ink-tertiary)]">
                    {notifPerm === "unsupported"
                      ? t("settings.notificationsUnsupported")
                      : notifPerm === "denied"
                        ? t("settings.notificationsDenied")
                        : t("settings.notificationsHint")}
                  </p>
                </div>
              </div>
              <Switch
                aria-label={t("settings.notifications")}
                disabled={notifPerm === "unsupported" || notifPerm === "denied"}
                checked={notificationsEnabled && notifPerm === "granted"}
                onCheckedChange={(checked) => void handleToggleNotifications(checked)}
              />
            </div>
          </div>

          {/* Credit guard toggle */}
          {settings && (
            <div className="flex items-center justify-between gap-3 rounded-[16px] bg-[var(--bg-subtle)] px-3.5 py-2.5">
              <div>
                <p className="text-[13px]/[20px] font-medium text-[var(--ink-primary)]">
                  {t("settings.useCredit")}
                </p>
                <p className="text-[11px]/[16px] text-[var(--ink-tertiary)]">
                  {t("settings.useCreditHint")}
                </p>
              </div>
              <Switch
                aria-label={t("settings.useCredit")}
                checked={settings.useCredit}
                onCheckedChange={(checked) => void updateSettings({ useCredit: checked })}
              />
            </div>
          )}

          {/* Host version & update */}
          <HostUpdateSection />

          {/* Shortcuts footer entry */}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setShortcutsOpen(true);
            }}
            className="flex w-full cursor-pointer items-center justify-between rounded-[16px] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
          >
            <span className="flex items-center gap-2 text-[13px]/[20px] font-medium text-[var(--ink-primary)]">
              <Keyboard className="size-3.5 text-[var(--ink-secondary)]" />
              {t("settings.shortcuts")}
            </span>
            <kbd className="inline-flex h-5 items-center rounded-[6px] bg-[var(--bg-sheet)] px-1.5 font-mono text-[11px]/[16px] text-[var(--ink-tertiary)] shadow-[var(--shadow-tab)]">
              {formatShortcut(["mod", "/"])}
            </kbd>
          </button>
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
  const { t } = useI18n();

  const canApply = hostUpdateState.result?.status === "available";

  return (
    <div
      data-slot="host-update-section"
      className="space-y-2 rounded-[16px] bg-[var(--bg-subtle)] px-3.5 py-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-[13px]/[20px] font-medium text-[var(--ink-primary)]">
            {t("settings.hostVersion", { ver: hostVersion ? `v${hostVersion}` : "—" })}
          </p>
          <p className="text-[11px]/[16px] text-[var(--ink-tertiary)]">
            {connectionMode === "demo"
              ? t("settings.hostDemo")
              : connectionMode === "local"
                ? t("settings.hostLocal")
                : t("settings.hostPaired")}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {canApply && (
            <button
              type="button"
              disabled={!connected || hostUpdateState.checking}
              onClick={() => void checkHostUpdate(false)}
              className="cursor-pointer rounded-full bg-[var(--accent)] px-3 py-1 text-[12px]/[16px] font-medium text-[var(--ink-on-accent)] transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {t("settings.updateNow")}
            </button>
          )}
          <button
            type="button"
            data-slot="host-update-check-btn"
            disabled={!connected || hostUpdateState.checking}
            onClick={() => void checkHostUpdate(true)}
            className="cursor-pointer rounded-full bg-[var(--bg-sheet)] px-3 py-1 text-[12px]/[16px] font-medium text-[var(--ink-primary)] shadow-[var(--shadow-tab)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50"
          >
            {hostUpdateState.checking ? t("settings.checking") : t("settings.checkUpdate")}
          </button>
        </div>
      </div>

      {hostUpdateState.result && (
        <p data-slot="host-update-status" className="text-[11px]/[16px] text-[var(--ink-secondary)]">
          {hostUpdateState.result.detail ||
            (hostUpdateState.result.status === "latest"
              ? t("settings.updateLatest", { ver: hostUpdateState.result.current })
              : hostUpdateState.result.status === "available"
                ? t("settings.updateAvailable", { ver: hostUpdateState.result.latest ?? "" })
                : hostUpdateState.result.status === "staged"
                  ? t("settings.updateStaged", { ver: hostUpdateState.result.latest ?? "" })
                  : hostUpdateState.result.status)}
        </p>
      )}
      {hostUpdateState.error && (
        <p className="text-[11px]/[16px] text-[var(--status-danger)]">
          {hostUpdateState.error}
        </p>
      )}
    </div>
  );
}
