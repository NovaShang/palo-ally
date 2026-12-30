import { describe, expect, it } from "vitest";
import vectors from "../../../ios/PaloAllyKit/Tests/PaloAllyKitTests/Fixtures/e2e-vectors.json";
import {
  b64,
  b64url,
  bytesToHex,
  clientHello,
  clientSigMsg,
  deriveKeys,
  fingerprint,
  hexToBytes,
  hostAccept,
  hostSigMsg,
  newIdentity,
  Opener,
  parseHandshake,
  parseSshWirePubkey,
  Sealer,
  sign,
  sshWirePubkey,
  unb64url,
  verify,
} from "./e2e";
import { x25519 } from "@noble/curves/ed25519.js";

describe("protocol/e2e against iOS/host vectors", () => {
  it("matches every vector byte-for-byte", () => {
    const device = newIdentity(hexToBytes(vectors.device_seed_hex));
    const host = newIdentity(hexToBytes(vectors.host_seed_hex));

    expect(b64(device.pub)).toBe(vectors.device_pub_b64);
    expect(b64(host.pub)).toBe(vectors.host_pub_b64);
    expect(sshWirePubkey(device.pub)).toBe(vectors.device_ssh_wire_b64);

    const parsedPub = parseSshWirePubkey(vectors.device_ssh_wire_b64);
    expect(parsedPub).not.toBeNull();
    expect(b64(parsedPub!)).toBe(vectors.device_pub_b64);

    const ephCSeed = hexToBytes(vectors.eph_c_seed_hex);
    const ephHSeed = hexToBytes(vectors.eph_h_seed_hex);
    const ephCPub = x25519.getPublicKey(ephCSeed);
    const ephHPub = x25519.getPublicKey(ephHSeed);

    expect(b64(ephCPub)).toBe(vectors.eph_c_pub_b64);
    expect(b64(ephHPub)).toBe(vectors.eph_h_pub_b64);

    const clientSig = sign(device, clientSigMsg(ephCPub));
    const hostSig = sign(host, hostSigMsg(ephCPub, ephHPub));
    expect(b64(clientSig)).toBe(vectors.client_sig_b64);
    expect(b64(hostSig)).toBe(vectors.host_sig_b64);
    expect(verify(device.pub, clientSigMsg(ephCPub), clientSig)).toBe(true);
    expect(verify(host.pub, hostSigMsg(ephCPub, ephHPub), hostSig)).toBe(true);

    const shared = x25519.getSharedSecret(ephCSeed, ephHPub);
    const keys = deriveKeys(shared, ephCPub, ephHPub);
    expect(bytesToHex(keys.c2h)).toBe(vectors.k_c2h_hex);
    expect(bytesToHex(keys.h2c)).toBe(vectors.k_h2c_hex);

    const c2hSealer = new Sealer(keys.c2h);
    const h2cSealer = new Sealer(keys.h2c);
    const unitC2h = c2hSealer.seal(vectors.plaintext);
    const unitH2c = h2cSealer.seal(vectors.plaintext);

    expect(bytesToHex(unitC2h)).toBe(vectors.c2h_unit0_hex);
    expect(bytesToHex(unitH2c)).toBe(vectors.h2c_unit0_hex);

    const c2hOpener = new Opener(keys.c2h);
    const h2cOpener = new Opener(keys.h2c);
    expect(c2hOpener.open(unitC2h)).toBe(vectors.plaintext);
    expect(h2cOpener.open(unitH2c)).toBe(vectors.plaintext);
  });

  it("completes full clientHello / hostAccept handshake and multi-message stream", () => {
    const device = newIdentity();
    const host = newIdentity();
    const hello = clientHello(device, "dev-web-1");
    const parsedHello = parseHandshake(hello.unit);

    const accepted = hostAccept(parsedHello, host, (id) =>
      id === "dev-web-1" ? device.pub : null,
    );
    expect(accepted.deviceId).toBe("dev-web-1");

    const parsedWelcome = parseHandshake(accepted.reply);
    const clientSecure = hello.finish(parsedWelcome, host.pub);

    const msg1 = JSON.stringify({ id: 1, method: "hello", params: { client: "web" } });
    const msg2 = JSON.stringify({ id: 2, method: "sync", params: {} });

    const sealed1 = clientSecure.sealer.seal(msg1);
    const sealed2 = clientSecure.sealer.seal(msg2);
    expect(accepted.secure.opener.open(sealed1)).toBe(msg1);
    expect(accepted.secure.opener.open(sealed2)).toBe(msg2);

    const reply = JSON.stringify({ id: 1, result: { ok: true } });
    expect(clientSecure.opener.open(accepted.secure.sealer.seal(reply))).toBe(reply);
  });

  it("rejects unknown device, tampered signature, and out-of-order nonce", () => {
    const device = newIdentity();
    const rogue = newIdentity();
    const host = newIdentity();
    const hello = clientHello(device, "dev-1");
    const parsedHello = parseHandshake(hello.unit);

    expect(() => hostAccept(parsedHello, host, () => null)).toThrow("unknown device");
    expect(() => hostAccept(parsedHello, host, () => rogue.pub)).toThrow(
      "bad device signature",
    );

    const accepted = hostAccept(parsedHello, host, () => device.pub);
    const welcome = parseHandshake(accepted.reply);
    expect(() => hello.finish(welcome, rogue.pub)).toThrow("bad host signature");

    const clientSecure = hello.finish(welcome, host.pub);
    const s0 = clientSecure.sealer.seal("zero");
    const s1 = clientSecure.sealer.seal("one");
    expect(() => accepted.secure.opener.open(s1)).toThrow();
    expect(accepted.secure.opener.open(s0)).toBe("zero");
    expect(accepted.secure.opener.open(s1)).toBe("one");
  });

  it("handles base64url and SHA256 fingerprint without Buffer", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    const encoded = b64url(bytes);
    expect(encoded).not.toMatch(/[+/=]/);
    expect(unb64url(encoded)).toEqual(bytes);

    const device = newIdentity(hexToBytes(vectors.device_seed_hex));
    expect(fingerprint(device.pub)).toMatch(/^SHA256:[A-Za-z0-9+/]+$/);
    expect(fingerprint(device.pub).endsWith("=")).toBe(false);
  });
});
