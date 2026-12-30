import { Globe, Laptop, Smartphone, Tablet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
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

export function DevicesDialog() {
  const open = useAppStore((s) => s.devicesOpen);
  const setOpen = useAppStore((s) => s.setDevicesOpen);
  const hostName = useAppStore((s) => s.hostName);
  const usage = useAppStore((s) => s.usage);
  const devices = useAppStore((s) => s.devices);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>设备</DialogTitle>
          <DialogDescription>
            当前标签页连接到 {hostName}（单主机 DemoHost 模式）
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Usage Limits */}
          {usage && (
            <div className="space-y-2.5 rounded-[18px] bg-[var(--bg-subtle)] p-3.5">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-semibold text-[var(--ink-primary)]">套餐额度</span>
                {usage.account?.email && (
                  <span className="text-[var(--ink-tertiary)]">
                    {usage.account.email}
                    {usage.account.plan ? ` · ${usage.account.plan.toUpperCase()}` : ""}
                  </span>
                )}
              </div>

              <div className="space-y-2.5">
                {usage.limits.map((lim) => (
                  <div key={`${lim.kind}-${lim.scope ?? "all"}`} className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[var(--ink-secondary)]">
                        {formatLimitLabel(lim.kind, lim.scope)}
                      </span>
                      <span className="tabular-nums text-[var(--ink-tertiary)]">
                        {lim.used}% · {formatReset(lim.resetsAt)}
                      </span>
                    </div>
                    <Progress
                      value={Math.max(lim.used > 0 ? 3 : 0, lim.used)}
                      indicatorClassName={lim.used >= 85 ? "bg-[var(--status-waiting)]" : undefined}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Paired devices */}
          <div className="space-y-2">
            <p className="text-[12px] font-semibold text-[var(--ink-secondary)]">
              已配对设备
            </p>
            <div className="space-y-1.5">
              {devices.map((dev) => {
                const Icon =
                  dev.platform === "web"
                    ? Globe
                    : dev.platform === "mac"
                      ? Laptop
                      : dev.label.includes("iPad")
                        ? Tablet
                        : Smartphone;
                return (
                  <Card
                    key={dev.deviceId}
                    className="flex-row items-center gap-3 rounded-[14px] px-3 py-2.5"
                  >
                    <Icon className="h-4 w-4 shrink-0 text-[var(--ink-secondary)]" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-[var(--ink-primary)]">
                        {dev.label}
                      </p>
                      <p className="text-[11px] text-[var(--ink-tertiary)]">
                        {dev.current ? "当前浏览器标签页" : dev.online ? "在线" : "离线"}
                      </p>
                    </div>
                    <Badge variant={dev.online ? "success" : "secondary"}>
                      {dev.current ? "当前" : dev.online ? "在线" : "离线"}
                    </Badge>
                  </Card>
                );
              })}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
