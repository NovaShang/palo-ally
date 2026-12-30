import { chacha20poly1305 } from "@noble/ciphers/chacha.js";
import { ed25519, x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";

// Pure browser E2E layer for one relay stream matching host/src/proto/e2e.ts
// byte-for-byte. Uses crypto.getRandomValues + @noble/* (NO node:crypto, NO Buffer).

export const UNIT_HANDSHAKE = 0x01;
export const UNIT_SEALED = 0x02;

const enc = new TextEncoder();
const dec = new TextDecoder();

function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  globalThis.crypto.getRandomValues(out);
  return out;
}

export function b64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function unb64(str: string): Uint8Array {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function b64url(bytes: Uint8Array): string {
  return b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function unb64url(str: string): Uint8Array {
  let padded = str.replace(/-/g, "+").replace(/_/g, "/");
  const mod = padded.length % 4;
  if (mod === 2) padded += "==";
  else if (mod === 3) padded += "=";
  return unb64(padded);
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  if (clean.length % 2 !== 0) throw new Error("invalid hex length");
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export interface Identity {
  seed: Uint8Array; // 32-byte Ed25519 secret
  pub: Uint8Array; // 32-byte Ed25519 public
}

export function newIdentity(seed: Uint8Array = randomBytes(32)): Identity {
  return { seed, pub: ed25519.getPublicKey(seed) };
}

export function sign(id: Identity, msg: Uint8Array | string): Uint8Array {
  return ed25519.sign(typeof msg === "string" ? enc.encode(msg) : msg, id.seed);
}

export function verify(pub: Uint8Array, msg: Uint8Array | string, sig: Uint8Array): boolean {
  try {
    return ed25519.verify(sig, typeof msg === "string" ? enc.encode(msg) : msg, pub);
  } catch {
    return false;
  }
}

export function sshWirePubkey(pub: Uint8Array): string {
  const name = enc.encode("ssh-ed25519");
  const buf = new Uint8Array(4 + name.length + 4 + 32);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, name.length);
  buf.set(name, 4);
  dv.setUint32(4 + name.length, 32);
  buf.set(pub, 8 + name.length);
  return b64(buf);
}

export function parseSshWirePubkey(s: string): Uint8Array | null {
  const raw = unb64(s);
  if (raw.length < 51) return null;
  if (dec.decode(raw.slice(4, 15)) !== "ssh-ed25519") return null;
  return raw.slice(19, 51);
}

export function fingerprint(pub: Uint8Array): string {
  return "SHA256:" + b64(sha256(pub)).replace(/=+$/, "");
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export const clientSigMsg = (ephC: Uint8Array): Uint8Array =>
  concat(enc.encode("paloally-hs1|c|"), ephC);

export const hostSigMsg = (ephC: Uint8Array, ephH: Uint8Array): Uint8Array =>
  concat(enc.encode("paloally-hs1|h|"), ephC, ephH);

export function deriveKeys(
  shared: Uint8Array,
  ephC: Uint8Array,
  ephH: Uint8Array,
): { c2h: Uint8Array; h2c: Uint8Array } {
  const salt = concat(ephC, ephH);
  return {
    c2h: hkdf(sha256, shared, salt, enc.encode("paloally c2h"), 32),
    h2c: hkdf(sha256, shared, salt, enc.encode("paloally h2c"), 32),
  };
}

export function nonceFor(counter: bigint): Uint8Array {
  const n = new Uint8Array(12);
  new DataView(n.buffer).setBigUint64(4, counter);
  return n;
}

export class Sealer {
  private counter = 0n;
  private readonly key: Uint8Array;

  constructor(key: Uint8Array) {
    this.key = key;
  }

  seal(plaintext: Uint8Array | string): Uint8Array {
    const pt = typeof plaintext === "string" ? enc.encode(plaintext) : plaintext;
    const ct = chacha20poly1305(this.key, nonceFor(this.counter++)).encrypt(pt);
    return concat(new Uint8Array([UNIT_SEALED]), ct);
  }
}

export class Opener {
  private counter = 0n;
  private readonly key: Uint8Array;

  constructor(key: Uint8Array) {
    this.key = key;
  }

  open(unit: Uint8Array): string {
    if (unit[0] !== UNIT_SEALED) throw new Error("not a sealed unit");
    const pt = chacha20poly1305(this.key, nonceFor(this.counter)).decrypt(unit.slice(1));
    this.counter++;
    return dec.decode(pt);
  }
}

export function handshakeUnit(obj: unknown): Uint8Array {
  return concat(new Uint8Array([UNIT_HANDSHAKE]), enc.encode(JSON.stringify(obj)));
}

export function parseHandshake(unit: Uint8Array): Record<string, unknown> {
  if (unit[0] !== UNIT_HANDSHAKE) throw new Error("expected handshake unit");
  return JSON.parse(dec.decode(unit.slice(1))) as Record<string, unknown>;
}

export interface Secure {
  sealer: Sealer;
  opener: Opener;
}

export function hostAccept(
  hello: Record<string, unknown>,
  host: Identity,
  lookupDevice: (deviceId: string) => Uint8Array | null,
  ephSeed: Uint8Array = randomBytes(32),
): { reply: Uint8Array; secure: Secure; deviceId: string } {
  if (hello?.t !== "hello" || hello.v !== 1) throw new Error("bad hello");
  const deviceId = String(hello.device_id ?? "");
  const devicePub = lookupDevice(deviceId);
  if (!devicePub) throw new Error("unknown device");
  const ephC = unb64(String(hello.eph ?? ""));
  if (ephC.length !== 32) throw new Error("bad eph");
  if (!verify(devicePub, clientSigMsg(ephC), unb64(String(hello.sig ?? "")))) {
    throw new Error("bad device signature");
  }
  const ephH = x25519.getPublicKey(ephSeed);
  const shared = x25519.getSharedSecret(ephSeed, ephC);
  const { c2h, h2c } = deriveKeys(shared, ephC, ephH);
  const reply = handshakeUnit({
    t: "welcome",
    v: 1,
    eph: b64(ephH),
    sig: b64(sign(host, hostSigMsg(ephC, ephH))),
  });
  return { reply, secure: { sealer: new Sealer(h2c), opener: new Opener(c2h) }, deviceId };
}

export function clientHello(
  device: Identity,
  deviceId: string,
  ephSeed: Uint8Array = randomBytes(32),
) {
  const ephC = x25519.getPublicKey(ephSeed);
  const unit = handshakeUnit({
    t: "hello",
    v: 1,
    device_id: deviceId,
    eph: b64(ephC),
    sig: b64(sign(device, clientSigMsg(ephC))),
  });
  return {
    unit,
    finish(welcome: Record<string, unknown>, hostPub: Uint8Array): Secure {
      if (welcome?.t !== "welcome") {
        throw new Error(String(welcome?.error ?? "handshake rejected"));
      }
      const ephH = unb64(String(welcome.eph));
      if (!verify(hostPub, hostSigMsg(ephC, ephH), unb64(String(welcome.sig)))) {
        throw new Error("bad host signature");
      }
      const shared = x25519.getSharedSecret(ephSeed, ephH);
      const { c2h, h2c } = deriveKeys(shared, ephC, ephH);
      return { sealer: new Sealer(c2h), opener: new Opener(h2c) };
    },
  };
}
