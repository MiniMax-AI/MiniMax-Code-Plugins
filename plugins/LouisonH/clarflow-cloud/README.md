# ClarFlow Cloud

Put a website, browser mini-game, or lightweight cloud service online by talking to your agent in plain language. This plugin packages the `clarflow-cloud` Skill, which walks through ClarFlow Cloud's public workflow: pick a plan, place an order, wait for activation, create the site, deploy files or a built-in template, and optionally add a domain or a small cloud service.

It is aimed at beginners and light use: no server to rent, no environment to configure, and no commands to memorize. Payment, login, and captcha steps are always completed by the user.

## Try it

```text
帮我用澄流云做一个个人主页，放昵称、简介和联系方式。
```

Expected result: the agent asks which mode you want (minimal or standard), asks for the page details, creates the site, deploys it, and returns the preview and public URLs.

```text
帮我做一个带排行榜的答题小游戏，需要提交分数和查看排名。
```

Expected result: the agent explains that a leaderboard needs standard mode, guides you through the device-code setup, creates the `leaderboard` service, and deploys the game.

## What it can build

- **Static sites and templates**: personal pages, portfolios, activity pages, and three built-in templates (蝶韵博客, 轻羽主页, 极简文志). Minimal mode needs no signup and allows one static site.
- **Browser mini-games**: single-file or multi-file HTML/CSS/JS games work in minimal mode; leaderboards, saves, and login use the preset cloud services below in standard mode.
- **WordPress, Typecho, and PHP sites**: one-click install in standard mode.
- **Lightweight cloud services**: cloud database, game leaderboard, lightweight user auth, cloud clipboard, small file sync, and short serverless functions (`python3`, `node22`, `php8`).
- **Custom domains**: CNAME + TXT verification with automatic HTTPS in standard mode.

## Requirements

- MiniMax Code or another agent runtime that can load an Agent Skill.
- A ClarFlow Cloud host plan. Minimal mode needs no account: the agent requests a one-time identity code (`cf_id_...`). Standard mode needs a ClarFlow Cloud account and a device code (`cf_dev_...`) created in the console.
- **Paid service**: ClarFlow Cloud is a paid hosting platform. Entry plans start at ¥1.99 per month; current plans, quotas, and payment methods are shown on <https://clarflow.cn>. Minimal mode is signup-free, not free.
- **Excluded use**: no SSH, background processes, Docker, arbitrary runtimes, full database servers, mining, stress testing, video transcoding, VPN/proxy/port scanning, or credential-collecting pages.
- Supported platforms: any environment where the agent can make HTTPS requests; the Skill uses ClarFlow Cloud's remote MCP endpoint (Streamable HTTP) or its REST API.

## Accounts, network, and data

- Network destinations: the agent sends requests only to `https://clarflow.cn` (REST API, remote MCP endpoint, payment result and QR image URLs). No other host is contacted by the Skill itself.
- Data handled: prompts you give the agent, the site files or template details you ask to deploy, and the identity code or device code used for authorization. Site content is stored on ClarFlow Cloud.
- Credentials: the plugin contains no credentials. Never give the agent your ClarFlow Cloud account password, email verification code, or payment password; use an identity code or a revocable device code instead. Device codes are shown once and can be revoked in the console.
- Payment: in minimal mode the Skill must show the risk notice and get your explicit consent before creating an order. Orders are valid for 20 minutes.

## Compatibility

The root `plugin.json` provides the portable Skill for direct installs from this repository. The companion `.minimax-plugin/plugin.json`, `icon.png`, `displayName`, `category`, and example queries are MiniMax Desktop declarations used by the community Marketplace sync. The plugin exposes one Skill and no MCP server of its own.

## License

MIT. See [LICENSE](LICENSE).
