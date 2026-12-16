<p align="center">
  <img src="packages/workbench/public/logo.svg" width="96" alt="infinite-canvas logo">
</p>

<h1 align="center">Infinite Canvas</h1>

<p align="center">
  <a href="https://linux.do/"><img src="https://img.shields.io/badge/Linux.do-Community-2b6de8?style=flat-square" alt="Linux.do"></a>
  <a href="https://render.com/deploy?repo=https://github.com/basketikun/infinite-canvas"><img src="https://img.shields.io/badge/Render-Deploy-46e3b7?style=flat-square&logo=render&logoColor=111111" alt="Deploy to Render"></a>
  <a href="https://github.com/basketikun/infinite-canvas"><img src="https://img.shields.io/github/stars/basketikun/infinite-canvas?style=flat-square&logo=github" alt="GitHub stars"></a>
  <a href="https://github.com/basketikun/infinite-canvas/tags"><img src="https://img.shields.io/github/v/tag/basketikun/infinite-canvas?style=flat-square&label=version" alt="Version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-f97316?style=flat-square" alt="License"></a>
  <a href="https://vite.dev/"><img src="https://img.shields.io/badge/Vite-7-646cff?style=flat-square&logo=vite&logoColor=white" alt="Vite"></a>
  <a href="https://reactrouter.com/"><img src="https://img.shields.io/badge/React_Router-7-ca4245?style=flat-square&logo=reactrouter&logoColor=white" alt="React Router"></a>
</p>

<p align="center">
<a href="https://trendshift.io/repositories/50077?utm_source=repository-badge&amp;utm_medium=badge&amp;utm_campaign=badge-repository-50077" target="_blank" rel="noopener noreferrer"><img src="https://trendshift.io/api/badge/repositories/50077" alt="basketikun%2Finfinite-canvas | Trendshift" width="250" height="55"/></a>
</p>

<p align="center">
  <a href="apps/docs/content/docs/overview/quick-start.mdx">Quick Start</a> · <a href="apps/docs/content/docs/overview/features.mdx">Features</a> · <a href="apps/docs/content/docs/overview/render.mdx">Render Deployment</a> · <a href="apps/docs/content/docs/overview/docker.mdx">Docker Deployment</a> · <a href="apps/docs/content/docs/canvas/canvas-node-manual.mdx">Canvas Node Manual</a> · <a href="apps/docs/content/docs/canvas/canvas-shortcuts.mdx">Canvas Shortcuts</a> · <a href="SECURITY.md">Report a Vulnerability</a> · <a href="apps/docs/content/docs/progress/todo.mdx">Todo</a> · <a href="apps/cli/README.md">CLI Local Edition</a> · <a href="agent-plugins/infinite-canvas">Codex / ZCode Plugin</a>
</p>

Infinite Canvas is an open-source workbench for image creation. It brings canvas orchestration, AI image generation, reference image editing, a chat assistant, a prompt library, and asset management into a single interface, ideal for exploring visual directions and iterating on images continuously.

This repository is an independent project based on [infinite-canvas](https://github.com/basketikun/infinite-canvas) by basketikun, used under the [MIT License](LICENSE).

> [!CAUTION]
> The project is still under development and does not guarantee backward compatibility of stored data. Local storage formats may change without notice; stay tuned for future updates.
>
> If you need a stable branch of your own, we recommend forking and developing independently. For derivative work and PRs, please retain the original author information and frontend page branding.

## Sponsors

<table>
  <tr>
    <td width="190" align="center">
      <a href="https://kunrouai.com/?utm_source=infinite-canvas" target="_blank" rel="noopener noreferrer"><img src="assets/kunrouai.svg" width="163" alt="Kunrou AI"></a>
    </td>
    <td>
      <a href="https://kunrouai.com/?utm_source=infinite-canvas" target="_blank" rel="noopener noreferrer">Kunrou AI</a> is a one-stop AI visual creation platform that combines AI image generation, video generation, collaborative multi-user canvases, and Agent/MCP connectivity. It suits both individual creators and teams, and also offers source-code sales and private deployment services for enterprises—business inquiries are welcome! It also provides an <a href="https://api.kunrouai.com/?utm_source=infinite-canvas" target="_blank" rel="noopener noreferrer">API Open Platform</a> with rich AI model API endpoints for quick integration, open to developers and enterprises.
    </td>
  </tr>
  <tr>
    <td width="190" align="center">
      <a href="https://modelgo.ai/?utm_source=infinite-canvas&amp;utm_medium=sponsorship&amp;utm_content=readme&amp;campaign_id=infinite-canvas&amp;ad_group_id=readme" target="_blank" rel="noopener noreferrer"><img src="assets/modelgo.svg" width="163" alt="ModelGo"></a>
    </td>
    <td>
      <strong><a href="https://modelgo.ai/?utm_source=infinite-canvas&amp;utm_medium=sponsorship&amp;utm_content=readme&amp;campaign_id=infinite-canvas&amp;ad_group_id=readme" target="_blank" rel="noopener noreferrer">ModelGo</a> | One API Key for Multiple AI Models</strong> 🎁 New users get up to $25 in recharge credits! 🎨 Choose from image models such as GPT-Image-2, Nano Banana 3, and Seedream 5.5 for text-to-image and reference-image editing; 🎬 Generate creative videos quickly with Seedance 2.5, MiniMax H3, and other video models; 💡 Seedream 5.0 Flash text-to-image is limited-time $0.0105/image, about 95 images per $1; 💰 Seedance 2.0 Mini is 68% off for a limited time, with 720P video assets around $0.02/sec; 🧧 Enterprise invoicing supported, with WeChat Pay, Alipay, and other payment methods. <strong>🔔 Try it now: <a href="https://modelgo.ai/?utm_source=infinite-canvas&amp;utm_medium=sponsorship&amp;utm_content=readme&amp;campaign_id=infinite-canvas&amp;ad_group_id=readme" target="_blank" rel="noopener noreferrer">ModelGo website</a></strong>
    </td>
  </tr>
  <tr>
    <td width="190" align="center">
      <a href="https://go.apimart.ai/gh-infinite-canvas" target="_blank" rel="noopener noreferrer"><img src="assets/apimart.png" width="163" alt="APIMart"></a>
    </td>
    <td>
      Thanks to <strong><a href="https://go.apimart.ai/gh-infinite-canvas" target="_blank" rel="noopener noreferrer">APIMart</a></strong> for sponsoring this project! <strong><a href="https://go.apimart.ai/gh-infinite-canvas" target="_blank" rel="noopener noreferrer">APIMart</a></strong> is a low-cost API platform focused on AI image/video generation, with GPT-Image-2 as low as <strong>$0.006/image</strong>—<strong>$1</strong> generates <strong>160+ images</strong>. One async API covers both images and videos: submit tasks and get IDs, fetch results via callback; batch runs of tens of thousands never time out, and switching models requires no code changes. Pay-as-you-go with no monthly fee—register via <strong><a href="https://go.apimart.ai/gh-infinite-canvas" target="_blank" rel="noopener noreferrer">this registration link</a></strong> to get started.
    </td>
  </tr>
  <tr>
    <td width="190" align="center">
      <a href="https://www.atlascloud.ai/zh?utm_source=github&utm_medium=link&utm_campaign=infinite-canvas" target="_blank" rel="noopener noreferrer"><img src="assets/atlascloud.svg" width="163" alt="Atlas Cloud"></a>
    </td>
    <td>
      <a href="https://www.atlascloud.ai/zh?utm_source=github&utm_medium=link&utm_campaign=infinite-canvas" target="_blank" rel="noopener noreferrer">Atlas Cloud</a> is a full-modal AI inference platform that gives developers a single AI API to access video generation, image generation, and LLM APIs. Instead of managing multiple vendor integrations, you connect once and get unified access to 300+ curated models across all modalities. Check out <a href="https://www.atlascloud.ai/console/coding-plan" target="_blank" rel="noopener noreferrer">Atlas Cloud's new coding plan promotion</a> for more budget-friendly API access.
    </td>
  </tr>
  <tr>
    <td width="190" align="center">
      <a href="https://metaso.cn/minimax-h3/?s=infinite" target="_blank" rel="noopener noreferrer"><img src="assets/metaso.jpg" width="163" alt="Metaso"></a>
    </td>
    <td>
      <strong>MiniMax H3 Video Generation API | Metaso</strong> Metaso offers cost-effective MiniMax H3 video generation: 1 cent per second of video, backed by 8,000 GPUs, <strong>768P as low as CNY 0.01/sec, 1080P as low as CNY 0.016/sec</strong>. Supports direct 30-second video output; the API is <strong>OpenAI-compatible</strong> and also supports <strong>ComfyUI</strong>, cheaper than local deployment. <strong>[HappyWan] Limited-time discount: 42% off!</strong> 🎁 Register via the <a href="https://metaso.cn/minimax-h3/?s=infinite" target="_blank" rel="noopener noreferrer">exclusive link</a> to receive bonus credits and exclusive offers.
    </td>
  </tr>
  <tr>
    <td width="190" align="center">
      <a href="https://88api.net/sign-up?aff=zbs9" target="_blank" rel="noopener noreferrer"><img src="assets/88api.png" height="80" alt="88API"></a>
    </td>
    <td>
      <strong>88API | Infinite Canvas Deep-Optimized Branch</strong>
      Stronger integration of mainstream model capabilities, with a massive built-in prompt library and full parameters at full power!
      🎨&nbsp;Supports image models such as GPT-Image, Gemini, and Grok; native 124K all at the same price!
      🎬&nbsp;Supports video models such as Seedance, H3, Kling, Wan, Grok, Veo, and omni;
      🎙️&nbsp;Supports speech capabilities such as Whisper, TTS, and STT.
      From copywriting, image generation, and image editing to video generation and voiceover, one canvas links the entire creative workflow. More than model aggregation, it lets different models truly collaborate in the same workflow. 👉&nbsp;Try it now 🎁&nbsp;Register via the <a href="https://88api.net/sign-up?aff=zbs9" target="_blank" rel="noopener noreferrer">Infinite Canvas exclusive link</a> to receive bonus credits and exclusive offers.
    </td>
  </tr>
  <tr>
    <td width="190" align="center">
      <a href="https://www.infistar.cc/register?aff=4X3V9NA9&ref_source=link" target="_blank" rel="noopener noreferrer"><img src="assets/infistar.png" width="163" alt="Infistar AI"></a>
    </td>
    <td>
      <strong>Infinite Canvas × Infistar AI | Built-in Native Canvas · All-in-One Multimodal API</strong> 💡 Native integration, ready on click: Infistar AI is now natively available in Infinite Canvas! It also offers stable API relay services at up to 90% off official pricing, with fully transparent model multipliers and usage details. 🎨 Multimodal image/video generation: fully supports top image and video models such as Seedance, FLUX, Midjourney, Sora, Runway, Luma, and Kling. 🧠 Full lineup of language models: covers OpenAI, Claude, Gemini, Grok, DeepSeek, Qwen, GLM, and other mainstream models, compatible with the standard OpenAI API. ⚡ Dynamic scheduling: multi-route supply ensures high availability and avoids dropped connections. 🎁 Exclusive perks: register via the <a href="https://www.infistar.cc/register?aff=4X3V9NA9&ref_source=link" target="_blank" rel="noopener noreferrer">exclusive link</a> to enjoy bonus credits, exclusive discounts, and first-deposit benefits right away!
    </td>
  </tr>
  <tr>
    <td width="190" align="center">
      <a href="https://www.compshare.cn/video-studio?ytag=GPU_YY_YX_git_infinite-canvas" target="_blank" rel="noopener noreferrer"><img src="assets/compshare.svg" width="163" alt="CompShare"></a>
    </td>
    <td>
      <strong>H3 Video Generation API | CompShare</strong> CompShare offers cost-effective H3 video generation, covering <strong>text-to-video, first/last frame, and all-in-one reference</strong>. Supports videos up to <strong>30s</strong> and <strong>4K</strong> quality, with <strong>768P at just CNY 0.08/sec</strong>. Supports API calls, high-concurrency enterprise use, and self-service invoicing. 🎁 Register via the <a href="https://www.compshare.cn/video-studio?ytag=GPU_YY_YX_git_infinite-canvas" target="_blank" rel="noopener noreferrer">Infinite Canvas exclusive link</a> to claim free bonus credits.
    </td>
  </tr>
  <tr>
    <td width="190" align="center">
      <a href="https://www.packyapi.com/register?aff=34VV" target="_blank" rel="noopener noreferrer"><img src="assets/packycode.png" width="163" alt="PackyCode"></a>
    </td>
    <td>
      <strong>Infinite Canvas × PackyCode | Stable, Efficient API Relay Provider</strong>
      💡&nbsp;PackyCode is a stable, efficient API relay provider offering relay services for Claude Code, Codex, Gemini, and more, making AI coding a true productivity tool.
      ⚡&nbsp;Stable and efficient: features automatic failover, smart routing, unlimited concurrency, and more to keep calls reliable.
      🎁&nbsp;Exclusive perks: register via the <a href="https://www.packyapi.com/register?aff=34VV" target="_blank" rel="noopener noreferrer">exclusive link</a> and start using it right away!
    </td>
  </tr>
  <tr>
    <td width="190" align="center">
      <a href="https://heyroute.ai/basketikun" target="_blank" rel="noopener noreferrer"><img src="assets/heyroute.svg" width="163" alt="HeyRoute"></a>
    </td>
    <td>
      <strong>Infinite Canvas × HeyRoute | All-in-One Multimodal API Provider</strong>
      💡&nbsp;HeyRoute integrates deeply with Infinite Canvas, combining ideation, image generation, video production, and content development so every idea can be realized quickly.
      🎨&nbsp;Multimodal creation: supports AI image and video generation, image editing, and content generation, compatible with mainstream models such as Seedance, MiniMax-H3, Image-2, Grok Video, Flux Klein, and Gemini.
      🧠&nbsp;Rich model ecosystem: covers language models including OpenAI, Claude, Gemini, Grok, DeepSeek, Qwen, and GLM, compatible with the standard OpenAI API.
      ⚡&nbsp;Reliable, efficient calls: flexible scheduling across multiple models and routes, with clear, transparent call records for daily creation, app development, and batch production.
      🎁&nbsp;Exclusive perks: register via the <a href="https://heyroute.ai/basketikun">exclusive link</a> to receive a $15 trial credit for new users!
    </td>
  </tr>
</table>

## Core Features

- Infinite Canvas: multi-canvas projects, node drag & zoom, connections, minimap, undo/redo, import/export.
- AI Creation: uses the model channels you configure, supporting text-to-image, image-to-image, reference image editing, text Q&A, and audio and video generation.
- Canvas Assistant: chat and generate images around selected nodes and upstream nodes, inserting results back into the canvas.
- MCP Canvas Tools: the CLI Local Edition exposes canvas operations to external Agents such as Codex and Claude Code; the right-side chat uses channel text models to call the same set of tools directly.
- Codex App Plugin: automatically registers MCP and starts the local canvas after installation.
- Plugin System: includes a built-in plugin marketplace for one-click installation, updates, and management of plugins, and also supports uploading plugin packages. To develop your own workbench pages, navigation, layouts, or canvas nodes, start from the [minimal plugin template](plugins/template/).
- Custom API Calls: customize how image/video APIs are called to flexibly adapt to various relay services and self-hosted services.
- Prompt Library: includes 7 open-source prompt sources built in and supports custom standard JSON sources, fetched directly by the browser and cached locally.

For full feature details, see [Features](apps/docs/content/docs/overview/features.mdx).

If you're worried about not having a suitable image generation API, check out this free image generation project: [chatgpt2api](https://github.com/basketikun/chatgpt2api)

## Quick Start

The project offers three ways to run it:

- **CLI Local Edition (Recommended)**: full-featured; projects and channel credentials are stored in a local directory, supports plugin CLI management, and lets AI assistants such as Codex and Claude Code operate the canvas via MCP.
- **Pure Web Edition**: a pure static site with data stored in the browser; does not support external AI assistant connections, suitable for deploying a static site or for derivative development.
- **Desktop Edition**: opens the CLI Local Edition in an Electron window with the same features as the CLI, suitable for building and distributing yourself. The project does not provide desktop installers; you need to build it yourself.

### Start Locally

> The CLI Local Edition is intended for personal local use only. Do not deploy it to a server or expose it to others. The local edition has no login protection; once exposed, anyone who can access it can view your works, use your model keys, and run code on this computer. For multi-user access, develop your own or deploy the Pure Web Edition.

Requires Node.js 22 or later:

```bash
npx -y @basketikun/infinite-canvas@latest serve --open
```

After starting, open the address shown in the terminal (default `http://localhost:17371`). Projects are saved in `~/.infinite-canvas/workspace` by default; use `--data-dir` to specify another directory. To connect AI assistants, copy the MCP configuration from "Settings → Agent Configuration" on the page.

### Local Development

```bash
git clone git@github.com:basketikun/infinite-canvas.git
cd infinite-canvas
pnpm install --frozen-lockfile
pnpm dev --open
```

By default this starts the CLI local workbench with source hot reload, no build needed first. Desktop Edition uses `pnpm dev:desktop`, sharing the workspace and plugins with the CLI; Pure Web uses `pnpm dev:web`. For CLI options and data directory, see [Local Development docs](apps/docs/content/docs/development/local-development.mdx).

### Build Desktop Edition

```bash
pnpm install --frozen-lockfile
pnpm build:desktop
```

Packages the app for the current system and architecture into `apps/desktop/dist/`, sharing the `~/.infinite-canvas/workspace` workspace with the CLI. Signing, installers, and auto-update must be handled by yourself; see [Desktop Edition notes](apps/desktop/README.md) for details.

### Docker (Pure Web Edition)

```bash
git clone git@github.com:basketikun/infinite-canvas.git
cd infinite-canvas
docker compose up -d
```

The default port is 3000 after startup, accessible at `http://localhost:3000`.

On first open, go to the configuration in the top-right corner and enter your OpenAI-compatible `Base URL` and `API Key`.

If the default OpenAI API call format differs from your API, you can customize the image/video script calls.

## Screenshots

<table width="100%">
  <tr>
    <td width="50%"><img src="https://i.ibb.co/TDFvGWDT/image.png" alt="image" border="0"></td>
    <td width="50%"><img src="https://i.ibb.co/zVwJq3YS/image.png" alt="image" border="0"></td>
  </tr>
  <tr>
    <td width="50%"><img src="https://i.ibb.co/PvY3qhhK/image.png" alt="image" border="0"></td>
    <td width="50%"><img src="https://i.ibb.co/7D04LwN/image.png" alt="image" border="0"></td>
  </tr>
  <tr>
    <td width="50%"><img src="https://i.ibb.co/bj30FtS5/5.png" alt="5" border="0"></td>
    <td width="50%"><img src="https://i.ibb.co/hxRvjw51/image.png" alt="image" border="0"></td>
  </tr>
  <tr>
    <td width="50%"><img src="https://i.ibb.co/jkWsF8q1/image.png" alt="image" border="0"></td>
    <td width="50%"><img src="https://i.ibb.co/XrnfXHx7/image.png" alt="image" border="0"></td>
  </tr>
</table>

## Contact

For custom development / image generation API inquiries, feel free to reach out.

Email: 1844025705@qq.com · QQ: 1844025705

## Sponsorship

This project is open to long-term advertising sponsorship. Brands and products are welcome to advertise; your support keeps updates going!

For advertising sponsorship inquiries, please contact us via the contact details above.

## Community Support

Learn AI at Linux.do: [LinuxDO](https://linux.do/)

Click the link to join the group chat [Open Source Infinite Canvas (Group 2)]: https://qm.qq.com/q/HRt2kUnYiG

## License

This project uses the [MIT License](LICENSE). Anyone is free to use, copy, modify, distribute, sublicense, and commercially use this project, including in closed-source products.

## Star History

<a href="https://www.star-history.com/?repos=basketikun%2Finfinite-canvas&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=basketikun/infinite-canvas&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=basketikun/infinite-canvas&type=date&legend=top-left" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=basketikun/infinite-canvas&type=date&legend=top-left" />
 </picture>
</a>
