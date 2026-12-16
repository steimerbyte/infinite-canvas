# @basketikun/canvas-proxy

The local forwarding proxy for Infinite Canvas. Direct browser access to third-party AI APIs is often blocked by CORS; with this proxy running, the web page sends requests to the local machine first, which then forwards them to the target address.

The proxy only forwards: it does not rewrite request bodies, does not validate API keys, and does not write any logs to disk.

## Usage

```bash
npx @basketikun/canvas-proxy@latest
```

It listens on `http://127.0.0.1:23210` by default. Enter this address in Infinite Canvas under "Settings → Local Proxy" and turn it on.

Include `@latest` because npx caches downloaded versions; without it, you may keep running an old version.

Optional arguments:

```bash
npx @basketikun/canvas-proxy@latest --port 23210 --host 127.0.0.1
```

The `PORT` / `HOST` environment variables are also supported.

## Forwarding Rules

Append the full target address after the proxy address:

```
http://127.0.0.1:23210/https://api.openai.com/v1/models
        └─── proxy address ──┘└────── target address ──────┘
```

The request method, request headers (except hop-by-hop headers such as `host`), and request body are forwarded as-is; the response status code, response headers, and response body are returned as-is, with permissive CORS headers added. SSE streaming responses are passed through chunk by chunk without buffering.

Requesting the root path `/` returns proxy version information for connectivity checks and is not recorded in the forwarding log.

Sync uses a separate path `/_sync/<encodeURIComponent(full target address)>`. The proxy only decodes the outer encoding, preserving percent signs in file names and already-encoded path segments within the target address. Sync requests may carry authentication headers required by the remote; local cookies, workspace passphrases, and proxy authentication headers are removed, and the upstream `Set-Cookie` is not returned either. If the remote requires a redirect, sync stops; enter the final service address in the connection settings.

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

The proxy listens on `127.0.0.1` only by default, accessible only from this machine. It forwards any request to any address; do not expose it to the public internet with `--host 0.0.0.0`. API keys are still held by the browser and forwarded with requests; the proxy itself does not store them.

## Requirements

Node.js >= 18.
