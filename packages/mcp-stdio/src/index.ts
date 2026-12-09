#!/usr/bin/env node
/**
 * Thin stdio-to-Streamable-HTTP MCP proxy so stdio-only MCP clients can connect
 * to a local or Cloudflare-Tunnel-hosted Agent Video Studio instance.
 *
 * Env:
 *   STUDIO_URL        e.g. https://video.example.com (default http://localhost:3000)
 *   STUDIO_API_TOKEN  optional Bearer token
 */
import readline from "node:readline";

const baseUrl = (process.env.STUDIO_URL || "http://localhost:3000").replace(/\/$/, "");
const apiToken = (process.env.STUDIO_API_TOKEN || "").trim();
const mcpUrl = `${baseUrl}/mcp`;

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    };
    if (apiToken) headers.Authorization = `Bearer ${apiToken}`;

    const res = await fetch(mcpUrl, {
      method: "POST",
      headers,
      body: trimmed,
    });

    const contentType = res.headers.get("content-type") || "";
    const text = await res.text();

    if (contentType.includes("text/event-stream")) {
      for (const chunk of text.split(/\r?\n/)) {
        if (chunk.startsWith("data:")) {
          const payload = chunk.slice(5).trim();
          if (payload) process.stdout.write(`${payload}\n`);
        }
      }
    } else if (text.trim()) {
      process.stdout.write(`${text.trim()}\n`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`[mcp-stdio] proxy error: ${msg}\n`);
  }
});
