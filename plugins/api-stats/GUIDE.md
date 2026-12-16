# API Stats Usage Guide

View model call counts, success rate, latency, and returned token usage, and expand a single call's request parameters, actual request, and response to easily diagnose generation failures or parameter issues.

## Getting Started

1. Enable "API Stats" in the plugin list.
2. View stats in the "API Stats" tab under "Settings → Plugins → API Stats"; for a sidebar entry, enable "Show API Stats in sidebar" in "Stats Settings" (off by default).
3. Generate content with a model or chat, and new calls appear in the stats automatically.

Calls made before enabling are not backfilled. Disabling the plugin stops recording, while existing records are kept.

## Settings

Change settings in the Settings tab under "Settings → Plugins → API Stats", then click "Save Settings".

- **Show API Stats in sidebar**: Off by default; when on, an "API Stats" entry appears in the sidebar.
- **Default stats range**: Choose Today, Last 7 days, Last 30 days, or All time; used the next time you open the stats page, defaulting to Last 30 days.
- **Record new calls**: When off, recording is paused and existing records are kept; in-progress calls still record their final result. Turning it back on resumes recording new calls.
- **Record requests and responses**: On by default. When on, saves prompts, message text, tool names, response text summaries, and the actual requests sent to the model service for image, audio, and video calls to aid troubleshooting; when off, new calls keep only model, type, latency, and tokens.

Settings belong to the current plugin and are stored in the current browser or local workspace; they persist across refresh, reload, or disabling.

## Filtering and Viewing

Filter by time, call type, channel, model, and result. Switch to "Daily Stats" to view daily changes, and click a date to view that day's details; "Model Summary" compares call counts and latency across models.

In "Call Records", click "View" to see the call's request parameters (prompts, messages, tool names, asset counts, parameters), actual request, and response summary (text, task status, error code). The actual request is the final address, headers, and body sent to the model service along with the returned status and content; it is recorded only for image, audio, and video calls, not for text or chat. Failed calls show an error message and error code: if the model service returned an error description, it is shown; otherwise the host's fixed message is shown. Addresses and keys are never displayed.

"Export filtered records" downloads all matching records, regardless of current pagination. "Clear records" requires confirmation and deletes only call records, keeping plugin settings.

## Understanding the Numbers

- **Success rate**: Successful calls divided by the total of successful and failed calls, excluding canceled, in-progress, and unconfirmed calls.
- **Average latency**: Counts only successful and failed calls. P95 means at least 95% of those calls finish within this value.
- **Token usage**: Sums only usage actually returned by the model; shows "—" when no usage is returned and never estimates cost.
- **Video calls**: One video generation is recorded as a single row. After submission it shows "In progress" and changes to success or failure once the final result is queried; latency is the total time from submission to result. The actual request includes the submission request and the last query. Intermediate "still generating" queries are not recorded separately.
- **Chat calls**: A conversation may call the model multiple times; each call is counted separately, and the conversation summary is listed separately.

Stats do not include external agents' own calls and do not record duplicate requests inside a generation process individually. Calls whose results have not arrived at refresh or disable time show "Unconfirmed" and are not automatically retried.

## Data Storage

The web version stores data in the current browser; the local workbench stores data in the current workspace. When "Record requests and responses" is on, prompts, message text, and response text summaries are saved, up to 8000 characters per item and the most recent 12 messages; image, audio, and video calls also save the actual request, including service address and headers, with keys masked, while files such as images are recorded only by type and size. After turning the switch off, new records no longer contain content, and existing records are kept.

Records are not uploaded or cleaned up automatically.
