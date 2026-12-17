// Local service push channel. WebSocket does not consume the browser's 6 regular connections per origin, so opening multiple pages will not block other requests.
// Reconnect 3 seconds after disconnect, matching the default reconnect interval of EventSource.
export function openLocalSocket(path: string, onMessage: (type: string, data: any) => void, onClose: () => void) {
    let socket: WebSocket;
    let timer: ReturnType<typeof setTimeout>;
    let closed = false;
    const connect = () => {
        const protocol = location.protocol === "https:" ? "wss:" : "ws:";
        socket = new WebSocket(`${protocol}//${location.host}${path}`);
        socket.onmessage = (event) => {
            const message = JSON.parse(event.data) as { type: string; data: unknown };
            onMessage(message.type, message.data);
        };
        socket.onclose = () => {
            if (closed) return;
            onClose();
            timer = setTimeout(connect, 3000);
        };
    };
    connect();
    return () => {
        closed = true;
        clearTimeout(timer);
        socket.close();
    };
}
