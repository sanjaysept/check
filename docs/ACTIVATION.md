# Activating RELAY from an iPad

Every step works in Safari on an iPad. No terminal or PC is needed. Nothing here costs
money:
- a free Cloudflare account (Workers free plan + D1 free tier);
- Claude Code cloud tasks on your existing Claude plan.

Nothing is deployed until you do it yourself in step 2. You decide when, from which
branch, and whether at all.

Time: about 30–40 minutes.

## 0. Before you start

- Repository: `sanjaysept/check`, branch `claude/relay-phase-2`.
- **The repository is public.** The owner profile in
  `worker/migrations/0002_defaults.sql`, the seed edition and
  `public/data/preview.json` describe your role, tools and GPU. Make the repository
  private on GitHub (Settings → General → Danger zone → Change visibility) if you do
  not want that public. No secrets are in the repository.
- Keep a password manager open: you will create a passphrase and several tokens.

## 1. Create the database

1. Open dash.cloudflare.com → **Storage & databases → D1 → Create database**.
2. Name it `relay` and choose a location near you.
3. Copy the **Database ID**.
4. On github.com, open `wrangler.jsonc` on the `claude/relay-phase-2` branch → pencil
   (Edit). Replace:
   - `REPLACE_WITH_YOUR_D1_DATABASE_ID` with the ID.
   - `relay.REPLACE_WITH_YOUR_SUBDOMAIN.workers.dev` with your workers.dev host.
     It is shown under **Workers & Pages → your subdomain**. The Worker will be
     `relay.<subdomain>.workers.dev`.
   - Optionally `VAPID_SUBJECT` with a `mailto:` address you control. It is sent only
     to push services.

   Commit to the same branch.

## 2. Deploy the Worker (your decision)

1. **Workers & Pages → Create → Import a repository** → pick `sanjaysept/check`.
2. Set the build up:
   - Project name: `relay` (must match `name` in `wrangler.jsonc`)
   - Production branch: `claude/relay-phase-2`, or `main` once you merge it
   - Build command: `npm ci && npm run build`
   - Deploy command: `npx wrangler d1 migrations apply relay --remote && npx wrangler deploy`
3. Save and deploy.
   - If the build log says the migration step is not authorised, open
     **D1 → relay → Console**. Paste and run the contents of
     `worker/migrations/0001_init.sql`, then `0002_defaults.sql`. Change the deploy
     command to `npx wrangler deploy` and retry.
4. Open `https://relay.<subdomain>.workers.dev`. You should see "Not configured yet".

Each later push to the production branch redeploys. To stop that, change the
production branch or pause builds in the Worker's settings.

## 3. Generate and store secrets

1. Open `https://relay.<subdomain>.workers.dev/setup.html`. Everything is generated on
   the iPad; nothing is sent anywhere.
2. Choose a passphrase (12+ characters). Store it in your password manager.
3. Tap **Generate secrets**. For each value, open **Worker → Settings → Variables and
   Secrets → Add**, type **Secret**, and paste it:
   - `OWNER_PASSPHRASE_HASH`
   - `INGEST_TOKEN`: also save it in your password manager for step 5
   - `ANSWER_TOKEN`: also save it for step 6
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`
4. Leave `ANTHROPIC_API_ENABLED` as `false`. The streaming API path stays off until
   you decide to pay for API use.

## 4. Install on iPad and iPhone

1. Open the Worker URL in Safari and sign in with the passphrase.
2. **Share → Add to Home Screen**. Open RELAY from the Home Screen icon. Web Push
   needs the installed app on iPadOS/iOS 16.4 or later.
3. **Settings → Notifications → Turn on daily notification**, allow notifications, then tap **Send a test**. If you denied permission, re-enable it in iOS Settings → Notifications →
   RELAY.
4. Repeat on the iPhone. Each device subscribes separately.

Until the research task runs, the RSS collector fills volumes from the source registry
every 10 minutes. Those items are labelled as feed items and never overwrite research.

## 5. Daily research task (Workflow A)

On claude.ai/code:

1. **Environment.** Open the environment menu → **Add environment**, named
   `RELAY research`.
   - Network: **Limited**. Allowed domains:
     - your Worker host, `relay.<subdomain>.workers.dev`
     - these source hosts: `80.lv arxiv.org bfl.ai blog.adobe.com blog.cloudflare.com
       blog.comfy.org code.blender.org deepmind.google dev.epicgames.com github.com
       godotengine.org higgsfield.ai huggingface.co klingai.com news.ycombinator.com
       openai.com platform.claude.com rive.app rss.arxiv.org runwayml.com
       simonwillison.net tympanus.net unity.com webkit.org www.adobe.com
       www.anthropic.com www.blackmagicdesign.com www.blender.org www.descript.com
       www.reddit.com www.sidefx.com www.unrealengine.com www.youtube.com x.ai x.com`

     Leave package managers on. If the first runs report many blocked hosts, adding
     hosts or choosing Full network is your call.
   - **Network secret:** host `relay.<subdomain>.workers.dev`, value: your
     `INGEST_TOKEN`, sent as `Authorization: Bearer`.
   - No environment variables are needed.
2. **Scheduled task.** **New scheduled task**:
   - Instructions: the text between the lines in `research/ROUTINE_DAILY.md`, with
     `RELAY_HOST` replaced by your Worker host.
   - Schedule: daily, 08:00 Asia/Kolkata (cron `30 2 * * *` if it asks for UTC).
   - Model: **Sonnet 5.5**. **If Sonnet 5.5 is not in the list, stop here.** Do not
     pick another model; RELAY flags any edition produced by a different model in the
     inbox.
   - Environment: `RELAY research`. Connectors: remove all. Repository: none, or this
     repository for the validator. The instructions forbid commits.
3. Tap **Run now** once. Within about 20–40 minutes RELAY's cover should show the new
   issue, and **Settings → Research schedule** the run.

## 6. Question task (Workflow B)

1. **Environment** `RELAY questions`:
   - Limited network with the same allowed domains.
   - Network secret: same host, value: your `ANSWER_TOKEN`.
2. **New task** with **no schedule**:
   - Instructions: the text between the lines in `research/ROUTINE_QUESTION.md`, with
     `RELAY_HOST` replaced.
   - Model Sonnet 5.5, environment `RELAY questions`, connectors removed, no
     repository.
3. Under **Triggers → API**, create a token. Copy the fire URL
   (`https://api.anthropic.com/v1/claude_code/routines/trig_…/fire`) and the token.
   The token is shown once.
4. Add two Worker **Secrets**: `ROUTINE_FIRE_URL` (the URL) and `ROUTINE_FIRE_TOKEN`
   (the token). The token lives only on the Worker; it never reaches the browser.
5. In RELAY, tap the orange symbol and ask a question. The panel shows
   queued → researching → answered (or failed / timed out after 30 minutes).
   **View task** opens the Claude session.

Limits:
- RELAY allows 2 questions in progress at once.
- Identical questions within 10 minutes reuse the same job.
- The trigger accepts at most 30 fires per hour per task.

Until step 6 is done, the assistant offers **Copy question with sources** and **Open
Claude** instead.

## 7. Check

- RELAY **Settings → AI connection** shows the daily research token as configured and
  questions as connected.
- **Failed sources** lists unreachable feeds.
- The **Inbox** shows edition, watchlist, answer and model-mismatch notices.

## Turning things off

- Pause either Claude task in claude.ai/code.
- Remove `ROUTINE_FIRE_TOKEN` to disconnect questions.
- Rotate `INGEST_TOKEN` / `ANSWER_TOKEN` by generating new ones on `/setup.html` and
  updating both the Worker secret and the environment's network secret.
- Delete the Worker and D1 database to remove everything.
