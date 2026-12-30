import * as React from "react";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { PaloMark } from "@/components/PaloMark";
import { Badge } from "@/components/ui/badge";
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
import { fingerprint } from "@/protocol/e2e";
import { parsePairingLink } from "@/protocol/pairing";
import { defaultDeviceLabel } from "@/protocol/storage";
import { useAppStore } from "@/store/appStore";

export function PairingDialog() {
  const open = useAppStore((s) => s.pairingOpen);
  const initialLink = useAppStore((s) => s.pairingInitialLink);
  const connectionMode = useAppStore((s) => s.connectionMode);
  const setPairingOpen = useAppStore((s) => s.setPairingOpen);
  const pairWithLink = useAppStore((s) => s.pairWithLink);
  const switchToDemoMode = useAppStore((s) => s.switchToDemoMode);

  const [linkText, setLinkText] = React.useState("");
  const [code, setCode] = React.useState("");
  const [deviceLabel, setDeviceLabel] = React.useState(() => defaultDeviceLabel());
  const [working, setWorking] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      setLinkText(initialLink || "");
      setCode("");
      setDeviceLabel(defaultDeviceLabel());
      setError(null);
      setWorking(false);
    }
  }, [open, initialLink]);

  const parsedPreview = React.useMemo(() => {
    if (!linkText.trim()) return null;
    try {
      const parsed = parsePairingLink(linkText);
      return {
        ok: true as const,
        relay: parsed.relay,
        daemonId: parsed.daemonId,
        code: parsed.code,
        fingerprint: fingerprint(parsed.hostKey),
      };
    } catch (err) {
      return {
        ok: false as const,
        message: err instanceof Error ? err.message : "这不是配对链接",
      };
    }
  }, [linkText]);

  const effectiveCode =
    code.replace(/\s+/g, "") || (parsedPreview?.ok ? parsedPreview.code : "");

  const handlePaste = async () => {
    setError(null);
    try {
      const text = await navigator.clipboard.readText();
      if (text) setLinkText(text.trim());
    } catch {
      setError("浏览器未授权读取剪贴板，请直接粘贴到下方输入框");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkText.trim() || working) return;
    setError(null);
    setWorking(true);
    try {
      await pairWithLink(linkText, code, deviceLabel);
    } catch (err) {
      setError(err instanceof Error ? err.message : "配对失败，请重试");
    } finally {
      setWorking(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !working && setPairingOpen(next)}>
      <DialogContent
        data-slot="pairing-dialog"
        className="w-[calc(100%-2rem)] sm:max-w-[480px]"
      >
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)]">
              <PaloMark size={26} />
            </div>
            <div className="min-w-0">
              <DialogTitle>配对主机</DialogTitle>
              <DialogDescription>
                当前标签页仅连接一台主机；连接后数据端到端加密传输
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5 rounded-[18px] bg-[var(--bg-subtle)]/80 p-3 text-[12px] text-[var(--ink-secondary)]">
            <div className="flex items-start gap-2">
              <Badge variant="secondary" className="mt-0.5 h-4 min-w-4 justify-center px-1 text-[10px]">
                1
              </Badge>
              <span>
                在主机终端运行{" "}
                <code className="rounded bg-[var(--bg-sheet)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--ink-primary)]">
                  paloally pair
                </code>
                ，或在已配对设备点击「添加设备」
              </span>
            </div>
            <div className="flex items-start gap-2">
              <Badge variant="secondary" className="mt-0.5 h-4 min-w-4 justify-center px-1 text-[10px]">
                2
              </Badge>
              <span>
                粘贴生成的{" "}
                <code className="rounded bg-[var(--bg-sheet)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--ink-primary)]">
                  paloally://pair?...
                </code>{" "}
                配对链接
              </span>
            </div>
            <div className="flex items-start gap-2">
              <Badge variant="secondary" className="mt-0.5 h-4 min-w-4 justify-center px-1 text-[10px]">
                3
              </Badge>
              <span>优先本机/局域网直连，否则经中转服务器建立 E2E 加密隧道</span>
            </div>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="pairing-link-input"
                  className="text-[12px] font-semibold text-[var(--ink-secondary)]"
                >
                  配对链接
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => void handlePaste()}
                  className="h-6 gap-1 px-2 text-[11px]"
                >
                  <ClipboardPaste className="size-3" />
                  粘贴
                </Button>
              </div>
              <Textarea
                id="pairing-link-input"
                data-slot="pairing-link-input"
                value={linkText}
                onChange={(e) => {
                  setLinkText(e.target.value);
                  setError(null);
                }}
                placeholder="paloally://pair?relay=...&daemon=...&code=...&hostkey=..."
                rows={3}
                className="min-h-[72px] resize-none rounded-[16px] font-mono text-[11.5px]"
              />
            </div>

            {parsedPreview && (
              <div
                data-slot="pairing-preview"
                className={
                  parsedPreview.ok
                    ? "space-y-1 rounded-[14px] bg-[var(--accent-soft)]/70 px-3 py-2 text-[11.5px]"
                    : "flex items-center gap-1.5 rounded-[14px] bg-[var(--status-danger-bg)] px-3 py-2 text-[11.5px] text-[var(--status-danger)]"
                }
              >
                {parsedPreview.ok ? (
                  <>
                    <div className="flex items-center gap-1.5 font-medium text-[var(--ink-primary)]">
                      <CheckCircle2 className="size-3.5 shrink-0 text-[var(--accent)]" />
                      <span>已识别配对链接</span>
                    </div>
                    <p className="truncate font-mono text-[10.5px] text-[var(--ink-secondary)]">
                      中转：{parsedPreview.relay}
                    </p>
                    <p className="truncate font-mono text-[10.5px] text-[var(--ink-secondary)]">
                      主机：{parsedPreview.daemonId}
                    </p>
                    <p className="flex items-center gap-1 truncate font-mono text-[10.5px] text-[var(--ink-tertiary)]">
                      <ShieldCheck className="size-3 shrink-0" />
                      {parsedPreview.fingerprint}
                    </p>
                  </>
                ) : (
                  <>
                    <AlertCircle className="size-3.5 shrink-0" />
                    <span>{parsedPreview.message}</span>
                  </>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label
                  htmlFor="pairing-code-input"
                  className="text-[11.5px] font-medium text-[var(--ink-secondary)]"
                >
                  6 位配对码（链接已含可留空）
                </label>
                <Input
                  id="pairing-code-input"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder={parsedPreview?.ok && parsedPreview.code ? parsedPreview.code : "000000"}
                  className="h-9 font-mono tracking-widest tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="pairing-label-input"
                  className="text-[11.5px] font-medium text-[var(--ink-secondary)]"
                >
                  设备名称
                </label>
                <Input
                  id="pairing-label-input"
                  value={deviceLabel}
                  onChange={(e) => setDeviceLabel(e.target.value)}
                  maxLength={60}
                  className="h-9"
                />
              </div>
            </div>

            {error && (
              <div className="flex items-center gap-2 rounded-[14px] bg-[var(--status-danger-bg)] px-3 py-2 text-[12px] text-[var(--status-danger)]">
                <AlertCircle className="size-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              {connectionMode !== "demo" ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={working}
                  onClick={() => {
                    setPairingOpen(false);
                    void switchToDemoMode();
                  }}
                >
                  切换到演示模式
                </Button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={working}
                  onClick={() => setPairingOpen(false)}
                >
                  取消
                </Button>
                <Button
                  type="submit"
                  data-slot="pairing-submit-btn"
                  disabled={!parsedPreview?.ok || !/^\d{6}$/.test(effectiveCode) || working}
                  className="gap-1.5"
                >
                  {working && <Loader2 className="size-3.5 animate-spin" />}
                  配对并连接
                </Button>
              </div>
            </div>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
