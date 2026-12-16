// A stand-in for `agy acp` as it answers words sent mid-turn (seen with agy
// 1.5.27): a prompt that comes while one runs takes the turn over, the
// earlier one answers end_turn at once, and the turn ends with the last.
const out = (o: unknown) => process.stdout.write(JSON.stringify(o) + "\n");
const say = (text: string) => out({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "s1", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } } });
let inflight: number | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d: string) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const m = JSON.parse(buf.slice(0, i));
    buf = buf.slice(i + 1);
    if (m.method === "initialize") out({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: 1 } });
    else if (m.method === "session/new") out({ jsonrpc: "2.0", id: m.id, result: { sessionId: "s1" } });
    else if (m.method === "session/prompt") {
      if (inflight !== null) out({ jsonrpc: "2.0", id: inflight, result: { stopReason: "end_turn" } });
      if (timer) clearTimeout(timer);
      inflight = m.id;
      const words = m.params.prompt[0].text;
      if (words === "first") out({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "s1", update: { sessionUpdate: "tool_call", toolCallId: "t1", name: "run_command", args: { CommandLine: "sleep 1" } } } });
      say(`got: ${words}`);
      timer = setTimeout(() => {
        out({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "s1", update: { sessionUpdate: "tool_call_update", toolCallId: "t1", status: "completed", content: [] } } });
        out({ jsonrpc: "2.0", id: inflight, result: { stopReason: "end_turn" } });
        inflight = null;
      }, 1500);
    } else if (m.id != null) out({ jsonrpc: "2.0", id: m.id, result: {} });
  }
});
