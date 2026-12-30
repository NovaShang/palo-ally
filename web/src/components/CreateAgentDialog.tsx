import * as React from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAppStore } from "@/store/appStore";

export function CreateAgentDialog() {
  const createDialog = useAppStore((s) => s.createDialog);
  const closeCreateDialog = useAppStore((s) => s.closeCreateDialog);
  const createWorkspace = useAppStore((s) => s.createWorkspace);
  const createPal = useAppStore((s) => s.createPal);

  const [name, setName] = React.useState("");
  const [cwd, setCwd] = React.useState("/Users/demo/code/site");
  const [firstTask, setFirstTask] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (createDialog.open) {
      setName("");
      setFirstTask("");
      setCwd("/Users/demo/code/site");
    }
  }, [createDialog.open, createDialog.mode]);

  const isWorkspace = createDialog.mode === "workspace";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    try {
      if (isWorkspace) {
        await createWorkspace(name.trim());
      } else {
        await createPal({
          name: name.trim(),
          cwd: cwd.trim() || "/Users/demo/code/site",
          workspaceId: createDialog.workspaceId,
          text: firstTask.trim() || undefined,
        });
      }
      closeCreateDialog();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={createDialog.open} onOpenChange={(o) => !o && closeCreateDialog()}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>{isWorkspace ? "新建工作区" : "新建 agent"}</DialogTitle>
          <DialogDescription>
            {isWorkspace
              ? "把多个相关的 agent 平铺在同一个分屏画布中协作。"
              : "创建一个独立会话，随时跟进某个目录的任务。"}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5 pt-1">
          <div className="space-y-1.5">
            <label
              htmlFor="create-name"
              className="block text-[12px] font-semibold text-[var(--ink-secondary)]"
            >
              名称
            </label>
            <Input
              id="create-name"
              autoFocus
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isWorkspace ? "例如：移动端重构" : "例如：文档校对"}
              className="h-9"
            />
          </div>

          {!isWorkspace && (
            <>
              <div className="space-y-1.5">
                <label
                  htmlFor="create-cwd"
                  className="block text-[12px] font-semibold text-[var(--ink-secondary)]"
                >
                  工作目录
                </label>
                <Input
                  id="create-cwd"
                  type="text"
                  value={cwd}
                  onChange={(e) => setCwd(e.target.value)}
                  className="h-9 font-mono text-[12px]"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="create-task"
                  className="block text-[12px] font-semibold text-[var(--ink-secondary)]"
                >
                  第一句话（可选）
                </label>
                <Textarea
                  id="create-task"
                  rows={2}
                  value={firstTask}
                  onChange={(e) => setFirstTask(e.target.value)}
                  placeholder="直接告诉它第一步要做什么…"
                  className="min-h-[68px] resize-none"
                />
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={closeCreateDialog}>
              取消
            </Button>
            <Button type="submit" disabled={!name.trim() || submitting}>
              {isWorkspace ? "创建工作区" : "创建"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
