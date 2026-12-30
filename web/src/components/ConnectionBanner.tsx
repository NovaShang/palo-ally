import { AlertTriangle, Gauge, KeyRound, RefreshCw, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAppStore } from "@/store/appStore";

function formatClockTime(ts?: number): string {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleTimeString("zh-CN", {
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
          className="flex items-center justify-between gap-3 rounded-full bg-[var(--status-danger-bg)] px-3.5 py-1.5 text-[12px] text-[var(--status-danger)]"
        >
          <div className="flex min-w-0 items-center gap-2">
            {connectionState === "rejected" ? (
              <AlertTriangle className="size-3.5 shrink-0" />
            ) : (
              <WifiOff className="size-3.5 shrink-0" />
            )}
            <span className="truncate font-medium">
              {connectionState === "rejected"
                ? `与「${hostName}」的连接被拒绝：${connectionError || "设备已失效或未配对"}`
                : connectionState === "reconnecting"
                  ? `与「${hostName}」断开，正在重连…`
                  : `已断开与「${hostName}」的连接`}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {connectionState !== "rejected" && (
              <Button
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => void reconnectNow()}
                className="h-6 gap-1 px-2.5 text-[11px]"
              >
                <RefreshCw className="size-3" />
                立即重连
              </Button>
            )}
            {(connectionMode === "paired" || connectionMode === "local") && (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={() => setPairingOpen(true)}
                  className="h-6 px-2.5 text-[11px]"
                >
                  {connectionMode === "local" ? "切换连接" : "重新配对"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => void switchToDemoMode()}
                  className="h-6 px-2.5 text-[11px] text-[var(--status-danger)] hover:bg-[var(--bg-sheet)]/50"
                >
                  切回演示
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      {authExpired && (
        <div
          data-slot="auth-expired-banner"
          className="flex items-center justify-between gap-3 rounded-full bg-[var(--status-waiting)]/14 px-3.5 py-1.5 text-[12px] text-[var(--ink-primary)]"
        >
          <div className="flex min-w-0 items-center gap-2">
            <KeyRound className="size-3.5 shrink-0 text-[var(--status-waiting)]" />
            <span className="truncate font-medium">
              {status?.auth?.signedOut ? "已退出登录" : "登录过期了"}
              {status?.auth?.stopped?.agents?.length
                ? ` · ${status.auth.stopped.agents.length} 个 agent 暂停中`
                : ""}
              {status?.auth?.since ? `（${formatClockTime(status.auth.since)} 起）` : ""}
            </span>
          </div>
          <Button
            type="button"
            size="xs"
            onClick={() => openLoginDialog("again")}
            className="h-6 shrink-0 px-3 text-[11px]"
          >
            重新登录
          </Button>
        </div>
      )}

      {creditGuard && usage?.guard && (
        <div
          data-slot="credit-guard-banner"
          className="flex items-center justify-between gap-3 rounded-full bg-[var(--accent-soft)] px-3.5 py-1.5 text-[12px] text-[var(--ink-primary)]"
        >
          <div className="flex min-w-0 items-center gap-2">
            <Gauge className="size-3.5 shrink-0 text-[var(--accent)]" />
            <span className="truncate font-medium">
              {usage.guard.kind === "session" ? "5 小时" : "每周"}额度已用到{" "}
              {usage.guard.used}%，已暂停新任务
              {usage.guard.resetsAt
                ? `（${formatClockTime(usage.guard.resetsAt)} 恢复）`
                : ""}
            </span>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => setDevicesOpen(true)}
            className="h-6 shrink-0 px-3 text-[11px]"
          >
            查看额度
          </Button>
        </div>
      )}
    </div>
  );
}
