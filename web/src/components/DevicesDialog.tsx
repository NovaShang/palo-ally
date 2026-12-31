import * as React from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Laptop,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Tablet,
  Trash2,
  Unlink,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { routeLabel } from "@/protocol/pairing";
import type { PairedDevice, PairInviteResult } from "@/protocol/types";
import { useAppStore } from "@/store/appStore";

function formatLimitLabel(kind: string, scope?: string): string {
  if (kind === "session") return "5 小时窗口";
  if (kind === "weekly_all") return "每周总额度";
  if (scope) return `每周 · ${scope}`;
  return kind;
}

function formatReset(resetsAt?: number): string {
  if (!resetsAt) return "";
  const diffMin = Math.max(0, Math.round((resetsAt - Date.now()) / 60_000));
  if (diffMin < 60) return `${diffMin} 分钟后重置`;
  const h = Math.round(diffMin / 60);
  if (h < 24) return `${h} 小时后重置`;
  return `${Math.round(h / 24)} 天后重置`;
}

function formatLastSeen(ts?: number): string {
  if (!ts) return "还没连过";
  const min = Math.max(0, Math.round((Date.now() - ts) / 60_000));
  if (min < 2) return "刚刚在线";
  if (min < 60) return `最后在线 ${min} 分钟前`;
  const h = Math.round(min / 60);
  if (h < 24) return `最后在线 ${h} 小时前`;
  return `最后在线 ${Math.round(h / 24)} 天前`;
}

function formatCountdown(expiresAt: number, now: number): string {
  const left = Math.ceil((expiresAt - now) / 1000);
  if (left <= 0) return "已过期";
  const m = Math.floor(left / 60);
  const s = String(left % 60).padStart(2, "0");
  return `还剩 ${m}:${s}，只能用一次`;
}

function deviceIcon(platform?: string, label = "") {
  if (
    platform === "web" ||
    (!platform && /chrome|safari|firefox|edge|web|浏览器/i.test(label))
  ) {
    return Globe;
  }
  if (platform === "mac") return Laptop;
  if (label.includes("iPad")) return Tablet;
  return Smartphone;
}

function InvitePanel({
  knownIds,
  onClose,
}: {
  knownIds: Set<string>;
  onClose: () => void;
}) {
  const createPairInvite = useAppStore((s) => s.createPairInvite);
  const refreshDevices = useAppStore((s) => s.refreshDevices);

  const [invite, setInvite] = React.useState<PairInviteResult | null>(null);
  const [qrSvg, setQrSvg] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [now, setNow] = React.useState(() => Date.now());
  const [addedDevice, setAddedDevice] = React.useState<PairedDevice | null>(null);

  const loadInvite = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    setCopied(false);
    setAddedDevice(null);
    try {
      const res = await createPairInvite();
      setInvite(res);
      const { default: QRCode } = await import("qrcode");
      const svg = await QRCode.toString(res.link, {
        type: "svg",
        margin: 1,
        width: 176,
        color: { dark: "#111115", light: "#ffffff" },
      });
      setQrSvg(svg);
      setNow(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : "没生成出配对链接");
    } finally {
      setLoading(false);
    }
  }, [createPairInvite]);

  React.useEffect(() => {
    void loadInvite();
  }, [loadInvite]);

  React.useEffect(() => {
    if (!invite || addedDevice) return;
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [invite, addedDevice]);

  React.useEffect(() => {
    if (!invite || addedDevice) return;
    const poll = window.setInterval(() => {
      void refreshDevices().then((list) => {
        const hit = list.find((d) => !knownIds.has(d.deviceId) && !d.current);
        if (hit) setAddedDevice(hit);
      });
    }, 3000);
    return () => window.clearInterval(poll);
  }, [invite, addedDevice, knownIds, refreshDevices]);

  const expired = Boolean(invite && now >= invite.expiresAt);

  const handleCopy = async () => {
    if (!invite || !navigator.clipboard) return;
    await navigator.clipboard.writeText(invite.link).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div
      data-slot="device-invite-panel"
      className="min-w-0 space-y-3 overflow-hidden rounded-[20px] bg-[var(--bg-subtle)] p-4"
    >
      <div className="flex items-center justify-between">
        <p className="text-[13px]/[20px] font-semibold text-[var(--ink-primary)]">
          添加新设备
        </p>
        <Button type="button" variant="ghost" size="xs" onClick={onClose}>
          收起
        </Button>
      </div>

      {addedDevice ? (
        <div className="flex flex-col items-center gap-2 py-4 text-center">
          <CheckCircle2 className="size-8 text-[var(--status-done)]" />
          <p className="text-[13px]/[20px] font-semibold text-[var(--ink-primary)]">
            「{addedDevice.label}」已经连上这台主机
          </p>
        </div>
      ) : loading ? (
        <div className="flex h-[180px] items-center justify-center text-[var(--ink-tertiary)]">
          <Loader2 className="size-5 animate-spin" />
        </div>
      ) : error ? (
        <div className="space-y-2 py-4 text-center">
          <p className="text-[12px]/[18px] text-[var(--status-danger)]">{error}</p>
          <Button type="button" variant="secondary" size="xs" onClick={() => void loadInvite()}>
            再试一次
          </Button>
        </div>
      ) : invite ? (
        <div className="flex flex-col items-center gap-3">
          <div className="relative flex h-[196px] w-[196px] items-center justify-center rounded-[20px] bg-white p-2.5 shadow-[var(--shadow-tab)]">
            <div
              data-slot="invite-qr-svg"
              className={expired ? "opacity-15" : "opacity-100"}
              dangerouslySetInnerHTML={{ __html: qrSvg }}
            />
            {expired && (
              <span className="absolute rounded-full bg-black/70 px-3 py-1 text-[11px]/[16px] font-medium text-white">
                已过期
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <span
              data-slot="invite-countdown"
              className="text-[12px]/[16px] tabular-nums text-[var(--ink-secondary)]"
            >
              {formatCountdown(invite.expiresAt, now)}
            </span>
            {expired && (
              <Button type="button" variant="secondary" size="xs" onClick={() => void loadInvite()}>
                再生成一个
              </Button>
            )}
          </div>
          <div className="flex w-full min-w-0 items-center gap-1.5 overflow-hidden rounded-[14px] bg-[var(--bg-sheet)] p-2">
            <code
              data-slot="invite-link-text"
              className="min-w-0 flex-1 truncate font-mono text-[11px]/[16px] text-[var(--ink-secondary)]"
            >
              {invite.link}
            </code>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={() => void handleCopy()}
              className="h-7 shrink-0 gap-1 px-2.5 text-[11px]/[16px]"
            >
              {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
              {copied ? "已复制" : "复制"}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function DevicesDialog() {
  const open = useAppStore((s) => s.devicesOpen);
  const setOpen = useAppStore((s) => s.setDevicesOpen);
  const connectionMode = useAppStore((s) => s.connectionMode);
  const connectionRoute = useAppStore((s) => s.connectionRoute);
  const connected = useAppStore((s) => s.connected);
  const hostName = useAppStore((s) => s.hostName);
  const hostVersion = useAppStore((s) => s.hostVersion);
  const pairedHost = useAppStore((s) => s.pairedHost);
  const savedHosts = useAppStore((s) => s.savedHosts);
  const status = useAppStore((s) => s.status);
  const settings = useAppStore((s) => s.settings);
  const usage = useAppStore((s) => s.usage);
  const devices = useAppStore((s) => s.devices);
  const harnesses = useAppStore((s) => s.harnesses);

  const selectPal = useAppStore((s) => s.selectPal);
  const refreshUsage = useAppStore((s) => s.refreshUsage);
  const refreshDevices = useAppStore((s) => s.refreshDevices);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const setPairingOpen = useAppStore((s) => s.setPairingOpen);
  const switchToDemoMode = useAppStore((s) => s.switchToDemoMode);
  const removeDevice = useAppStore((s) => s.removeDevice);
  const unpairCurrentHost = useAppStore((s) => s.unpairCurrentHost);
  const openLoginDialog = useAppStore((s) => s.openLoginDialog);
  const logoutAuth = useAppStore((s) => s.logoutAuth);

  const [tab, setTab] = React.useState<"usage" | "hosts">("usage");
  const [showInvite, setShowInvite] = React.useState(false);
  const [refreshingUsage, setRefreshingUsage] = React.useState(false);
  const [removeTarget, setRemoveTarget] = React.useState<PairedDevice | null>(null);
  const [confirmUnpair, setConfirmUnpair] = React.useState(false);
  const [confirmLogout, setConfirmLogout] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      setShowInvite(false);
      setActionError(null);
      if (connected) {
        void refreshDevices().catch(() => {});
        void refreshUsage();
      }
    }
  }, [open, connected, refreshDevices, refreshUsage]);

  const handleRefreshUsage = async () => {
    setRefreshingUsage(true);
    try {
      await refreshUsage();
    } finally {
      setRefreshingUsage(false);
    }
  };

  const authExpired = status?.auth?.state === "expired";
  const claudeHarness = harnesses["claude-code"];
  const canSignInFromWeb =
    claudeHarness?.login?.fromPhone !== false &&
    (!claudeHarness || claudeHarness.login?.kind === "oauth-code");
  const hitLimit =
    usage?.state === "limits"
      ? usage.limits.find((l) => l.used >= 100 && (!l.resetsAt || l.resetsAt > Date.now()))
      : undefined;
  const knownDeviceIds = React.useMemo(
    () => new Set(devices.map((d) => d.deviceId)),
    [devices],
  );
  const otherHosts = savedHosts.filter((h) => h.daemonId !== pairedHost?.daemonId);

  const routeBadgeText =
    connectionMode === "demo"
      ? "演示模式"
      : connectionMode === "local"
        ? connected
          ? "本机直连（无中转）"
          : "离线"
        : connected
          ? pairedHost?.skipRelay
            ? connectionRoute === "local"
              ? "本机直连（无中转）"
              : `${routeLabel(connectionRoute)}（无中转）`
            : routeLabel(connectionRoute)
          : "离线";

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        data-slot="devices-dialog"
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="w-[calc(100%-2rem)] sm:max-w-[540px]"
      >
        <DialogHeader>
          <DialogTitle>主机与额度</DialogTitle>
          <DialogDescription>
            当前标签页连接「{hostName}」 · {routeBadgeText}
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={tab}
          onValueChange={(val) => setTab(val as "usage" | "hosts")}
          className="space-y-3"
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="usage">额度与账号</TabsTrigger>
            <TabsTrigger value="hosts">主机与设备</TabsTrigger>
          </TabsList>

          {/* TAB 1: Usage & Account */}
          <TabsContent value="usage" className="soft-scroll max-h-[62vh] space-y-3 overflow-y-auto pr-0.5">
            {authExpired && (
              <div className="space-y-2.5 rounded-[18px] bg-[var(--status-waiting)]/14 p-3.5">
                <div className="flex items-start gap-2.5">
                  <KeyRound className="mt-0.5 size-4 shrink-0 text-[var(--status-waiting)]" />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-[13px]/[20px] font-semibold text-[var(--ink-primary)]">
                      {status?.auth?.signedOut ? "已退出登录" : "登录过期了"}
                    </p>
                    <p className="text-[12px]/[16px] text-[var(--ink-secondary)]">
                      Palo、agent 和定时巡检都已暂停，重新登录后自动恢复。
                    </p>
                  </div>
                </div>
                {canSignInFromWeb && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={!connected}
                    onClick={() => {
                      setOpen(false);
                      openLoginDialog("again");
                    }}
                    className="w-full"
                  >
                    重新登录
                  </Button>
                )}
              </div>
            )}

            {!authExpired && (usage?.guard || hitLimit) && (
              <div className="space-y-2 rounded-[18px] bg-[var(--accent-soft)]/75 p-3.5">
                <p className="text-[13px]/[20px] font-semibold text-[var(--ink-primary)]">
                  {usage?.guard
                    ? `${formatLimitLabel(usage.guard.kind, usage.guard.scope)}已用到 ${usage.guard.used}%`
                    : `${formatLimitLabel(hitLimit!.kind, hitLimit!.scope)}额度用完了`}
                  {(usage?.guard?.resetsAt || hitLimit?.resetsAt)
                    ? `，${formatReset(usage?.guard?.resetsAt || hitLimit?.resetsAt)}`
                    : ""}
                </p>
                {usage?.stopped?.agents && usage.stopped.agents.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {usage.stopped.agents.map((ag) => (
                      <button
                        key={ag.id}
                        type="button"
                        onClick={() => {
                          selectPal(ag.id);
                          setOpen(false);
                        }}
                        className="cursor-pointer rounded-full bg-[var(--bg-sheet)] px-2.5 py-0.5 text-[11px]/[16px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                      >
                        {ag.name}（暂停中）
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Limits card */}
            <div className="space-y-3 rounded-[18px] bg-[var(--bg-subtle)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[13px]/[20px] font-semibold text-[var(--ink-primary)]">
                    套餐额度
                  </span>
                  {usage?.stale && (
                    <Badge variant="warning" className="px-1.5 py-0 text-[10px]/[14px]">
                      暂未刷新
                    </Badge>
                  )}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="刷新额度"
                  disabled={!connected || refreshingUsage}
                  onClick={() => void handleRefreshUsage()}
                >
                  <RefreshCw className={refreshingUsage ? "size-3.5 animate-spin" : "size-3.5"} />
                </Button>
              </div>

              {!usage || usage.state === "loading" ? (
                <p className="py-2 text-[12px]/[18px] text-[var(--ink-tertiary)]">
                  {connected ? "正在读取额度信息…" : "离线中，暂无额度数据"}
                </p>
              ) : usage.state !== "limits" || usage.limits.length === 0 ? (
                <p className="py-2 text-[12px]/[18px] text-[var(--ink-tertiary)]">
                  当前主机未返回套餐额度明细（{usage.state}）
                </p>
              ) : (
                <div className="space-y-2.5">
                  {usage.limits.map((lim) => (
                    <div key={`${lim.kind}-${lim.scope ?? "all"}`} className="space-y-1.5">
                      <div className="flex items-center justify-between text-[12px]/[16px]">
                        <span className="text-[var(--ink-secondary)]">
                          {formatLimitLabel(lim.kind, lim.scope)}
                        </span>
                        <span className="tabular-nums text-[var(--ink-tertiary)]">
                          {lim.used}%{lim.resetsAt ? ` · ${formatReset(lim.resetsAt)}` : ""}
                        </span>
                      </div>
                      <Progress
                        value={Math.max(lim.used > 0 ? 3 : 0, Math.min(100, lim.used))}
                        indicatorClassName={
                          lim.used >= 85 ? "bg-[var(--status-waiting)]" : undefined
                        }
                      />
                    </div>
                  ))}
                </div>
              )}

              {usage?.credit && (
                <div className="space-y-1.5 pt-2">
                  <div className="flex items-center justify-between text-[12px]/[16px]">
                    <span className="text-[var(--ink-secondary)]">本月额外额度</span>
                    <span className="tabular-nums text-[var(--ink-tertiary)]">
                      {usage.credit.currency || "$"}
                      {usage.credit.used.toFixed(2)}
                      {usage.credit.limit != null
                        ? ` / ${usage.credit.currency || "$"}${usage.credit.limit.toFixed(2)}`
                        : ""}
                    </span>
                  </div>
                  {usage.credit.limit != null && usage.credit.limit > 0 && (
                    <Progress
                      value={Math.min(
                        100,
                        Math.round((usage.credit.used / usage.credit.limit) * 100),
                      )}
                    />
                  )}
                </div>
              )}

              {settings && (
                <div className="flex items-center justify-between gap-3 rounded-[14px] bg-[var(--bg-sheet)] px-3 py-2">
                  <div>
                    <p className="text-[12px]/[18px] font-medium text-[var(--ink-primary)]">
                      超额时使用额外额度
                    </p>
                    <p className="text-[11px]/[16px] text-[var(--ink-tertiary)]">
                      关闭时接近上限会自动暂停新任务
                    </p>
                  </div>
                  <Switch
                    aria-label="超额时使用额外额度"
                    checked={settings.useCredit}
                    onCheckedChange={(checked) => void updateSettings({ useCredit: checked })}
                  />
                </div>
              )}
            </div>

            {/* Account card */}
            <div className="flex items-center justify-between gap-3 rounded-[18px] bg-[var(--bg-subtle)] p-3.5">
              <div className="min-w-0">
                <p className="text-[12px]/[18px] font-semibold text-[var(--ink-primary)]">
                  {usage?.account?.email || (authExpired ? "未登录" : "主机账号")}
                </p>
                <p className="truncate text-[11px]/[16px] text-[var(--ink-tertiary)]">
                  {[
                    usage?.account?.organization,
                    usage?.account?.plan?.toUpperCase(),
                  ]
                    .filter(Boolean)
                    .join(" · ") || "由主机管理登录态"}
                </p>
              </div>
              {canSignInFromWeb && (
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    disabled={!connected}
                    onClick={() => {
                      setOpen(false);
                      openLoginDialog(authExpired ? "again" : "switching");
                    }}
                  >
                    {authExpired ? "重新登录" : "换账号"}
                  </Button>
                  {!authExpired && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      disabled={!connected}
                      onClick={() => setConfirmLogout(true)}
                      className="text-[var(--ink-tertiary)] hover:text-[var(--status-danger)]"
                    >
                      <LogOut className="size-3.5" />
                      退出登录
                    </Button>
                  )}
                </div>
              )}
            </div>
          </TabsContent>

          {/* TAB 2: Hosts & Devices */}
          <TabsContent value="hosts" className="soft-scroll max-h-[62vh] space-y-3 overflow-y-auto pr-0.5">
            {/* Current host */}
            <div className="space-y-2.5 rounded-[18px] bg-[var(--bg-subtle)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Laptop className="size-4 shrink-0 text-[var(--accent)]" />
                  <span className="truncate text-[14px]/[20px] font-semibold text-[var(--ink-primary)]">
                    {hostName}
                  </span>
                  {hostVersion && (
                    <span className="text-[11px]/[16px] tabular-nums text-[var(--ink-tertiary)]">
                      v{hostVersion}
                    </span>
                  )}
                </div>
                <Badge variant={connected ? "success" : "secondary"}>
                  {routeBadgeText}
                </Badge>
              </div>

              {pairedHost && (
                <div className="space-y-0.5 font-mono text-[11px]/[16px] text-[var(--ink-tertiary)]">
                  <p className="truncate">ID：{pairedHost.daemonId}</p>
                  <p className="flex items-center gap-1 truncate">
                    <ShieldCheck className="size-3 shrink-0" />
                    {pairedHost.hostFingerprint}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <Button
                  type="button"
                  size="xs"
                  onClick={() => {
                    setOpen(false);
                    setPairingOpen(true);
                  }}
                  className="gap-1"
                >
                  <Plus className="size-3" />
                  配对新主机
                </Button>
                {(connectionMode === "paired" || connectionMode === "local") && (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      onClick={() => {
                        setOpen(false);
                        void switchToDemoMode();
                      }}
                    >
                      切回演示
                    </Button>
                    {connectionMode === "paired" && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => setConfirmUnpair(true)}
                        className="gap-1 text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)]"
                      >
                        <Unlink className="size-3" />
                        解除配对
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Other saved hosts (1 host = 1 tab) */}
            {otherHosts.length > 0 && (
              <div className="space-y-1.5">
                <p className="px-1 text-[11px]/[16px] font-semibold text-[var(--ink-tertiary)]">
                  其他已配对主机（新标签页打开）
                </p>
                {otherHosts.map((h) => (
                  <Card
                    key={h.daemonId}
                    className="flex-row items-center gap-2.5 rounded-[14px] px-3 py-2"
                  >
                    <Laptop className="size-3.5 shrink-0 text-[var(--ink-secondary)]" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px]/[20px] font-medium text-[var(--ink-primary)]">
                        {h.hostLabel || h.daemonId}
                      </p>
                      <p className="truncate font-mono text-[10px]/[14px] text-[var(--ink-tertiary)]">
                        {h.daemonId}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      onClick={() =>
                        window.open(
                          `${window.location.origin}/?host=${encodeURIComponent(h.daemonId)}`,
                          "_blank",
                          "noopener,noreferrer",
                        )
                      }
                      className="gap-1"
                    >
                      <ExternalLink className="size-3" />
                      打开
                    </Button>
                  </Card>
                ))}
              </div>
            )}

            {/* Paired devices */}
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <p className="text-[11px]/[16px] font-semibold text-[var(--ink-tertiary)]">
                  连着这台主机的设备 ({devices.length})
                </p>
                {!showInvite && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    data-slot="add-device-btn"
                    disabled={!connected}
                    onClick={() => setShowInvite(true)}
                    className="h-6 gap-1 px-2.5 text-[11px]/[16px]"
                  >
                    <Plus className="size-3" />
                    添加设备
                  </Button>
                )}
              </div>

              {showInvite && (
                <InvitePanel
                  knownIds={knownDeviceIds}
                  onClose={() => setShowInvite(false)}
                />
              )}

              <div className="space-y-1.5">
                {devices.map((dev) => {
                  const Icon = deviceIcon(dev.platform, dev.label);
                  return (
                    <Card
                      key={dev.deviceId}
                      className="flex-row items-center gap-2.5 rounded-[14px] px-3 py-2.5"
                    >
                      <Icon className="h-4 w-4 shrink-0 text-[var(--ink-secondary)]" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-[13px]/[20px] font-medium text-[var(--ink-primary)]">
                            {dev.label}
                          </p>
                          {dev.current && (
                            <Badge variant="default" className="px-1.5 py-0 text-[10px]/[14px]">
                              这台
                            </Badge>
                          )}
                        </div>
                        <p className="text-[11px]/[16px] text-[var(--ink-tertiary)]">
                          {dev.online || dev.current ? "在线" : formatLastSeen(dev.lastSeen)}
                        </p>
                      </div>
                      <Badge variant={dev.online || dev.current ? "success" : "secondary"}>
                        {dev.current ? "当前" : dev.online ? "在线" : "离线"}
                      </Badge>
                      {!dev.current && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`移除 ${dev.label}`}
                          onClick={() => setRemoveTarget(dev)}
                          className="text-[var(--ink-tertiary)] hover:text-[var(--status-danger)]"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      )}
                    </Card>
                  );
                })}
              </div>
              {actionError && (
                <p className="px-1 text-[12px]/[16px] text-[var(--status-danger)]">
                  {actionError}
                </p>
              )}
            </div>
          </TabsContent>
        </Tabs>

        {/* Confirm remove device */}
        <AlertDialog open={Boolean(removeTarget)} onOpenChange={(o) => !o && setRemoveTarget(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>移除「{removeTarget?.label}」？</AlertDialogTitle>
              <AlertDialogDescription>
                它会立刻断开，之后需要重新配对才能连回来。
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => {
                  const target = removeTarget;
                  setRemoveTarget(null);
                  if (target) {
                    void removeDevice(target.deviceId).catch((err) =>
                      setActionError(err instanceof Error ? err.message : "移除失败"),
                    );
                  }
                }}
              >
                确认移除
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Confirm unpair host */}
        <AlertDialog open={confirmUnpair} onOpenChange={setConfirmUnpair}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>解除与「{hostName}」的配对？</AlertDialogTitle>
              <AlertDialogDescription>
                只移除当前浏览器的配对凭证并切回演示模式；主机上的对话和记忆不受影响。
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => {
                  setConfirmUnpair(false);
                  void unpairCurrentHost();
                }}
              >
                解除配对
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Confirm logout */}
        <AlertDialog open={confirmLogout} onOpenChange={setConfirmLogout}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>退出主机上的账号？</AlertDialogTitle>
              <AlertDialogDescription>
                退出后正在进行的任务和定时巡检都会暂停，直到重新登录。
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => {
                  setConfirmLogout(false);
                  void logoutAuth();
                }}
              >
                退出登录
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}
