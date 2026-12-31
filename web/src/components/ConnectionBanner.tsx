import { AlertTriangle, Gauge, KeyRound, RefreshCw, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import { useAppStore } from "@/store/appStore";

function formatClockTime(ts: number | undefined, lang: "zh" | "en"): string {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleTimeString(lang === "en" ? "en-US" : "zh-CN", {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function ConnectionBanner() {
  const connectionMode = useAppStore((s) => s.connectionMode);
  const connectionState = useAppStore((s) => s.connectionState);
  const connectionError = useAppStore((s) => s.connectionError);
  const hostName = useAppStore((s) => s.hostName);
  const status = useAppStore((s) => s.status);
  const usage = useAppStore((s) => s.usage);
  const reconnectNow = useAppStore((s) => s.reconnectNow);
  const switchToDemoMode = useAppStore((s) => s.switchToDemoMode);
  const setPairingOpen = useAppStore((s) => s.setPairingOpen);
  const openLoginDialog = useAppStore((s) => s.openLoginDialog);
  const setDevicesOpen = useAppStore((s) => s.setDevicesOpen);
  const { lang, t } = useI18n();

  const showConnection =
    connectionState === "reconnecting" ||
    connectionState === "offline" ||
    connectionState === "rejected";
  const authExpired = status?.auth?.state === "expired";
  const creditGuard = !authExpired && Boolean(usage?.guard);

  if (!showConnection && !authExpired && !creditGuard) return null;

  return (
    <div className="flex shrink-0 flex-col gap-1.5 px-1">
      {showConnection && (
        <div
          data-slot="connection-banner"
          className="flex items-center justify-between gap-3 rounded-full bg-[var(--status-danger-bg)] px-3.5 py-1.5 text-[12px]/[18px] text-[var(--status-danger)]"
        >
          <div className="flex min-w-0 items-center gap-2">
            {connectionState === "rejected" ? (
              <AlertTriangle className="size-3.5 shrink-0" />
            ) : (
              <WifiOff className="size-3.5 shrink-0" />
            )}
            <span className="truncate font-medium">
              {connectionState === "rejected"
                ? t("banner.rejected", {
                    host: hostName,
                    reason: connectionError || t("banner.rejectedFallback"),
                  })
                : connectionState === "reconnecting"
                  ? t("banner.reconnecting", { host: hostName })
                  : t("banner.offline", { host: hostName })}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {connectionState !== "rejected" && (
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => void reconnectNow()}
                className="h-6 gap-1 px-2.5 text-[11px]/[16px]"
              >
                <RefreshCw className="size-3" />
                {t("banner.reconnect")}
              </Button>
            )}
            {(connectionMode === "paired" || connectionMode === "local") && (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={() => setPairingOpen(true)}
                  className="h-6 px-2.5 text-[11px]/[16px]"
                >
                  {connectionMode === "local"
                    ? t("banner.switchConnection")
                    : t("banner.repair")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => void switchToDemoMode()}
                  className="h-6 px-2.5 text-[11px]/[16px] text-[var(--status-danger)] hover:bg-[var(--bg-sheet)]/50"
                >
                  {t("banner.backToDemo")}
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      {authExpired && (
        <div
          data-slot="auth-expired-banner"
          className="flex items-center justify-between gap-3 rounded-full bg-[var(--status-waiting)]/14 px-3.5 py-1.5 text-[12px]/[18px] text-[var(--ink-primary)]"
        >
          <div className="flex min-w-0 items-center gap-2">
            <KeyRound className="size-3.5 shrink-0 text-[var(--status-waiting)]" />
            <span className="truncate font-medium">
              {status?.auth?.signedOut ? t("banner.signedOut") : t("banner.authExpired")}
              {status?.auth?.stopped?.agents?.length
                ? ` · ${t("banner.agentsPaused", { n: status.auth.stopped.agents.length })}`
                : ""}
              {status?.auth?.since
                ? ` (${t("banner.since", { time: formatClockTime(status.auth.since, lang) })})`
                : ""}
            </span>
          </div>
          <Button
            type="button"
            size="xs"
            onClick={() => openLoginDialog("again")}
            className="h-6 shrink-0 px-3 text-[11px]/[16px]"
          >
            {t("banner.relogin")}
          </Button>
        </div>
      )}

      {creditGuard && usage?.guard && (
        <div
          data-slot="credit-guard-banner"
          className="flex items-center justify-between gap-3 rounded-full bg-[var(--accent-soft)] px-3.5 py-1.5 text-[12px]/[18px] text-[var(--ink-primary)]"
        >
          <div className="flex min-w-0 items-center gap-2">
            <Gauge className="size-3.5 shrink-0 text-[var(--accent)]" />
            <span className="truncate font-medium">
              {t("banner.creditGuard", {
                window:
                  usage.guard.kind === "session"
                    ? t("banner.creditWindow5h")
                    : t("banner.creditWindowWeek"),
                used: usage.guard.used,
              })}
              {usage.guard.resetsAt
                ? ` (${t("banner.creditResetAt", { time: formatClockTime(usage.guard.resetsAt, lang) })})`
                : ""}
            </span>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => setDevicesOpen(true)}
            className="h-6 shrink-0 px-3 text-[11px]/[16px]"
          >
            {t("banner.viewQuota")}
          </Button>
        </div>
      )}
    </div>
  );
}
