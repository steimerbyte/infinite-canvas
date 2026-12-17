import { startLocal } from "@infinite-canvas/workbench/startup/local";
import { installAuthFetch } from "./http";

installAuthFetch();

void startLocal().then(() => import("./bootstrap")).catch((error) => {
    console.error("[workbench] startup failed", error);
    const root = document.getElementById("root")!;
    root.textContent = "The workbench cannot be opened right now. Make sure the local program is still running, then reopen from the address shown by the start command.";
    const button = document.createElement("button");
    button.textContent = "Retry";
    button.onclick = () => location.reload();
    root.append(button);
});
