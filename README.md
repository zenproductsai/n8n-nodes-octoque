# n8n-nodes-octoque

Octoque for [n8n](https://n8n.io): schedule videos and posts to Instagram, TikTok, YouTube, LinkedIn, X, Facebook, Threads, Pinterest, Bluesky, Reddit and Google Business Profile, each at its own golden hour, and start workflows when a post goes live or doesn't.

Guide and ready-made workflows: https://octoque.com/developers/n8n

## Install

**Self-hosted n8n:** as the owner or an admin, Settings, Community nodes, Install, then enter `n8n-nodes-octoque`.

**n8n Cloud** (once n8n has verified the node): search for Octoque in the nodes panel, under *More from the community*, then Install.

**Self-hosted from the command line:**

```sh
cd ~/.n8n/nodes && npm install n8n-nodes-octoque
# then restart n8n
```

## Credential

1. In Octoque, open **You, then Developers & AI**, and make an API key. Give it `post.read`, `post.write` and `post.publish`. Add `webhook.manage` if you use the Octoque Trigger.
2. In n8n, add an **Octoque API** credential and paste the key (`oq_live_...`). Leave the base URL as `https://api.octoque.com`.

n8n checks the key with `GET /v1/accounts` when you save it.

## Octoque node

| Resource | Operations |
| --- | --- |
| Account | Get Many: the connected accounts you can post to |
| Post | Create (at golden hour, at a time, next queue time, now, or as a draft) · Send a draft · Get · Get Many (filters: status, words, dates) · Retry the platforms that didn't post · Cancel (back to draft) · Delete |
| Media | Upload a video or photo from a binary field or a link |
| Best Time | Get the next golden hour per platform, in your audience's time zone |
| Analytic | Get Summary (7 to 90 days) · Get Post Results (views, likes, comments, shares per platform) |

**Create** does it all in one step: it uploads the files (from binary fields or links), makes the post with one target per account, gives each platform its own caption if you set one, adds platform options (a Pinterest board, a TikTok privacy level) per account, then sends it. Set an **idempotency key** (such as the RSS item's link) and a repeat run returns the first post instead of making a second one. If sending fails after the draft is made, the error says the draft's ID, so nothing is lost.

## Octoque Trigger

Starts the workflow on `post.scheduled`, `post.published`, `post.failed` or `post.needs_approval`.

- **Activate** the workflow and the node adds a webhook endpoint in Octoque for this workflow's address. **Deactivate** and it deletes it.
- Every request is checked against the `Octoque-Signature` header (HMAC-SHA256 of `<timestamp>.<raw body>` with the endpoint's secret, 5 minute tolerance). A request that fails gets a 401 and never runs the workflow.
- Octoque only sends to public `https` addresses. Self-hosted n8n needs `WEBHOOK_URL` set to its public address.
- Webhooks are on every paid Octoque plan, and the account's email must be confirmed.

## Templates

`templates/` has three workflows to import (n8n: Workflows, Import from File):

- `rss-to-golden-hour.json`: a new blog or RSS post is scheduled at golden hour.
- `youtube-teaser.json`: a new YouTube video posts a teaser to Instagram, TikTok and X.
- `post-failed-alert.json`: a post that didn't go out sends the reason to Slack and email.

## Develop

```sh
npm install
npm run dev     # n8n with this node loaded, at http://localhost:5678
npm run lint    # n8n's community node rules (strict)
npm test        # build, then unit tests (signature, request building, both nodes on a fake n8n context)
```

The package has no runtime dependencies (a rule for verified community nodes): uploads are built as multipart by hand and signatures use Node's `crypto`.

## Licence

MIT
