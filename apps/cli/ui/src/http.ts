const CSRF_COOKIE = "__Host-ic_csrf";
const CSRF_HEADER = "X-CSRF-Token";
const INSTALLED_FLAG = "__infiniteCanvasAuthFetchInstalled";

type AuthWindow = Window & { [INSTALLED_FLAG]?: boolean };

function readCsrfToken(): string {
    try {
        for (const part of document.cookie.split(";")) {
            const entry = part.trim();
            const index = entry.indexOf("=");
            if (index === -1 || entry.slice(0, index) !== CSRF_COOKIE) continue;
            return entry.slice(index + 1).trim();
        }
    } catch {
        // Cookies unavailable; send the request without a token.
    }
    return "";
}

function resolveUrl(input: RequestInfo | URL): URL | null {
    const raw = input instanceof Request ? input.url : String(input);
    try {
        return new URL(raw, location.origin);
    } catch {
        return null;
    }
}

export function installAuthFetch(): void {
    if (typeof window === "undefined") return;
    const scope = window as AuthWindow;
    if (scope[INSTALLED_FLAG]) return;
    scope[INSTALLED_FLAG] = true;

    const originalFetch = window.fetch;
    let redirecting = false;

    const handleUnauthorized = (response: Response, url: URL) => {
        if (response.status !== 401 || redirecting) return;
        if (url.pathname === "/login" || url.pathname.startsWith("/api/auth/") || location.pathname === "/login") return;
        redirecting = true;
        const next = location.pathname + location.search;
        location.assign(next && next !== "/" ? `/login?next=${encodeURIComponent(next)}` : "/login");
    };

    const wrapped = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const url = resolveUrl(input);
        if (!url || url.origin !== location.origin) return originalFetch.call(window, input, init);

        const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
        let requestInput: RequestInfo | URL = input;
        let requestInit: RequestInit | undefined = init;

        if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
            const token = readCsrfToken();
            if (token) {
                const headers = input instanceof Request ? new Headers(input.headers) : new Headers(init?.headers ?? {});
                if (input instanceof Request && init?.headers) {
                    new Headers(init.headers).forEach((value, key) => headers.set(key, value));
                }
                if (!headers.has(CSRF_HEADER)) headers.set(CSRF_HEADER, token);
                if (input instanceof Request) {
                    requestInput = new Request(input, { ...init, headers });
                    requestInit = undefined;
                } else {
                    requestInit = { ...init, headers };
                }
            }
        }

        const response = await originalFetch.call(window, requestInput, requestInit);
        handleUnauthorized(response, url);
        return response;
    };

    scope.fetch = wrapped as typeof fetch;
}
