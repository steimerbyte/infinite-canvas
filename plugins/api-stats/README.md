# API Stats

Records call counts, success rate, latency, channel, group, model, and returned token usage through host model call events, and lets you view the request and response summary of each call. After enabling, view stats in "Settings → Plugins → API Stats"; enable "Show API Stats in sidebar" to add a sidebar entry. The default stats range and recording switches are saved in the Settings tab in the same place; see [GUIDE](./GUIDE.md) for usage.

## Local Development

Run at the repository root:

```bash
pnpm install
pnpm --dir plugins/api-stats dev
```

When the workbench is not running, run `pnpm dev` in another terminal; if a workbench is already running, use it directly. Refresh the dev page, enable "API Stats" under "Settings → Plugins", and open the stats page from the "API Stats" tab in the plugin settings. After changing code, wait for watch to finish, then click "Reload" on the plugin. An installed npm package with the same ID takes precedence over dev output, so uninstall that installed version before debugging from source.

When installing from a software source, first run `pnpm --dir plugins/api-stats build`, then publish the package from the plugin directory to your own software source. The package name is `canvas-plugin-api-stats` and is not currently published to public npm. See [Plugin Development Docs](../../apps/docs/content/docs/development/plugin-development.mdx) for details.

## Counting Rules

- Regular image, text, and audio calls are recorded as one model operation initiated by the app; returning multiple images in a batch is still one operation. Latency covers the time this operation waited for the result, not a network latency measurement.
- Video submission and status queries are shown separately; a successful submission only means a task or result was obtained, not that the async video has finished generating. A query returning a failed task status is marked as failed.
- Built-in chat is recorded per AI SDK model request each turn; tool execution is not counted as an extra model request; conversation summaries are a separate category. Only tokens returned by the model are summed; missing usage or cost is not estimated.
- This is application model call statistics, not general network packet capture. Multiple requests and retries inside scripts, as well as background polling performed by local services themselves, are not counted individually; model list reads, asset downloads, storage, software source requests, and external agents' own model calls are not counted.
- Request and response summaries come from host unified call events and include prompts, text messages, tool names, image/video/audio counts, parameters, and response text; they do not include image encodings, headers, service addresses, or keys.
- Success rate is successes divided by successes plus failures; canceled, in-progress, and unconfirmed results are not included in the denominator. Average latency counts only successful and failed calls.
- Only calls started after the plugin is enabled are recorded; history is not backfilled. Records that have not received an end event during refresh, reload, or disable show "Unconfirmed"; results are not guessed and the model is not automatically retried.

## Storage and Privacy

Records are saved through plugin private storage: Web uses the current browser, and the local workbench uses the current workspace. Disabling or uninstalling keeps existing records; after disabling, new calls are no longer recorded. Filtering by today, last 7 days, last 30 days, all time, or custom dates is supported, and can be combined with channel, model, type, and status. Calls are grouped into local dates by start time; clicking a date in the daily summary shows that day's details. Model summary and overview both show P95 latency, meaning at least 95% of successful and failed records finish within this time.

"Export filtered records" downloads all matching details as JSON, including all pages, using the same counting rules as above.

Records do not include keys, service addresses, or headers; when "Record requests and responses" is on, prompts, message text, tool names, and response text summaries are saved, with at most 8000 characters per prompt/response, at most the latest 12 messages, and only image counts for images. When off, new calls no longer save content, and existing records are kept. There is no background upload or automatic cleanup. The record list is paginated, and pagination does not discard records; "Clear records" deletes all stats after confirmation, and calls not yet finished before clearing are not retroactively added back.

## Acceptance

1. After enabling, make image, text, audio, and video calls respectively, and check type and status; video submissions and queries should be visible separately.
2. Use test channels to verify success, failure, and cancellation; streaming failures must not show as success, and unknown tokens must not display as known usage.
3. When built-in chat triggers multi-turn tool calls, each turn's model request is counted independently; the conversation summary is recorded as one additional entry.
4. Filter by channel, model, and failed status, and check totals; refresh should restore records, and calls during the disabled period should not add records.
5. Click "View" in call records to open details, and check the request prompt/message and response text; after turning off "Record requests and responses", new records no longer include this content.
6. Before clearing, cancel the confirmation and records remain unchanged; confirm to clear. On save failure, keep current in-memory records and prompt to retry saving, without calling the model again.
