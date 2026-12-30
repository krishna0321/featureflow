import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { pathToFileURL } from "node:url";
import { createHandler } from "./handler.ts";
import { supabaseRepository } from "./supabase.ts";

type Handler = (request: Request) => Promise<Response>;

export function createHttpServer(handler: Handler) {
  return createServer({requestTimeout:15_000,headersTimeout:10_000,maxHeaderSize:8192}, (incoming, outgoing) => {
    void serve(handler, incoming, outgoing);
  });
}

async function serve(handler: Handler, incoming: IncomingMessage, outgoing: ServerResponse) {
  try {
    const method = incoming.method ?? "GET";
    const origin = `http://127.0.0.1:${incoming.socket.localPort ?? 8787}`;
    const target = new URL(incoming.url ?? "/", origin);
    if (target.origin !== origin) {
      outgoing.writeHead(400, {"content-type":"application/json","cache-control":"no-store"});
      outgoing.end(JSON.stringify({error:{code:"INVALID_REQUEST",message:"Use a local relative request path."}}));
      return;
    }
    const init: RequestInit & { duplex?: "half" } = {method,headers:incoming.headers as HeadersInit};
    if (method !== "GET" && method !== "HEAD") {
      init.body = Readable.toWeb(incoming) as ReadableStream<Uint8Array>;
      init.duplex = "half";
    }
    const response = await handler(new Request(target, init));
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) outgoing.end(Buffer.from(await response.arrayBuffer()));
    else outgoing.end();
  } catch {
    if (!outgoing.headersSent) outgoing.writeHead(400, {"content-type":"application/json","cache-control":"no-store"});
    outgoing.end(JSON.stringify({error:{code:"INVALID_REQUEST",message:"The request could not be processed."}}));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.FEATUREFLOW_API_PORT ?? 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("FEATUREFLOW_API_PORT must be a valid port.");
  const handler = createHandler(() => supabaseRepository(), process.env.FEATUREFLOW_ALLOWED_ORIGIN ?? process.env.APP_ORIGIN ?? "http://localhost:5173");
  createHttpServer(handler).listen(port, "127.0.0.1", () => console.log(`FeatureFlow API is listening at http://127.0.0.1:${port}`));
}
