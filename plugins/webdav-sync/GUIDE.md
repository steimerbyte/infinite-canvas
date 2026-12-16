# WebDAV Sync

Open WebDAV Sync configuration in "Settings → Plugins" and enter the service URL, remote directory, username, and app password. You can save settings and test the connection before enabling; after enabling, click "Sync Now". WebDAV uses the `infinite-canvas` directory under the service root URL by default.

Sync includes canvases, canvas chats, standalone works, My Assets, and image, video, and audio creation records. After syncing, each item's name and count are shown.

Entries are merged by business save time. Deletions of canvases and plugin records are also synced. Standalone works keep the work ID, owning plugin, and their attachments; the receiving side can sync first, then enable the corresponding plugin to open them. To receive a new version of a work that is being edited, save and close the editor first. If an older work reports a missing save time, open the work, make an edit, and save, then sync again. Original files referenced by canvases, standalone works, and plugin records are transferred with the records. Model keys, connection passwords, plugin private configuration, and running model tasks stay on the local machine. Web mode uses the browser's network settings; the local workbench connects through the workspace.

Canvases are synced first, then the conversations belonging to them. Reference images in messages and images needed to continue chats are saved together; deleted sessions are also synced. Wait for a reply to finish while it is in progress; when receiving a new version of a conversation being drafted, handle the draft first and try again. The currently selected conversation stays local.

Keep settings open during sync. Closing settings or disabling the plugin cancels the operation; completed transfers are kept. Connection settings are saved separately per plugin and selected transfer method, and can be used again after re-enabling.

If you see a "source file missing or corrupted" message, restore the original file from a backup, or reselect the complete file in the work and save before retrying. If the remote directory uses an old sync format, keep the original directory and enter a new empty directory, letting a device holding complete works sync first. On conflict, wait for edits on both sides to be saved and retry; if the same file is already different on both sides, keep both original copies, re-import the file on one side and have the work reference the new file, then sync again.

After disabling, replacing, or re-enabling the plugin during sync, sync again.

When two devices modify the same remote manifest simultaneously, WebDAV services that support version checking only accept writes that still match the original version. If you see "remote changed", save current edits and sync again. Each item is saved separately; on partial failure, completed parts are kept, and "Last Sync" is updated only after the whole run succeeds.

The connection test checks the URL, account, and directory. Failure messages append the reason returned by the service, such as `HTTP 507` (insufficient space) or the raw network error. If the service URL redirects, sync stops; enter the full post-redirect URL. If sync reports that the remote version cannot be checked, confirm with the service administrator that strong ETag and conditional writes are supported. Direct cross-origin browser access also requires allowing the `If-Match` and `If-None-Match` request headers and exposing the `ETag` response header to the browser. If the service ignores conditional writes, multiple devices may still overwrite each other; use a service that supports this feature.
