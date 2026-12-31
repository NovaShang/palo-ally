import * as React from "react";
import {
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAppStore } from "@/store/appStore";

export function AuthLoginDialog() {
  const open = useAppStore((s) => s.loginOpen);
  const purpose = useAppStore((s) => s.loginPurpose);
  const status = useAppStore((s) => s.status);
  const usage = useAppStore((s) => s.usage);
  const closeLoginDialog = useAppStore((s) => s.closeLoginDialog);
  const startAuthLogin = useAppStore((s) => s.startAuthLogin);
  const submitAuthCode = useAppStore((s) => s.submitAuthCode);
  const cancelAuthLogin = useAppStore((s) => s.cancelAuthLogin);

  const [code, setCode] = React.useState("");
  const [working, setWorking] = React.useState(false);
  const [localError, setLocalError] = React.useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const [beforeEmail, setBeforeEmail] = React.useState<string | undefined>(undefined);
  const [wasExpired, setWasExpired] = React.useState(false);
  const hadAuthRef = React.useRef(false);

  const login = status?.auth?.login;
  const checking = login?.state === "checking";

  React.useEffect(() => {
    if (!open) {
      hadAuthRef.current = false;
      return;
    }
    setCode("");
    setWorking(false);
    setLocalError(null);
    setDone(false);
    setBeforeEmail(usage?.account?.email);
    setWasExpired(status?.auth?.state === "expired");
    hadAuthRef.current = Boolean(status?.auth);
    if (!status?.auth?.login || status.auth.login.state === "failed") {
      void startAuthLogin().catch((err) => {
        setLocalError(err instanceof Error ? err.message : "没能开始登录");
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    if (status?.auth) {
      hadAuthRef.current = true;
    } else if (hadAuthRef.current && !done) {
      setDone(true);
    }
  }, [open, status?.auth, done]);

  const handleRestart = async () => {
    setLocalError(null);
    setCode("");
    try {
      await startAuthLogin();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "没能重新开始登录");
    }
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setCode(text.trim());
    } catch {
      setLocalError("浏览器未授权读取剪贴板，请直接粘贴");
    }
  };

  const handleCopyUrl = async () => {
    if (!login?.url || !navigator.clipboard) return;
    await navigator.clipboard.writeText(login.url).catch(() => {});
    setCopiedUrl(true);
    window.setTimeout(() => setCopiedUrl(false), 1600);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = code.trim();
    if (!trimmed || working || !login?.url) return;
    setWorking(true);
    setLocalError(null);
    try {
      await submitAuthCode(trimmed);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "没发出去，请重试");
    } finally {
      setWorking(false);
    }
  };

  const handleCancel = () => {
    if (!done) void cancelAuthLogin();
    closeLoginDialog();
  };

  const currentEmail = usage?.account?.email;
  const doneText =
    beforeEmail && currentEmail && beforeEmail !== currentEmail
      ? `已换成 ${currentEmail}`
      : wasExpired || !currentEmail
        ? "登录好了"
        : `登录好了，还是 ${currentEmail}`;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) handleCancel();
      }}
    >
      <DialogContent
        data-slot="auth-login-dialog"
        className="w-[calc(100%-2rem)] sm:max-w-[440px]"
      >
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)]">
              <KeyRound className="size-4 text-[var(--accent)]" />
            </div>
            <div>
              <DialogTitle>
                {purpose === "switching" && !wasExpired ? "换个账号" : "重新登录"}
              </DialogTitle>
              <DialogDescription>
                授权码只直接发送给主机登录进程，不写入对话或日志
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {done ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <CheckCircle2 className="size-10 text-[var(--status-done)]" />
            <p className="text-[14px]/[20px] font-semibold text-[var(--ink-primary)]">
              {doneText}
            </p>
            <Button type="button" onClick={closeLoginDialog} className="mt-2 px-6">
              完成
            </Button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {/* Step 1: Authorize */}
            <div className="space-y-2 rounded-[18px] bg-[var(--bg-subtle)]/80 p-3.5">
              <p className="text-[12px]/[16px] font-semibold text-[var(--ink-secondary)]">
                {purpose === "switching" && !wasExpired
                  ? "1. 授权（先在页面里切换账号）"
                  : "1. 打开授权页"}
              </p>
              {login?.url ? (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => window.open(login.url, "_blank", "noopener,noreferrer")}
                    className="flex-1 gap-1.5"
                  >
                    <ExternalLink className="size-3.5" />
                    打开授权页
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="拷贝授权链接"
                    onClick={() => void handleCopyUrl()}
                  >
                    {copiedUrl ? (
                      <Check className="size-3.5 text-[var(--status-done)]" />
                    ) : (
                      <Copy className="size-3.5" />
                    )}
                  </Button>
                </div>
              ) : login?.state === "failed" ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleRestart()}
                  className="gap-1.5"
                >
                  <RotateCcw className="size-3.5" />
                  重新开始
                </Button>
              ) : (
                <div className="flex items-center gap-2 text-[12px]/[18px] text-[var(--ink-tertiary)]">
                  <Loader2 className="size-3.5 animate-spin" />
                  正在主机上准备登录…
                </div>
              )}
            </div>

            {/* Step 2: Code */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="auth-code-input"
                  className="text-[12px]/[16px] font-semibold text-[var(--ink-secondary)]"
                >
                  2. 粘贴授权码
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={!login?.url || checking}
                  onClick={() => void handlePaste()}
                  className="h-6 gap-1 px-2 text-[11px]/[16px]"
                >
                  <ClipboardPaste className="size-3" />
                  粘贴
                </Button>
              </div>
              <Input
                id="auth-code-input"
                data-slot="auth-code-input"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="粘贴授权页显示的代码"
                disabled={!login?.url || checking}
                className="h-9 font-mono text-[12px]/[18px]"
              />

              {checking && (
                <p className="flex items-center gap-1.5 px-1 text-[12px]/[16px] text-[var(--ink-tertiary)]">
                  <Loader2 className="size-3 animate-spin" />
                  正在验证并登录…
                </p>
              )}
              {login?.state === "invalid" && (
                <p className="px-1 text-[12px]/[16px] text-[var(--status-danger)]">
                  代码不对，请确认整段复制了。
                </p>
              )}
              {login?.state === "failed" && (
                <p className="px-1 text-[12px]/[16px] text-[var(--status-danger)]">
                  没登录成功：{login.error || "未知原因"}
                </p>
              )}
              {localError && (
                <p className="px-1 text-[12px]/[16px] text-[var(--status-danger)]">
                  {localError}
                </p>
              )}
            </div>

            <DialogFooter>
              <Button type="button" variant="secondary" onClick={handleCancel}>
                取消
              </Button>
              <Button
                type="submit"
                data-slot="auth-login-submit"
                disabled={!code.trim() || !login?.url || checking || working}
                className="gap-1.5"
              >
                {working && <Loader2 className="size-3.5 animate-spin" />}
                登录
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
