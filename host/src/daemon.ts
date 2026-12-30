import { AntigravityHarness } from "./harness/antigravity/index.ts";
import { DshHarness } from "./harness/dsh/index.ts";
import { CodexHarness } from "./harness/codex/index.ts";
import { join } from "node:path";
import { chmodSync } from "node:fs";
import { t } from "./i18n/index.ts";
import { ApnsPusher } from "./channels/apns.ts";
import { LocalServer } from "./channels/local.ts";
import { LocalTunnel } from "./channels/localTunnel.ts";
import { RelayChannel, loadHostIdentity } from "./channels/relay.ts";
import { RelayPusher } from "./channels/relayPush.ts";
import type { Pusher } from "./router.ts";
import { WechatILink } from "./channels/wechat.ts";
import { type Config, Paths, loadConfig } from "./config.ts";
import { ClaudeCodeDriver } from "./harness/claude.ts";
import { claudeExecutable } from "./harness/claude/executable.ts";
import type { HarnessDriver } from "./harness/types.ts";
import { scaffoldHome } from "./home.ts";
import { probeHealth } from "./probe.ts";
import { Hub } from "./hub.ts";
import type { AdminHandler } from "./rpc.ts";
import { readJson } from "./util.ts";

export interface Daemon {
  hub: Hub;
  local: LocalServer;
  relay: RelayChannel | null;
  direct?: LocalTunnel | null;
  wechat: WechatILink | null;
  stop(): void;
}

export async function startDaemon(
  paths: Paths,
  opts: { driver?: HarnessDriver; config?: Config; relay?: boolean; direct?: boolean; probe?: boolean } = {},
): Promise<Daemon> {
  scaffoldHome(paths);
  // Older installs wrote these world-readable; they hold tokens and the host key.
  for (const f of [paths.config, paths.identity, paths.wechat, paths.devices, paths.pushTokens, paths.allies, paths.alliesOutbox]) {
    try {
      chmodSync(f, 0o600);
    } catch {
      /* not there yet */
    }
  }
  try {
    chmodSync(paths.root, 0o700);
  } catch {
    /* ignore */
  }
  const config = opts.config ?? loadConfig(paths);
  const driver = opts.driver ?? new ClaudeCodeDriver();
  claudeExecutable.configure({ stateFile: paths.claudeExe });
  if (!opts.driver) claudeExecutable.pick(); // says which Claude Code it starts

  const wechat = config.wechat.enabled ? new WechatILink(paths.wechat, config.wechat.baseUrl) : null;
  // Pushes go through the relay, which holds the app's APNs key. A host-direct
  // key (config.apns, developer setups) is only a fallback for when the relay
  // can't push.
  const useRelay = opts.relay ?? config.relay.enabled;
  const useDirect = opts.direct ?? config.direct.enabled;
  // Every push carries `hostId` (the daemon id the app knows this host by from
  // the pairing link) so a multi-host app opens the right assistant on tap.
  const { daemonId: hostId } = loadHostIdentity(paths.identity);
  const direct = config.apns.enabled && config.apns.keyPath ? new ApnsPusher(config.apns, paths.pushTokens, true, hostId) : null;
  let relayRef: RelayChannel | null = null;
  const pushers: Pusher[] = useRelay
    ? [
        new RelayPusher(
          {
            get state() {
              return relayRef?.state ?? "disconnected";
            },
            pushViaRelay: (req) => (relayRef ? relayRef.pushViaRelay(req) : Promise.reject(new Error("relay not started"))),
          },
          paths.pushTokens,
          direct,
          hostId,
        ),
      ]
    : direct
      ? [direct]
      : [];
  // The other harnesses an agent may run on, where they're installed (docs/multi-harness-design.md).
  const run = join(paths.root, "run");
  const otherHarnesses = [new AntigravityHarness({ state: paths.state, run }), new DshHarness({ state: paths.state, run }), new CodexHarness({ state: paths.state, run })];
  const hub = new Hub({ paths, config, driver, pushers, wechat, otherHarnesses });

  if (wechat) {
    wechat.onMessage = (text, target) => {
      hub.audit.log("wechat.in", { chars: text.length });
      hub.userMessage(text, "wechat", target);
    };
    if (wechat.loggedIn) void wechat.start();
  }

  let relay: RelayChannel | null = null;
  let localTunnel: LocalTunnel | null = null;
  if (useRelay || useDirect) {
    const { id, daemonId } = loadHostIdentity(paths.identity);
    relay = new RelayChannel(hub, config.relay.url, id, daemonId, paths.devices);
    const r = relay;
    hub.onUnpairDevice = (deviceId) => r.removeDevice(deviceId);
    hub.devices = { list: () => r.devices(), remove: (deviceId) => r.removeDevice(deviceId) };
    hub.openPairing = (ttlSec) => {
      if (useRelay && r.state === "connected") return r.openPairing(ttlSec);
      if (localTunnel) return Promise.resolve(r.openLocalPairing(ttlSec, `http://127.0.0.1:${localTunnel.port}`));
      return Promise.reject(new Error(t("daemon.relayOff")));
    };
    if (useRelay) {
      relayRef = relay;
      // Allies pair, dial out and revoke through this connection.
      hub.allies.setRelay(relay);
      void relay.start();
    }
    // The app's way around the relay when it can reach this computer itself.
    if (useDirect) {
      try {
        const tunnel = new LocalTunnel(relay);
        tunnel.start(config.direct.port);
        localTunnel = tunnel;
        hub.directEndpoints = () => tunnel.endpoints();
      } catch (e) {
        console.log(`[direct] off: ${e}`);
      }
    }
  }

  const admin: AdminHandler = async (method, p) => {
    switch (method) {
      case "pair.open": {
        const ttl = Number(p.ttl ?? 120);
        const wantDirect = p.direct === true || (!useRelay && !!localTunnel);
        if (wantDirect) {
          if (!relay || !localTunnel) throw new Error(t("daemon.relayOff"));
          const host = typeof p.host === "string" && p.host.trim() ? p.host.trim() : "127.0.0.1";
          return relay.openLocalPairing(ttl, `http://${host}:${localTunnel.port}`);
        }
        if (!useRelay || !relay) throw new Error(t("daemon.relayOff"));
        return relay.openPairing(ttl);
      }
      case "devices.list":
        return { devices: relay?.devices() ?? [] };
      case "devices.remove":
        return { ok: relay?.removeDevice(String(p.id)) ?? false };
      case "relay.status":
        return useRelay && relay
          ? { enabled: true, state: relay.state, daemonId: relay.daemonId, lastError: relay.lastError, streams: relay.connectedStreams(), direct: localTunnel?.endpoints() ?? null }
          : { enabled: false, ...(localTunnel ? { direct: localTunnel.endpoints() } : {}) };
      case "push.status":
        return { health: hub.router.pushHealth(), devices: readJson<unknown[]>(paths.pushTokens, []).length };
      case "wechat.status":
        return { status: wechat?.status() ?? "off", enabled: !!wechat };
      case "probe.tick":
        return hub.probe.tick();
      // For trying the phone's sign-in for real without logging the computer out.
      case "auth.expire":
        hub.auth.failed({ kind: "probe" });
        return { auth: hub.auth.status() };
      case "probe.status":
        return {
          ...probeHealth(hub.watches.list()),
          budgetUsd: hub.config.budget.probeDailyUsd,
          spentUsd: hub.usage().probeUsd,
        };
      case "power.status":
        return hub.power.status();
      case "update.status":
        return { ...(await hub.updater.status()), claudeCode: claudeExecutable.pick() };
      case "usage":
        return hub.usage();
      case "subscribe":
        return { ok: true };
      case "restart":
        if (p.now) {
          setTimeout(() => process.exit(0), 200);
          return { status: "restarting" };
        }
        return { status: await hub.restartWhenIdle(Number(p.maxWaitMs ?? 30 * 60_000)) };
      default:
        throw new Error(`unknown method: ${method}`);
    }
  };

  const local = new LocalServer(hub, paths.socket, admin);
  local.start();
  hub.start({ probe: opts.probe });
  hub.warmUp();

  return {
    hub,
    local,
    relay: useRelay ? relay : null,
    direct: localTunnel,
    wechat,
    stop() {
      wechat?.stop();
      if (useRelay) relay?.stop();
      localTunnel?.stop();
      direct?.close();
      local.stop();
      hub.stop();
    },
  };
}
