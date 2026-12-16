import { createRoot } from "react-dom/client";
import App from "./App";
import { openSession, saveAndClose } from "./editor/io/session";

function connect(event: MessageEvent) {
    if (event.source !== parent || event.data !== "director-desk:open" || !event.ports[0]) return;
    window.removeEventListener("message", connect);
    const root = createRoot(document.getElementById("root")!);
    const port = event.ports[0];
    void openSession(port).then(() => root.render(<App />)).catch(() => root.render(<>
        <p role="alert">Failed to read the scene. Close Director Desk and try again.</p>
        <button type="button" className="desk-text-action" onClick={() => void saveAndClose()}>Close Director Desk</button>
    </>));
}
window.addEventListener("message", connect);
