# @basketikun/canvas-proxy

The local forwarding proxy for Infinite Canvas. Direct browser access to third-party AI APIs is often blocked by CORS; with this proxy running, the web page sends requests to the local machine first, which then forwards them to the target address.

The proxy only forwards: it does not rewrite request bodies, does not validate API keys, and does not write any logs to disk.

## Usage

Start the proxy with the origin of the Infinite Canvas web page you use:

```bash
npx @basketikun/canvas-proxy@latest --allow-origin http://localhost:3000
```

Use the page's exact origin (scheme, host and port, for example `https://canvas.example.com`). The copy button under "Settings → Local Proxy" includes the current site origin automatically.

It listens on `http://127.0.0.1:23210` by default. Enter this address in Infinite Canvas under "Settings → Local Proxy" and turn it on.

Include `@latest` because npx caches downloaded versions; without it, you may keep running an old version.

Optional arguments:

```bash
npx @basketikun/canvas-proxy@latest --port 23210 --host 127.0.0.1 --allow-origin http://localhost:3000 --allow-origin https://canvas.example.com
```

`--allow-origin` may be repeated or given a comma-separated list. The `PORT`, `HOST` and `ALLOWED_ORIGINS` (comma-separated origins) environment variables are also supported. Without configured allowed origins, browser requests carrying an `Origin` header are rejected with `403` and no CORS headers are returned; wildcards such as `*` are not supported.

## Forwarding Rules

Append the full target address after the proxy address:

```
http://127.0.0.1:23210/https://api.openai.com/v1/models
        └─── proxy address ──┘└────── target address ──────┘
```

The request method, request headers (except hop-by-hop headers such as `host`, and browser `cookie`/`cookie2` headers), and request body are forwarded as-is; the response status code, response headers, and response body are returned as-is, with CORS headers added only for configured origins. SSE streaming responses are passed through chunk by chunk without buffering.

Requests with an `Origin` header that is not in the allowlist are rejected with `403`. Browser preflight `OPTIONS` requests are answered directly for allowed origins. Requests without an `Origin` header (for example command-line tools) are allowed.

Targets on `localhost`, loopback or unspecified addresses, this machine's hostname, and host names resolving to loopback are rejected with `403`. LAN and private-network targets remain allowed for local model services. Redirects are re-validated against the same rules, and `Authorization` is not forwarded when a redirect changes origin.

Requesting the root path `/` returns proxy version information for connectivity checks and is not recorded in the forwarding log; the same origin allowlist applies.

Sync uses a separate path `/_sync/<encodeURIComponent(full target address)>`. The proxy only decodes the outer encoding, preserving percent signs in file names and already-encoded path segments within the target address. The same origin allowlist and loopback target checks apply. Sync requests may carry authentication headers required by the remote; local cookies, workspace passphrases, proxy authentication headers, `Origin` and `Referer` are removed, and the upstream `Set-Cookie` is not returned either. If the remote requires a redirect, sync stops; enter the final service address in the connection settings.

Sync responses carry `x-canvas-sync-proxy: 1`. An older proxy returns ordinary version information for unknown paths, and the workbench will stop the operation; in that case, start the new proxy with the command above and retry. Actual `OPTIONS` probes are forwarded to the selected service; cross-origin preflight requests with `Access-Control-Request-Method` from the browser are answered directly by the proxy. Canceling a sync also aborts in-flight network reads.

## Forwarding Log

Each forwarded request prints one line in the terminal, including the time, method, full target address, upstream status code, and elapsed time:

```
4:05:42 PM GET https://api.openai.com/v1/models -> 200 0.9s
4:05:43 PM POST https://api.openai.com/v1/images/generations -> 200 26.4s
4:05:45 PM GET https://api.example.com/v1/models -> failed (fetch failed) 1.6s
```

Logs are printed when upstream response headers arrive, so streaming requests appear immediately as a line rather than waiting for the entire response to finish. Terminal logs include the target URL and do not record request headers or bodies. Check URLs for signatures and sensitive parameters before sharing logs.

## Security Notes

The proxy listens on `127.0.0.1` only by default, accessible only from this machine. Starting with `--host` / `HOST` set to a non-loopback address prints a warning because the proxy has no authentication.

Cross-origin browser access is restricted to explicitly configured origins (`--allow-origin` / `ALLOWED_ORIGINS`). Requests from other origins are rejected, browser cookies are not forwarded, and loopback targets are blocked. Any other target address can still be forwarded, so do not expose the proxy to the public internet. API keys are still held by the browser and forwarded with requests; the proxy itself does not store them.

## Requirements

Node.js >= 18.
