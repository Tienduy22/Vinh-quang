import type { ChatEnv } from "./types";
const ALLOWED = new Set([
  "content_list",
  "content_get",
  "schema_list_collections",
  "schema_get_collection",
  "schema_list_block_types",
  "taxonomy_list",
  "taxonomy_list_terms",
  "settings_get",
  "menu_list",
  "menu_get",
]);
export class MCP {
  private session = "";
  private initialized = false;
  constructor(private env: ChatEnv) {}
  private async rpc(
    method: string,
    params: unknown,
    notification = false,
  ): Promise<any> {
    const endpoint = this.env.CHATBOT_MCP_URL;
    if (
      !endpoint ||
      !this.env.CHATBOT_MCP_TOKEN ||
      new URL(endpoint).protocol !== "https:"
    )
      throw new Error("Configure HTTPS MCP endpoint and read-only token");
    const r = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.env.CHATBOT_MCP_TOKEN}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2025-03-26",
        ...(this.session ? { "Mcp-Session-Id": this.session } : {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        ...(notification ? {} : { id: crypto.randomUUID() }),
        method,
        params,
      }),
      signal: AbortSignal.timeout(20000),
      redirect: "manual",
    });
    if (!r.ok) throw new Error("MCP HTTP " + r.status);
    this.session = r.headers.get("Mcp-Session-Id") || this.session;
    if (notification) return;
    const reader = r.body!.getReader(),
      decoder = new TextDecoder();
    let raw = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        raw += decoder.decode(value, { stream: true });
        if (raw.length > 8_000_000) throw new Error("MCP response too large");
        if (r.headers.get("Content-Type")?.includes("text/event-stream")) {
          for (const event of raw.split(/\r?\n\r?\n/).slice(0, -1)) {
            const data = event
              .split(/\r?\n/)
              .filter((l) => l.startsWith("data:"))
              .map((l) => l.slice(5).trim())
              .join("\n");
            if (!data) continue;
            const parsed = JSON.parse(data);
            if (parsed.result || parsed.error) {
              await reader.cancel();
              if (parsed.error) throw new Error("MCP RPC error");
              return parsed.result;
            }
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
    const data = JSON.parse(raw);
    if (data.error) throw new Error("MCP RPC error");
    return data.result;
  }
  async call(name: string, args: Record<string, unknown> = {}): Promise<any> {
    if (!ALLOWED.has(name)) throw new Error("MCP write blocked");
    if (!this.initialized) {
      await this.rpc("initialize", {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "vq-chatbot-readonly", version: "1.0" },
      });
      await this.rpc("notifications/initialized", {}, true);
      this.initialized = true;
    }
    const r = await this.rpc("tools/call", { name, arguments: args });
    if (r?.isError) throw new Error("MCP tool failed: " + name);
    if (r?.structuredContent) return r.structuredContent;
    const text = r?.content
      ?.filter((c: any) => c.type === "text")
      .map((c: any) => c.text)
      .join("\n");
    if (!text) throw new Error("Empty MCP result");
    return JSON.parse(text);
  }
}
