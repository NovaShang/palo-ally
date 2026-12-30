// The app straight to the computer, without the relay (channels/localTunnel.ts):
// the same E2E handshake and RPC as through the relay, on a local WebSocket.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { LocalTunnel, directAddrs, isTailscaleV4 } from "../src/channels/localTunnel.ts";
import { RelayChannel, loadHostIdentity } from "../src/channels/relay.ts";
import { b64, newIdentity, sshWirePubkey } from "../src/proto/e2e.ts";
import { writeJson } from "../src/util.ts";
import { AppClient, waitFor } from "./relayClient.ts";
import { LocalClient } from "../src/channels/local.ts";
import { startDaemon } from "../src/daemon.ts";
import { FakeDriver } from "./fakeDriver.ts";
import { cleanup, makeHub, testConfig, tmpPaths } from "./helpers.ts";

test("addresses: loopback first, then the local network, then Tailscale", () => {
  const iface = (address: string, internal = false) => ({ address, internal, family: "IPv4" as const, netmask: "", mac: "", cidr: null });
  const addrs = directAddrs({
    lo0: [iface("127.0.0.1", true)],
    utun4: [iface("100.101.102.103")],
    en0: [iface("192.168.1.20"), { ...iface("fe80::1"), family: "IPv6" as const, scopeid: 0 }],
    en5: [iface("169.254.3.4")],
  });
  expect(addrs).toEqual(["127.0.0.1", "192.168.1.20", "100.101.102.103"]);
  expect(isTailscaleV4("100.64.0.1")).toBe(true);
  expect(isTailscaleV4("100.127.255.1")).toBe(true);
  expect(isTailscaleV4("100.128.0.1")).toBe(false);
  expect(isTailscaleV4("10.0.0.1")).toBe(false);
});

describe("local tunnel", () => {
  const ctx = makeHub();
  let relay: RelayChannel;
  let tunnel: LocalTunnel;
  let daemonId: string;
  let hostPub: Uint8Array;
  const device = newIdentity();
  const deviceId = "dev-local1";
  let base: string;

  beforeAll(() => {
    const { id, daemonId: did } = loadHostIdentity(ctx.paths.identity);
    daemonId = did;
    hostPub = id.pub;
    // Never started: the relay socket isn't needed for a direct stream.
    relay = new RelayChannel(ctx.hub, "http://127.0.0.1:1", id, daemonId, ctx.paths.devices, () => {});
    writeJson(ctx.paths.devices, [{ deviceId, pub: b64(device.pub), label: "test-phone", pairedAt: Date.now() }]);
    tunnel = new LocalTunnel(relay, () => {});
    tunnel.start(47890, "127.0.0.1");
    base = `http://127.0.0.1:${tunnel.port}`;
    ctx.hub.directEndpoints = () => tunnel.endpoints();
  });

  afterAll(() => {
    tunnel.stop();
    cleanup(ctx.paths);
  });

  test("a paired device handshakes and calls the RPC; hello tells where to find the computer", async () => {
    const app = await AppClient.connect(base, daemonId, deviceId, device, hostPub);
    const hello = await app.call("hello", { client: "ios", version: "test" });
    expect(hello.hostName).toBe(ctx.hub.config.hostName);
    expect(hello.direct.port).toBe(tunnel.port);
    expect(hello.direct.addrs[0]).toBe("127.0.0.1");
    expect(relay.connectedStreams()).toBe(1);
    const sync = await app.call("sync", {});
    expect(typeof sync.seq).toBe("number");
    // Seen as an app client of the hub, i.e. the device is online.
    expect([...(ctx.hub as any).clients.keys()].some((k: string) => k.startsWith("app_l") && k.endsWith(deviceId))).toBe(true);
    app.close();
    await waitFor(() => relay.connectedStreams() === 0);
    expect([...(ctx.hub as any).clients.keys()].some((k: string) => k.startsWith("app_l"))).toBe(false);
  });

  test("an unpaired device is refused and closed", async () => {
    const stranger = newIdentity();
    await expect(AppClient.connect(base, daemonId, "dev-nobody", stranger, hostPub)).rejects.toThrow();
    await waitFor(() => relay.connectedStreams() === 0);
  });

  test("another computer's daemon id is turned away before the WebSocket opens", async () => {
    await expect(AppClient.connect(base, "pa-someoneelse", deviceId, device, hostPub)).rejects.toThrow();
    const r = await fetch(`${base}/v1/tunnel?daemon_id=pa-someoneelse&device_id=${deviceId}`);
    expect(r.status).toBe(404);
  });

  test("unpairing a device drops its direct stream", async () => {
    const app = await AppClient.connect(base, daemonId, deviceId, device, hostPub);
    await app.call("hello", {});
    relay.removeDevice(deviceId);
    await waitFor(() => app.closed);
    expect(relay.connectedStreams()).toBe(0);
  });

  test("a port that is taken moves on to the next one", () => {
    const other = new LocalTunnel(relay, () => {});
    try {
      expect(other.start(tunnel.port, "127.0.0.1")).toBe(tunnel.port + 1);
    } finally {
      other.stop();
    }
  });

  test("direct HTTP info, CORS preflight, and direct pairing work without relay", async () => {
    const preflight = await fetch(`${base}/v1/pair`, { method: "OPTIONS" });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("*");

    const infoRes = await fetch(`${base}/v1/direct/info`);
    expect(infoRes.status).toBe(200);
    expect(infoRes.headers.get("access-control-allow-origin")).toBe("*");
    const info = (await infoRes.json()) as any;
    expect(info.ok).toBe(true);
    expect(info.daemonId).toBe(daemonId);
    expect(info.hostName).toBe(ctx.hub.config.hostName);
    expect(info.port).toBe(tunnel.port);

    const freshDevice = newIdentity();
    const pub = sshWirePubkey(freshDevice.pub);

    // No window open yet -> 400
    const noWin = await fetch(`${base}/v1/pair?daemon_id=${daemonId}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "123456", device_pubkey: pub, device_label: "Web" }),
    });
    expect(noWin.status).toBe(400);

    // Open direct pairing window
    const opened = relay.openLocalPairing(120, base);
    expect(opened.link).toContain("direct=1");
    expect(opened.code).toMatch(/^\d{6}$/);

    // Wrong code -> 401
    const bad = await fetch(`${base}/v1/pair?daemon_id=${daemonId}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: opened.code === "000000" ? "111111" : "000000", device_pubkey: pub, device_label: "Web" }),
    });
    expect(bad.status).toBe(401);

    // Correct code -> 200 ok
    const ok = await fetch(`${base}/v1/pair?daemon_id=${daemonId}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: opened.code, device_pubkey: pub, device_label: "Direct Web" }),
    });
    expect(ok.status).toBe(200);
    const ack = (await ok.json()) as any;
    expect(ack.status).toBe("ok");
    expect(ack.device_id).toMatch(/^dev-/);

    // Slot is burned -> 400
    const replay = await fetch(`${base}/v1/pair?daemon_id=${daemonId}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: opened.code, device_pubkey: pub, device_label: "Direct Web" }),
    });
    expect(replay.status).toBe(400);

    // Immediately connect E2E over direct WS
    const app = await AppClient.connect(base, daemonId, ack.device_id, freshDevice, hostPub);
    const hello = await app.call("hello", { client: "web" });
    expect(hello.hostName).toBe(ctx.hub.config.hostName);
    app.close();
  });

  test("startDaemon with relay:false and direct:true supports pair.open and keeps relay disabled", async () => {
    const paths = tmpPaths();
    const cfg = testConfig((c) => {
      c.relay.enabled = false;
      c.direct.enabled = true;
      c.direct.port = 47910;
    });
    const d = await startDaemon(paths, { driver: new FakeDriver(), config: cfg, relay: false, direct: true, probe: false });
    try {
      expect(d.relay).toBeNull();
      expect(d.direct).toBeTruthy();
      const cli = await LocalClient.connect(paths.socket);
      const status = await cli.call("relay.status");
      expect(status.enabled).toBe(false);
      expect(status.direct.port).toBe(d.direct!.port);
      const pair = await cli.call("pair.open", { ttl: 60, direct: true });
      expect(pair.link).toContain("direct=1");
      expect(pair.link).toContain(String(d.direct!.port));
      cli.close();
    } finally {
      d.stop();
      cleanup(paths);
    }
  });
});
