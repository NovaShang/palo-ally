import { describe, expect, it, vi } from "vitest";
import {
  b64url,
  fingerprint,
  newIdentity,
  unb64url,
  verify,
} from "./e2e";
import {
  attachChallenge,
  buildDirectTunnelUrl,
  buildPairingLink,
  buildRelayTunnelUrl,
  buildTunnelQuery,
  classifyDirectRoute,
  pairWithHost,
  parsePairingLink,
  probeDirectHost,
  sortDirectCandidates,
} from "./pairing";

describe("protocol/pairing", () => {
  const host = newIdentity();
  const device = newIdentity();

  it("parses valid pairing links including links embedded in text", () => {
    const link = buildPairingLink(
      "https://relay.example.com",
      "pa-host123",
      "123456",
      host.pub,
    );
    const parsed = parsePairingLink(`请扫这个：\n${link}\n有效期 5 分钟`);
    expect(parsed.relay).toBe("https://relay.example.com");
    expect(parsed.daemonId).toBe("pa-host123");
    expect(parsed.code).toBe("123456");
    expect(b64url(parsed.hostKey)).toBe(b64url(host.pub));
  });

  it("rejects malformed pairing links and invalid codes", () => {
    expect(() => parsePairingLink("https://example.com")).toThrow("这不是配对链接");
    expect(() =>
      parsePairingLink(`paloally://pair?relay=https://r.test&hostkey=${b64url(host.pub)}`),
    ).toThrow("不完整");
    expect(() =>
      parsePairingLink("paloally://pair?relay=https://r.test&daemon=pa-1&hostkey=abc"),
    ).toThrow("不完整");
    expect(() =>
      parsePairingLink(
        `paloally://pair?relay=https://r.test&daemon=pa-1&hostkey=${b64url(host.pub)}&code=12`,
        { requireCode: true },
      ),
    ).toThrow("6 位数字");
  });

  it("builds signed tunnel queries matching bento-device-attach format", () => {
    const ts = 1700000000;
    const q = buildTunnelQuery(device, "pa-host1", "dev-1", ts);
    expect(q.get("daemon_id")).toBe("pa-host1");
    expect(q.get("device_id")).toBe("dev-1");
    expect(q.get("ts")).toBe(String(ts));
    const sig = unb64url(q.get("sig")!);
    expect(
      verify(device.pub, attachChallenge("pa-host1", "dev-1", ts), sig),
    ).toBe(true);

    const relayUrl = buildRelayTunnelUrl(
      "https://relay.example.com",
      device,
      "pa-host1",
      "dev-1",
      ts,
    );
    expect(relayUrl.startsWith("wss://relay.example.com/v1/tunnel?")).toBe(true);

    const directUrl = buildDirectTunnelUrl(
      "127.0.0.1",
      49123,
      device,
      "pa-host1",
      "dev-1",
      ts,
    );
    expect(directUrl.startsWith("ws://127.0.0.1:49123/v1/tunnel?")).toBe(true);
  });

  it("classifies and sorts direct IPv4 candidates local < lan < tailscale", () => {
    expect(classifyDirectRoute("127.0.0.1")).toBe("local");
    expect(classifyDirectRoute("100.88.1.2")).toBe("tailscale");
    expect(classifyDirectRoute("192.168.1.20")).toBe("lan");
    const sorted = sortDirectCandidates({
      port: 47890,
      addrs: ["100.88.1.2", "not-an-ip", "192.168.1.20", "127.0.0.1", "127.0.0.1"],
    });
    expect(sorted.map((c) => c.addr)).toEqual([
      "127.0.0.1",
      "192.168.1.20",
      "100.88.1.2",
    ]);
  });

  it("pairs with host and verifies host fingerprint and HTTP errors", async () => {
    const link = parsePairingLink(
      buildPairingLink("http://127.0.0.1:9999", "pa-demo", "654321", host.pub),
    );
    const fp = fingerprint(host.pub);

    const okFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          status: "ok",
          device_id: "dev-web-1",
          host_fingerprint: fp,
          daemon_label: "My Mac",
        }),
        { status: 200 },
      ),
    );
    const paired = await pairWithHost(link, device, "Chrome (Mac)", okFetch as typeof fetch);
    expect(paired.deviceId).toBe("dev-web-1");
    expect(paired.hostLabel).toBe("My Mac");
    expect(paired.hostFingerprint).toBe(fp);

    const wrongHostFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          status: "ok",
          device_id: "dev-x",
          host_fingerprint: "SHA256:wrong",
        }),
        { status: 200 },
      ),
    );
    await expect(
      pairWithHost(link, device, "Chrome", wrongHostFetch as typeof fetch),
    ).rejects.toThrow("对不上");

    const mapErr = (status: number, error = "err") =>
      vi.fn(async () => new Response(JSON.stringify({ error }), { status }));
    await expect(pairWithHost(link, device, "Web", mapErr(401) as typeof fetch)).rejects.toThrow(
      "配对码不对",
    );
    await expect(pairWithHost(link, device, "Web", mapErr(429) as typeof fetch)).rejects.toThrow(
      "试错太多次",
    );
    await expect(pairWithHost(link, device, "Web", mapErr(503) as typeof fetch)).rejects.toThrow(
      "没开着",
    );
    await expect(
      pairWithHost(link, device, "Web", mapErr(400, "no pairing window") as typeof fetch),
    ).rejects.toThrow("过期了");
  });

  it("supports direct=1 pairing links, probeDirectHost, and sets skipRelay", async () => {
    const raw = `paloally://pair?relay=${encodeURIComponent("http://127.0.0.1:47820")}&daemon=pa-direct&code=112233&hostkey=${b64url(host.pub)}&direct=1`;
    const parsed = parsePairingLink(raw);
    expect(parsed.direct).toBe(true);
    expect(parsed.relay).toBe("http://127.0.0.1:47820");

    const infoFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          daemonId: "pa-direct",
          hostName: "Direct Studio",
          hostKey: b64url(host.pub),
          hostFingerprint: fingerprint(host.pub),
          port: 47820,
          addrs: ["127.0.0.1", "192.168.1.9"],
        }),
        { status: 200 },
      ),
    );
    const info = await probeDirectHost("127.0.0.1:47820", infoFetch as typeof fetch);
    expect(info.daemonId).toBe("pa-direct");
    expect(info.hostName).toBe("Direct Studio");
    expect(info.port).toBe(47820);
    expect(info.addrs).toEqual(["127.0.0.1", "192.168.1.9"]);

    const pairFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          status: "ok",
          device_id: "dev-direct-1",
          host_fingerprint: fingerprint(host.pub),
          daemon_label: "Direct Studio",
        }),
        { status: 200 },
      ),
    );
    const paired = await pairWithHost(parsed, device, "Web", pairFetch as typeof fetch);
    expect(paired.skipRelay).toBe(true);
  });
});
