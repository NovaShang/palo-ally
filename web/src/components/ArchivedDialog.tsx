import * as React from "react";
import { RotateCcw, Search } from "lucide-react";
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

export function ArchivedDialog() {
  const open = useAppStore((s) => s.archivedOpen);
  const setOpen = useAppStore((s) => s.setArchivedOpen);
  const earlierItems = useAppStore((s) => s.earlierItems);
  const loadEarlier = useAppStore((s) => s.loadEarlier);
  const resumeEarlier = useAppStore((s) => s.resumeEarlier);

  const [query, setQuery] = React.useState("");

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-[460px]">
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

          <div className="soft-scroll max-h-[300px] space-y-1.5 overflow-y-auto pr-0.5">
            {earlierItems.length === 0 ? (
              <p className="py-8 text-center text-[12px] text-[var(--ink-tertiary)]">
                没有找到匹配的记录
              </p>
            ) : (
              earlierItems.map((item) => (
                <Card
                  key={item.key}
                  className="flex-row items-center justify-between gap-3 rounded-[14px] px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-[var(--ink-primary)]">
                      {item.name}
                    </p>
                    <p className="truncate font-mono text-[11px] text-[var(--ink-tertiary)]">
                      {item.cwd}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void resumeEarlier(item.key)}
                  >
                    <RotateCcw className="size-3" />
                    恢复
                  </Button>
                </Card>
              ))
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
