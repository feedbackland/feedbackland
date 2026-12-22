<div align="center">

# Feedbackland

**Self-hosted user feedback: an embeddable widget, a feedback board, and AI-powered insights.**

<p>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
  <a href="https://www.npmjs.com/package/feedbackland-react"><img alt="npm" src="https://img.shields.io/npm/v/feedbackland-react?color=blue&label=widget"></a>
</p>

<p>
  <a href="SELFHOSTING.md">Get started</a> ·
  <a href="feedbackland-react/README.md">Widget docs</a>
</p>

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/homepage_dark_mode.png">
  <img src="screenshots/homepage_light_mode.png" alt="A Feedbackland feedback board, where users post, upvote, and comment">
</picture>

## Run it yourself

Build the self-hosting candidate from its checkout with Docker and Compose. Start with a new database and an unused project name.

```bash
git clone --branch single-tenant-self-hosting https://github.com/feedbackland/feedbackland.git
cd feedbackland
docker build --tag feedbackland:dev .
FEEDBACKLAND_IMAGE=feedbackland:dev docker compose -p feedbackland-demo up
```

After the candidate merges into `main`, omit `--branch single-tenant-self-hosting` when cloning. Open `http://localhost:3000`. For PowerShell and the full candidate check, see [Run it with Docker](SELFHOSTING.md#run-it-with-docker).

Setup asks for its one-time code, your product's name, your name, your email
and a password. The generated code is in the private startup log.

For a disposable deployment, see [external PostgreSQL](SELFHOSTING.md#external-postgresql)
and [HTTPS with Caddy](SELFHOSTING.md#https-with-caddy). Review the
[deployment templates](SELFHOSTING.md#deployment-templates-and-replicas),
[backup and restore procedures](SELFHOSTING.md#backups-and-private-restore)
and [security policy](SECURITY.md) before moving data. Published images
and one-click installs are still pending release acceptance.

## The widget

Widget 3.x works with server 1.x. This branch contains the v3 candidate.
Until publication, run `npm ci` at the repository root, then
`npm pack -w feedbackland-react`. Install the resulting local tarball in
your React project. After publication, use the major version below.

```bash
npm install feedbackland-react@^3
```

```tsx
import { FeedbackButton } from "feedbackland-react";

export function BoardDrawer() {
  return <FeedbackButton url="https://feedback.yourcompany.com" />;
}

export function BoardPopover() {
  return <FeedbackButton url="https://feedback.yourcompany.com" widget="popover" />;
}
```

Use the board's root URL. Widget 2.11 and later 2.x versions can also
connect to server 1.x with the root URL supplied explicitly. Earlier
versions are unsupported.
[Widget docs →](feedbackland-react/README.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/widget_opened_dark_mode.png">
  <img src="screenshots/widget_opened_light_mode.png" alt="The Feedbackland widget opened as a drawer inside an app">
</picture>

## AI insights

Connect OpenRouter in Admin to generate insight reports and ask questions about board feedback. Board and Activity search support exact text without a key. With semantic search enabled, OpenRouter receives the search query and Feedbackland checks candidate text locally. [AI configuration](SELFHOSTING.md#ai-configuration-in-this-development-milestone)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="screenshots/insights_dark_mode.png">
  <img src="screenshots/insights_light_mode.png" alt="Ranked insights generated from feedback posts">
</picture>

## Open source, and yours

- **MIT-licensed** — free for any and all purposes.
- **No hosted account required, no telemetry or phone-home.** There is no Feedbackland
  service; there is only your instance.
- **One `pg_dump` takes everything** — posts, comments, accounts and images —
  so moving or leaving is a restore away.

## License

[MIT](LICENSE)
