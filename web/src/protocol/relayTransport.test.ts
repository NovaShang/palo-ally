import { describe, expect, it } from "vitest";
import { b64, hostAccept, newIdentity, parseHandshake, type Secure } from "./e2e";
import { RelayTransport, type UnitLink } from "./relayTransport";
import type { PairedHost } from "./storage";
import type { TransportEvent } from "./transport";

function makeMockHostServer(
  hostId: ReturnType<typeof newIdentity>,
  knownDevice: { id: string; pub: Uint8Array },
  opts: {
    allowUrls?: (url: string) => boolean;
    delayMs?: (url: string) => number;
    onRpc?: (msg: { id: number; method: string }, reply: (res: unknown) => void) => void;
  } = {},
) {
  const activeLinks: Array<{ url: string; link: UnitLink; secure: Secure | null; closed: boolean }> = [];
  const dialedUrls: string[] = [];

  const factory = async (url: string): Promise<UnitLink> => {
    dialedUrls.push(url);
    if (opts.allowUrls && !opts.allowUrls(url)) {
      throw new Error("unreachable");
    }
    const delay = opts.delayMs?.(url) ?? 0;
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));

    const entry = {
      url,
      link: null as unknown as UnitLink,
      secure: null as Secure | null,
      closed: false,
    };

    const link: UnitLink = {
      onMessage: null,
      onClose: null,
      onError: null,
      send(unit) {
        if (entry.closed) return;
        if (!entry.secure) {
          try {
            const hello = parseHandshake(unit);
            const r = hostAccept(hello, hostId, (id) =>
              id === knownDevice.id ? knownDevice.pub : null,
            );
            entry.secure = r.secure;
            queueMicrotask(() => link.onMessage?.(r.reply));
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            const payload = new TextEncoder().encode(
              JSON.stringify({ t: "error", error: msg }),
            );
            queueMicrotask(() => {
              link.onMessage?.(new Uint8Array([0x01, ...payload]));
              link.close();
            });
          }
          return;
        }
        const req = JSON.parse(entry.secure.opener.open(unit)) as {
          id: number;
          method: string;
        };
        opts.onRpc?.(req, (res) => {
          if (!entry.closed && entry.secure) {
            const sealed = entry.secure.sealer.seal(JSON.stringify(res));
            queueMicrotask(() => link.onMessage?.(sealed));
          }
        });
      },
      close() {
        if (entry.closed) return;
        entry.closed = true;
        queueMicrotask(() => link.onClose?.({ code: 1000 }));
      },
    };
    entry.link = link;
    activeLinks.push(entry);
    return link;
  };

  return { factory, activeLinks, dialedUrls };
}

async function waitFor(cond: () => boolean, timeoutMs = 3000) {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error("waitFor timeout");
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe("protocol/relayTransport", () => {
  it("races direct candidates so local beats lan and carries sealed RPC", async () => {
    const hostId = newIdentity();
    const devId = newIdentity();
    const host: PairedHost = {
      relay: "http://127.0.0.1:19999",
      daemonId: "pa-1",
      deviceId: "dev-1",
      hostKey: b64(hostId.pub),
      hostLabel: "Test Host",
      hostFingerprint: "fp",
      pairedAt: Date.now(),
    };
    const srv = makeMockHostServer(
      hostId,
      { id: "dev-1", pub: devId.pub },
      {
        delayMs: (u) => (u.includes("127.0.0.1:47890") ? 20 : 0),
        onRpc: (req, reply) => reply({ id: req.id, result: { ok: true, method: req.method } }),
      },
    );

    const transport = new RelayTransport(host, devId, {
      linkFactory: srv.factory,
      persistEndpoints: false,
      directTimeoutMs: 300,
    });
    transport.directEndpointsAdvertised({
      port: 47890,
      addrs: ["192.168.1.20", "127.0.0.1"],
    });

    const events: TransportEvent[] = [];
    transport.subscribe((e) => events.push(e));
    await transport.start();
    await waitFor(() => transport.isConnected);

    expect(transport.currentRoute()).toBe("local");
    await transport.send(JSON.stringify({ id: 7, method: "hello" }));
    await waitFor(() => events.some((e) => e.type === "message"));
    const msg = events.find((e) => e.type === "message");
    expect(msg && msg.type === "message" ? JSON.parse(msg.data) : null).toEqual({
      id: 7,
      result: { ok: true, method: "hello" },
    });

    await transport.stop();
  });

  it("falls back to relay when direct is unreachable, and switches instantly when direct dies", async () => {
    const hostId = newIdentity();
    const devId = newIdentity();
    const host: PairedHost = {
      relay: "http://relay.local:9000",
      daemonId: "pa-2",
      deviceId: "dev-2",
      hostKey: b64(hostId.pub),
      hostLabel: "Relay Host",
      hostFingerprint: "fp",
      pairedAt: Date.now(),
    };
    let directUp = true;
    const srv = makeMockHostServer(hostId, { id: "dev-2", pub: devId.pub }, {
      allowUrls: (u) => (u.includes("127.0.0.1:47891") ? directUp : true),
    });

    const transport = new RelayTransport(host, devId, {
      linkFactory: srv.factory,
      persistEndpoints: false,
      directTimeoutMs: 150,
      backoffBaseMs: 5000,
      probeIntervalMs: 60_000,
    });
    transport.directEndpointsAdvertised({ port: 47891, addrs: ["127.0.0.1"] });
    await transport.start();
    await waitFor(() => transport.currentRoute() === "local");

    // Kill direct link -> should reconnect immediately over relay without waiting backoff
    directUp = false;
    srv.activeLinks[0].link.close();
    await waitFor(() => transport.currentRoute() === "relay", 1500);
    expect(transport.isConnected).toBe(true);
    await transport.stop();
  });

  it("emits rejected and stops auto-retrying for unknown device", async () => {
    const hostId = newIdentity();
    const devId = newIdentity();
    const stranger = newIdentity();
    const host: PairedHost = {
      relay: "http://relay.local:9001",
      daemonId: "pa-3",
      deviceId: "dev-unknown",
      hostKey: b64(hostId.pub),
      hostLabel: "Host",
      hostFingerprint: "fp",
      pairedAt: Date.now(),
    };
    const srv = makeMockHostServer(hostId, { id: "dev-other", pub: stranger.pub });
    const transport = new RelayTransport(host, devId, {
      linkFactory: srv.factory,
      persistEndpoints: false,
      backoffBaseMs: 20,
    });
    const disconnects: TransportEvent[] = [];
    transport.subscribe((e) => {
      if (e.type === "disconnected") disconnects.push(e);
    });
    await transport.start();
    await waitFor(() => disconnects.length >= 1);
    const first = disconnects[0];
    expect(first.type === "disconnected" && first.reason.kind).toBe("rejected");
    await new Promise((r) => setTimeout(r, 80));
    expect(srv.dialedUrls.length).toBe(1);
    await transport.stop();
  });

  it("never dials relay when skipRelay is true and reconnects directly", async () => {
    const hostId = newIdentity();
    const devId = newIdentity();
    const host: PairedHost = {
      relay: "http://127.0.0.1:48899",
      daemonId: "pa-direct",
      deviceId: "dev-d1",
      hostKey: b64(hostId.pub),
      hostLabel: "Direct Only",
      hostFingerprint: "fp",
      pairedAt: Date.now(),
      skipRelay: true,
    };
    let directUp = false;
    const srv = makeMockHostServer(
      hostId,
      { id: "dev-d1", pub: devId.pub },
      { allowUrls: (u) => directUp && u.startsWith("ws://127.0.0.1:48899/v1/tunnel?") },
    );

    const transport = new RelayTransport(host, devId, {
      linkFactory: srv.factory,
      persistEndpoints: false,
      directTimeoutMs: 100,
      backoffBaseMs: 30,
      backoffMaxMs: 60,
    });
    await transport.start();
    await new Promise((r) => setTimeout(r, 120));
    expect(transport.isConnected).toBe(false);
    expect(srv.dialedUrls.length).toBeGreaterThanOrEqual(2);
    expect(srv.dialedUrls.every((u) => u.startsWith("ws://127.0.0.1:48899/v1/tunnel?"))).toBe(true);

    // Once direct comes back up, reconnect succeeds over direct
    directUp = true;
    await waitFor(() => transport.currentRoute() === "local", 1500);
    expect(transport.isConnected).toBe(true);
    await transport.stop();
  });
});
