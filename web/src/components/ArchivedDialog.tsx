import * as React from "react";
import { RotateCcw, Search } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { useAppStore } from "@/store/appStore";

function formatRelative(ts: number): string {
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60_000));
  if (diffMin < 1) return "刚刚";
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.round(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  const diffDay = Math.round(diffHour / 24);
  return `${diffDay} 天前`;
}

export function ArchivedDialog() {
  const open = useAppStore((s) => s.archivedOpen);
  const setOpen = useAppStore((s) => s.setArchivedOpen);
  const earlierItems = useAppStore((s) => s.earlierItems);
  const harnesses = useAppStore((s) => s.harnesses);
  const loadEarlier = useAppStore((s) => s.loadEarlier);
  const resumeEarlier = useAppStore((s) => s.resumeEarlier);

  const [query, setQuery] = React.useState("");

  React.useEffect(() => {
    if (open) {
      setQuery("");
    }
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="w-[calc(100%-2rem)] sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>已归档</DialogTitle>
          <DialogDescription>之前的 agent 与本机近期会话，随时可以恢复</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-tertiary)]" />
            <Input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                void loadEarlier(e.target.value);
              }}
              placeholder="搜索名称或目录…"
              className="h-9 pl-8"
            />
          </div>

          <div className="soft-scroll max-h-[320px] space-y-1.5 overflow-y-auto pr-0.5">
            {earlierItems.length === 0 ? (
              <p className="py-8 text-center text-[12px]/[18px] text-[var(--ink-tertiary)]">
                没有找到匹配的记录
              </p>
            ) : (
              earlierItems.map((item) => {
                const harnessName =
                  (item.harness && harnesses[item.harness]?.name) ||
                  (item.harness ? item.harness : "Claude Code");
                const kindLabel =
                  item.kind === "recent"
                    ? "近期会话"
                    : item.kind === "folded"
                      ? "已折叠"
                      : "已归档";

                return (
                  <Card
                    key={item.key}
                    className="flex-row items-center justify-between gap-3 rounded-[16px] px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-[13px]/[20px] font-medium text-[var(--ink-primary)]">
                          {item.name}
                        </p>
                        <Badge
                          variant="secondary"
                          className="px-1.5 py-0 text-[10px]/[14px] font-medium"
                        >
                          {harnessName}
                        </Badge>
                        <span className="text-[10px]/[14px] text-[var(--ink-tertiary)]">
                          {kindLabel} · {formatRelative(item.at)}
                        </span>
                      </div>
                      <p className="truncate font-mono text-[11px]/[16px] text-[var(--ink-tertiary)]">
                        {item.cwd}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void resumeEarlier(item.key)}
                      className="shrink-0"
                    >
                      <RotateCcw className="size-3" />
                      恢复
                    </Button>
                  </Card>
                );
              })
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
