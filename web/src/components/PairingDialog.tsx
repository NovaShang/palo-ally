import * as React from "react";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  Laptop,
  Loader2,
  Radio,
  ShieldCheck,
  Zap,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { fingerprint } from "@/protocol/e2e";
import {
  parsePairingLink,
  probeDirectHost,
  type DirectHostInfo,
} from "@/protocol/pairing";
import { defaultDeviceLabel } from "@/protocol/storage";
import { useAppStore } from "@/store/appStore";

export function PairingDialog() {
  const open = useAppStore((s) => s.pairingOpen);
  const initialLink = useAppStore((s) => s.pairingInitialLink);
  const connectionMode = useAppStore((s) => s.connectionMode);
  const localServerAvailable = useAppStore((s) => s.localServerAvailable);
  const setPairingOpen = useAppStore((s) => s.setPairingOpen);
  const probeLocalServer = useAppStore((s) => s.probeLocalServer);
  const connectToLocalServer = useAppStore((s) => s.connectToLocalServer);
  const pairDirectHost = useAppStore((s) => s.pairDirectHost);
  const pairWithLink = useAppStore((s) => s.pairWithLink);
  const switchToDemoMode = useAppStore((s) => s.switchToDemoMode);

  const [tab, setTab] = React.useState<"direct" | "relay">("direct");

  // Direct tab state
  const [directAddr, setDirectAddr] = React.useState("127.0.0.1:47820");
  const [directCode, setDirectCode] = React.useState("");
  const [probing, setProbing] = React.useState(false);
  const [probeInfo, setProbeInfo] = React.useState<DirectHostInfo | null>(null);
  const [probeError, setProbeError] = React.useState<string | null>(null);

  // Relay / link tab state
  const [linkText, setLinkText] = React.useState("");
  const [code, setCode] = React.useState("");

  // Shared state
  const [deviceLabel, setDeviceLabel] = React.useState(() => defaultDeviceLabel());
  const [working, setWorking] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      setLinkText(initialLink || "");
      setCode("");
      setDirectCode("");
      setProbeInfo(null);
      setProbeError(null);
      setDeviceLabel(defaultDeviceLabel());
      setError(null);
      setWorking(false);
      setTab(initialLink ? "relay" : "direct");
      void probeLocalServer();
    }
  }, [open, initialLink, probeLocalServer]);

  const parsedPreview = React.useMemo(() => {
    if (!linkText.trim()) return null;
    try {
      const parsed = parsePairingLink(linkText);
      return {
        ok: true as const,
        relay: parsed.relay,
        daemonId: parsed.daemonId,
        code: parsed.code,
        direct: Boolean(parsed.direct),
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

  const handleProbeDirect = async () => {
    if (!directAddr.trim() || probing) return;
    setProbing(true);
    setProbeError(null);
    setProbeInfo(null);
    setError(null);
    try {
      const info = await probeDirectHost(directAddr);
      setProbeInfo(info);
    } catch (err) {
      setProbeError(err instanceof Error ? err.message : "探测失败");
    } finally {
      setProbing(false);
    }
  };

  const handleDirectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!directAddr.trim() || !/^\d{6}$/.test(directCode) || working) return;
    setError(null);
    setWorking(true);
    try {
      await pairDirectHost(directAddr, directCode, deviceLabel);
    } catch (err) {
      setError(err instanceof Error ? err.message : "直连配对失败，请重试");
    } finally {
      setWorking(false);
    }
  };

  const handleConnectLocal = async () => {
    if (working) return;
    setError(null);
    setWorking(true);
    try {
      await connectToLocalServer();
    } catch (err) {
      setError(err instanceof Error ? err.message : "连接本机服务失败");
    } finally {
      setWorking(false);
    }
  };

  const handleLinkSubmit = async (e: React.FormEvent) => {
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
        className="w-[calc(100%-2rem)] sm:max-w-[500px]"
      >
        <DialogHeader>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)]">
              <PaloMark size={26} />
            </div>
            <div className="min-w-0">
              <DialogTitle>连接主机</DialogTitle>
              <DialogDescription>
                支持跳过 Relay 直接连接本机/局域网/Tailscale，或通过配对链接连接
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <Tabs
          value={tab}
          onValueChange={(v) => {
            setTab(v as "direct" | "relay");
            setError(null);
          }}
          className="space-y-3"
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="direct" data-slot="pairing-tab-direct">
              <Zap className="size-3.5" />
              跳过 Relay 直连
            </TabsTrigger>
            <TabsTrigger value="relay" data-slot="pairing-tab-relay">
              <Radio className="size-3.5" />
              中转配对
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: Skip Relay Direct */}
          <TabsContent value="direct" className="space-y-3">
            {localServerAvailable && (
              <div className="flex items-center justify-between gap-3 rounded-[18px] bg-[var(--accent-soft)]/75 p-3.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg-sheet)]">
                    <Laptop className="size-4 text-[var(--accent)]" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[13px]/[20px] font-semibold text-[var(--ink-primary)]">
                      本机 PaloAlly 服务已运行
                    </p>
                    <p className="truncate text-[11px]/[16px] text-[var(--ink-secondary)]">
                      经回环通道直连 host.sock，免配对、不经过 Relay
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  data-slot="connect-local-btn"
                  disabled={working}
                  onClick={() => void handleConnectLocal()}
                  className="shrink-0"
                >
                  直接连接
                </Button>
              </div>
            )}

            <form onSubmit={(e) => void handleDirectSubmit(e)} className="space-y-3">
              <div className="space-y-1.5 rounded-[18px] bg-[var(--bg-subtle)]/80 p-3 text-[12px]/[18px] text-[var(--ink-secondary)]">
                <p>
                  在主机终端运行{" "}
                  <code className="rounded bg-[var(--bg-sheet)] px-1.5 py-0.5 font-mono text-[11px]/[16px] text-[var(--ink-primary)]">
                    paloally pair --direct
                  </code>{" "}
                  获取 6 位配对码，全程不经过云端 Relay（需主机支持直连配对）。
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="direct-addr-input"
                  className="text-[12px]/[18px] font-semibold text-[var(--ink-secondary)]"
                >
                  主机地址（IP:端口）
                </label>
                <div className="flex items-center gap-2">
                  <Input
                    id="direct-addr-input"
                    data-slot="direct-addr-input"
                    value={directAddr}
                    onChange={(e) => {
                      setDirectAddr(e.target.value);
                      setProbeInfo(null);
                      setProbeError(null);
                    }}
                    placeholder="127.0.0.1:47820"
                    className="h-9 flex-1 font-mono text-[12px]/[18px]"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    data-slot="direct-probe-btn"
                    disabled={!directAddr.trim() || probing}
                    onClick={() => void handleProbeDirect()}
                    className="h-9 shrink-0 gap-1.5 px-3"
                  >
                    {probing && <Loader2 className="size-3.5 animate-spin" />}
                    探测主机
                  </Button>
                </div>
              </div>

              {probeInfo && (
                <div
                  data-slot="direct-probe-preview"
                  className="space-y-1 rounded-[14px] bg-[var(--accent-soft)]/70 px-3 py-2 text-[12px]/[16px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 font-medium text-[var(--ink-primary)]">
                      <CheckCircle2 className="size-3.5 shrink-0 text-[var(--accent)]" />
                      <span className="truncate">{probeInfo.hostName}</span>
                    </span>
                    <Badge variant="success" className="shrink-0 px-1.5 py-0 text-[10px]/[14px]">
                      跳过 Relay
                    </Badge>
                  </div>
                  <p className="truncate font-mono text-[11px]/[16px] text-[var(--ink-secondary)]">
                    主机：{probeInfo.daemonId} · :{probeInfo.port}
                  </p>
                  <p className="flex items-center gap-1 truncate font-mono text-[11px]/[16px] text-[var(--ink-tertiary)]">
                    <ShieldCheck className="size-3 shrink-0" />
                    {probeInfo.hostFingerprint}
                  </p>
                </div>
              )}

              {probeError && (
                <div className="flex items-center gap-2 rounded-[14px] bg-[var(--status-danger-bg)] px-3 py-2 text-[12px]/[16px] text-[var(--status-danger)]">
                  <AlertCircle className="size-3.5 shrink-0" />
                  <span>{probeError}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label
                    htmlFor="direct-code-input"
                    className="text-[12px]/[16px] font-medium text-[var(--ink-secondary)]"
                  >
                    6 位直连配对码
                  </label>
                  <Input
                    id="direct-code-input"
                    data-slot="direct-code-input"
                    value={directCode}
                    onChange={(e) =>
                      setDirectCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    placeholder="000000"
                    className="h-9 font-mono tracking-widest tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="direct-label-input"
                    className="text-[12px]/[16px] font-medium text-[var(--ink-secondary)]"
                  >
                    设备名称
                  </label>
                  <Input
                    id="direct-label-input"
                    value={deviceLabel}
                    onChange={(e) => setDeviceLabel(e.target.value)}
                    maxLength={60}
                    className="h-9"
                  />
                </div>
              </div>

              {error && (
                <div className="flex items-center gap-2 rounded-[14px] bg-[var(--status-danger-bg)] px-3 py-2 text-[12px]/[18px] text-[var(--status-danger)]">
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
                    data-slot="direct-submit-btn"
                    disabled={
                      !directAddr.trim() || !/^\d{6}$/.test(directCode) || working
                    }
                    className="gap-1.5"
                  >
                    {working && <Loader2 className="size-3.5 animate-spin" />}
                    直连配对并连接
                  </Button>
                </div>
              </div>
            </form>
          </TabsContent>

          {/* TAB 2: Relay / Link */}
          <TabsContent value="relay" className="space-y-3">
            <div className="space-y-1.5 rounded-[18px] bg-[var(--bg-subtle)]/80 p-3 text-[12px]/[18px] text-[var(--ink-secondary)]">
              <div className="flex items-start gap-2">
                <Badge
                  variant="secondary"
                  className="mt-0.5 h-4 min-w-4 justify-center px-1 text-[10px]/[14px]"
                >
                  1
                </Badge>
                <span>
                  在主机终端运行{" "}
                  <code className="rounded bg-[var(--bg-sheet)] px-1.5 py-0.5 font-mono text-[11px]/[16px] text-[var(--ink-primary)]">
                    paloally pair
                  </code>
                  （加 <code className="font-mono text-[11px]/[16px]">--direct</code> 可跳过 Relay）
                </span>
              </div>
              <div className="flex items-start gap-2">
                <Badge
                  variant="secondary"
                  className="mt-0.5 h-4 min-w-4 justify-center px-1 text-[10px]/[14px]"
                >
                  2
                </Badge>
                <span>
                  粘贴生成的{" "}
                  <code className="rounded bg-[var(--bg-sheet)] px-1.5 py-0.5 font-mono text-[11px]/[16px] text-[var(--ink-primary)]">
                    paloally://pair?...
                  </code>{" "}
                  配对链接
                </span>
              </div>
            </div>

            <form onSubmit={(e) => void handleLinkSubmit(e)} className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="pairing-link-input"
                    className="text-[12px]/[18px] font-semibold text-[var(--ink-secondary)]"
                  >
                    配对链接
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => void handlePaste()}
                    className="h-6 gap-1 px-2 text-[11px]/[16px]"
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
                  className="min-h-[72px] resize-none rounded-[16px] font-mono text-[12px]/[16px]"
                />
              </div>

              {parsedPreview && (
                <div
                  data-slot="pairing-preview"
                  className={
                    parsedPreview.ok
                      ? "space-y-1 rounded-[14px] bg-[var(--accent-soft)]/70 px-3 py-2 text-[12px]/[16px]"
                      : "flex items-center gap-1.5 rounded-[14px] bg-[var(--status-danger-bg)] px-3 py-2 text-[12px]/[16px] text-[var(--status-danger)]"
                  }
                >
                  {parsedPreview.ok ? (
                    <>
                      <div className="flex items-center justify-between gap-2 font-medium text-[var(--ink-primary)]">
                        <span className="flex items-center gap-1.5">
                          <CheckCircle2 className="size-3.5 shrink-0 text-[var(--accent)]" />
                          <span>已识别配对链接</span>
                        </span>
                        {parsedPreview.direct && (
                          <Badge variant="success" className="px-1.5 py-0 text-[10px]/[14px]">
                            仅直连 · 跳过 Relay
                          </Badge>
                        )}
                      </div>
                      <p className="truncate font-mono text-[11px]/[16px] text-[var(--ink-secondary)]">
                        地址：{parsedPreview.relay}
                      </p>
                      <p className="truncate font-mono text-[11px]/[16px] text-[var(--ink-secondary)]">
                        主机：{parsedPreview.daemonId}
                      </p>
                      <p className="flex items-center gap-1 truncate font-mono text-[11px]/[16px] text-[var(--ink-tertiary)]">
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
                    className="text-[12px]/[16px] font-medium text-[var(--ink-secondary)]"
                  >
                    6 位配对码（链接已含可留空）
                  </label>
                  <Input
                    id="pairing-code-input"
                    value={code}
                    onChange={(e) =>
                      setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    placeholder={
                      parsedPreview?.ok && parsedPreview.code
                        ? parsedPreview.code
                        : "000000"
                    }
                    className="h-9 font-mono tracking-widest tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="pairing-label-input"
                    className="text-[12px]/[16px] font-medium text-[var(--ink-secondary)]"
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
                <div className="flex items-center gap-2 rounded-[14px] bg-[var(--status-danger-bg)] px-3 py-2 text-[12px]/[18px] text-[var(--status-danger)]">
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
                    disabled={
                      !parsedPreview?.ok ||
                      !/^\d{6}$/.test(effectiveCode) ||
                      working
                    }
                    className="gap-1.5"
                  >
                    {working && <Loader2 className="size-3.5 animate-spin" />}
                    配对并连接
                  </Button>
                </div>
              </div>
            </form>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
