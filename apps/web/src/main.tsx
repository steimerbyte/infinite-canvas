import { startBrowser } from "@infinite-canvas/workbench/startup/browser";

void startBrowser().then(() => import("./bootstrap")).catch((error) => {
    console.error("[web] startup failed", error);
    const root = document.getElementById("root")!;
    root.textContent = "The canvas cannot be opened right now. Make sure the browser allows saving site data, then try again.";
    const button = document.createElement("button");
    button.textContent = "Retry";
    button.onclick = () => location.reload();
    root.append(button);
});
