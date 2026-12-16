# Multi-Format Renderer Guide

Edit web snippets, formatted text, and vector graphics on the same canvas.

## Add Content

After enabling the plugin, add a "Content Render" node from the canvas create menu, select it and click "Edit" in the toolbar, choose HTML, Markdown, or SVG format at the top and enter content, then click "Preview" to view the result.

- **HTML**: Displays web snippets; use the node toolbar to switch between edit, preview, and interactive states.
- **Markdown**: Write headings, lists, code, and links, and view the formatted result.
- **SVG**: Write or paste vector graphics content and view the graphic preview.

## Generate with AI

Clicking the node opens a dialog below; enter a request and press Enter or click Send to generate content in the current format using the default text model and display it directly. If the node already has content, it is modified based on existing content; upstream text connected to the node is used as reference. Before generating, select a text model in channel settings.

## Use Upstream Text

Connect a text node to an HTML-format node and use {{input}} in the HTML to reference upstream text, making it easy to place generated text into a display template.

## Operate the Node

Type in the editor when editing content; use the area outside the node and the toolbar to move or resize the node. To operate controls in an HTML preview, enable interaction first.

Disabling the plugin does not delete existing canvas content; re-enable it to continue editing and previewing.
