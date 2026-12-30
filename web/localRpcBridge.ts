import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createConnection, type Socket } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import type { Plugin } from "vite";

const WS_MAGIC = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const BRIDGE_PATH = "/__local_rpc";
const STATUS_PATH = "/__local_rpc/status";

function resolveSocketPath(): string {
  const root = process.env.PALOALLY_HOME ?? join(homedir(), ".paloally");
  const candidate = join(root, "run", "host.sock");
  if (Buffer.byteLength(candidate) <= 100) return candidate;
  const hash = createHash("sha256").update(root).digest("hex").slice(0, 16);
  return join("/tmp", `paloally-${hash}.sock`);
}

function isLoopbackAddress(addr: string | undefined): boolean {
  if (!addr) return false;
  return addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";
}

function checkSocketAvailable(sockPath: string): Promise<boolean> {
  if (!existsSync(sockPath)) return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      sock.destroy();
      resolve(ok);
    };
    const sock = createConnection(sockPath);
    sock.setTimeout(500);
    sock.once("connect", () => finish(true));
    sock.once("timeout", () => finish(false));
    sock.once("error", () => finish(false));
  });
}

function encodeWsFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function sendWsText(ws: Duplex, text: string): void {
  if (ws.destroyed || !ws.writable) return;
  ws.write(encodeWsFrame(0x01, Buffer.from(text, "utf8")));
}

function attachWsDecoder(
  ws: Duplex,
  handlers: {
    onText: (text: string) => void;
    onClose: () => void;
  },
): void {
  let buf = Buffer.alloc(0);
  let fragOpcode: number | null = null;
  let fragParts: Buffer[] = [];

  ws.on("data", (chunk: Buffer) => {
    buf = buf.length === 0 ? chunk : Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const b0 = buf[0];
      const b1 = buf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (buf.length < 4) return;
        payloadLen = buf.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buf.length < 10) return;
        const bigLen = buf.readBigUInt64BE(2);
        if (bigLen > BigInt(64 * 1024 * 1024)) {
          ws.destroy();
          handlers.onClose();
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      const maskOffset = offset;
      if (masked) offset += 4;
      if (buf.length < offset + payloadLen) return;

      const payload = Buffer.from(buf.subarray(offset, offset + payloadLen));
      if (masked) {
        const m0 = buf[maskOffset];
        const m1 = buf[maskOffset + 1];
        const m2 = buf[maskOffset + 2];
        const m3 = buf[maskOffset + 3];
        for (let i = 0; i < payload.length; i++) {
          const k = i & 3;
          payload[i] ^= k === 0 ? m0 : k === 1 ? m1 : k === 2 ? m2 : m3;
        }
      }
      buf = buf.subarray(offset + payloadLen);

      if (opcode === 0x08) {
        // Close
        if (!ws.destroyed && ws.writable) {
          ws.write(encodeWsFrame(0x08, Buffer.alloc(0)));
        }
        ws.end();
        handlers.onClose();
        return;
      }
      if (opcode === 0x09) {
        // Ping -> Pong
        if (!ws.destroyed && ws.writable) {
          ws.write(encodeWsFrame(0x0a, payload));
        }
        continue;
      }
      if (opcode === 0x0a) {
        // Pong
        continue;
      }

      if (opcode === 0x01 || opcode === 0x00) {
        if (opcode === 0x01 && fin) {
          handlers.onText(payload.toString("utf8"));
        } else if (opcode === 0x01 && !fin) {
          fragOpcode = 0x01;
          fragParts = [payload];
        } else if (opcode === 0x00 && fragOpcode === 0x01) {
          fragParts.push(payload);
          if (fin) {
            const full = Buffer.concat(fragParts);
            fragOpcode = null;
            fragParts = [];
            handlers.onText(full.toString("utf8"));
          }
        }
      }
    }
  });

  ws.on("close", handlers.onClose);
  ws.on("error", handlers.onClose);
}

function handleUpgrade(req: IncomingMessage, socket: Duplex): void {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (url.pathname !== BRIDGE_PATH) return;

  if (!isLoopbackAddress(req.socket.remoteAddress)) {
    socket.write("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
    socket.destroy();
    return;
  }

  const key = req.headers["sec-websocket-key"];
  if (!key || typeof key !== "string") {
    socket.write("HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n");
    socket.destroy();
    return;
  }

  const accept = createHash("sha1").update(key + WS_MAGIC).digest("base64");
  socket.write(
    [
      "HTTP/1.1 101 Switching Protocols",
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Accept: ${accept}`,
      "",
      "",
    ].join("\r\n"),
  );

  const sockPath = resolveSocketPath();
  let closed = false;
  let unixSock: Socket | null = null;

  const cleanup = () => {
    if (closed) return;
    closed = true;
    unixSock?.destroy();
    unixSock = null;
    if (!socket.destroyed) socket.destroy();
  };

  if (!existsSync(sockPath)) {
    sendWsText(
      socket,
      JSON.stringify({
        error: { message: "本机 PaloAlly 服务未运行" },
      }),
    );
    socket.write(encodeWsFrame(0x08, Buffer.alloc(0)));
    cleanup();
    return;
  }

  unixSock = createConnection(sockPath);
  let lineBuf = Buffer.alloc(0);

  unixSock.on("data", (chunk: Buffer) => {
    lineBuf = lineBuf.length === 0 ? chunk : Buffer.concat([lineBuf, chunk]);
    let nl: number;
    while ((nl = lineBuf.indexOf(0x0a)) >= 0) {
      const line = lineBuf.subarray(0, nl).toString("utf8").trim();
      lineBuf = lineBuf.subarray(nl + 1);
      if (line) sendWsText(socket, line);
    }
  });

  unixSock.on("close", cleanup);
  unixSock.on("error", cleanup);

  attachWsDecoder(socket, {
    onText: (text) => {
      if (!unixSock || unixSock.destroyed) return;
      const line = text.endsWith("\n") ? text : `${text}\n`;
      unixSock.write(line, "utf8");
    },
    onClose: cleanup,
  });
}

function attachBridge(server: {
  middlewares: {
    use: (
      handler: (
        req: IncomingMessage,
        res: ServerResponse,
        next: () => void,
      ) => void,
    ) => void;
  };
  httpServer: {
    on: (
      event: "upgrade",
      listener: (req: IncomingMessage, socket: Duplex) => void,
    ) => void;
  } | null;
}): void {
  server.middlewares.use((req, res, next) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== STATUS_PATH) {
      next();
      return;
    }
    if (!isLoopbackAddress(req.socket.remoteAddress)) {
      res.statusCode = 403;
      res.end("forbidden");
      return;
    }
    const sockPath = resolveSocketPath();
    void checkSocketAvailable(sockPath).then((available) => {
      res.statusCode = 200;
      res.setHeader("content-type", "application/json");
      res.setHeader("cache-control", "no-store");
      res.end(JSON.stringify({ available }));
    });
  });

  server.httpServer?.on("upgrade", (req, socket) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== BRIDGE_PATH) return;
    handleUpgrade(req, socket);
  });
}

/**
 * Loopback-only Vite plugin bridging the browser straight to the running local
 * PaloAlly daemon's Unix socket (`~/.paloally/run/host.sock`), completely
 * bypassing the relay for same-machine development & walkthroughs.
 */
export function localRpcBridgePlugin(): Plugin {
  return {
    name: "palo-local-rpc-bridge",
    configureServer(server) {
      attachBridge(server);
    },
    configurePreviewServer(server) {
      attachBridge(server);
    },
  };
}
