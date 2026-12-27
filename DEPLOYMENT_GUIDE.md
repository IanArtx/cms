# Deploying the Company Management System — Step by Step

This guide walks you through putting the CMS live on the internet, from
"nothing is online yet" to "I can log in from my phone." It assumes no
prior deployment experience — every step says exactly what to click.

**What we're using:** [Render](https://render.com) to host both the
backend (the Node.js server) and the frontend (the React website), plus
a managed PostgreSQL database. Render was chosen because it runs a
long-lived server process (this app has a real Express server plus
scheduled nightly jobs — things like Vercel aren't built for that), and
its free/low tiers are enough to get started without deep DevOps
knowledge.

**What it costs:** the backend runs on Render's Starter web service plan
(~$7/month) and the database runs on the Basic-256mb plan (~$6/month for
the instance). Render's Blueprint deploy screen also attaches a 15 GB
disk to the database by default, billed separately at $0.30/GB/month
(~$4.50/month) — so the database line item is actually ~$10.50/month
total, not just the $6/month instance price. Add it up and one company's
full stack (backend + database + disk) runs about **$17.50/month**; the
frontend (a static website) is free. Check
[render.com/pricing](https://render.com/pricing) for the current rate,
since Render occasionally renames/retires tiers or changes disk pricing
(the database plan used to be called "Starter" too, but Render retired
that name for new databases in mid-2026 in favor of Basic/Pro/Accelerated
tiers — this project's `render.yaml` files already use the current
name). Free-tier alternatives exist but they spin your server down
after 15 minutes of inactivity, which would silently break the nightly
scheduled jobs (interest accrual, overdue checks, monthly reports) —
not worth the savings for a system tracking real money.

---

## Before you start — a checklist

- A GitHub account (free) — [github.com](https://github.com)
- A Render account (free to create) — [render.com](https://render.com)
- [Git](https://git-scm.com/downloads) installed on your computer
- A card on file for Render's paid plans (Starter tier, not free)

---

## Step 1 — Put the code on GitHub

Render deploys from a Git repository, not from files on your computer
directly. Right now the project only exists on your machine, so we
need to put it on GitHub first.

1. Go to [github.com/new](https://github.com/new) and create a new
   **private** repository (call it something like `cms`). Don't add a
   README, .gitignore, or license — leave it empty.
2. Open a terminal (Command Prompt or PowerShell) in your project
   folder — the one containing the `cms` and `cms-frontend` folders
   and this guide.
3. Run these commands one at a time:

   ```
   git init
   git add .
   git commit -m "Initial commit"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/cms.git
   git push -u origin main
   ```

   Replace `YOUR_USERNAME` with your actual GitHub username. GitHub
   will prompt you to sign in the first time.

4. A `.gitignore` is already in place at the project root and inside
   `cms/` and `cms-frontend/`, so `node_modules/` and your real
   `.env` file (with live database/JWT secrets) are automatically
   excluded from the push — you don't need to do anything extra here,
   just don't remove those files.

---

## Step 2 — Connect Render to your GitHub repo

1. Log into [dashboard.render.com](https://dashboard.render.com).
2. Click **New +** → **Blueprint**.
3. Connect your GitHub account if you haven't already, then select
   the `cms` repository you just pushed.
4. Render will detect the `render.yaml` file at the root of the repo
   (already created for you — it defines the backend, frontend, and
   database all at once) and show you a preview of three resources:
   `cms-backend`, `cms-frontend`, and `cms-db`.
5. Click **Apply**. Render will start creating the database first,
   then building both services. The first build can take 5–10
   minutes (it's installing dependencies from scratch).

---

## Step 3 — Fill in the secrets Render couldn't guess

`render.yaml` auto-generates safe things like JWT signing secrets, but
a few values are company-specific or genuinely secret, and were left
blank on purpose (marked `sync: false` in the file). Set these now:

1. In the Render dashboard, open the **cms-backend** service →
   **Environment** tab.
2. Add values for:
   - `GMAIL_USER` — the Gmail address the system sends emails from
   - `GMAIL_APP_PASSWORD` — a Gmail
     [App Password](https://myaccount.google.com/apppasswords) (not
     your normal Gmail password — Google requires this separate kind
     of password for apps like this one)
   - `COMPANY_EMAIL` — matches what's in your local `.env` file today
   - `COMPANY_ADDRESS` — the company's full registered address, for
     the letterhead on generated documents
3. Open the **cms-frontend** service → **Environment** tab and set:
   - `REACT_APP_COMPANY_ADDRESS` — same address as above
4. Click **Save Changes** on each — this triggers a redeploy
   automatically with the new values baked in.

---

## Step 3b — File storage (Cloudflare R2)

**Why this step exists:** Render's disk is wiped every time the backend
redeploys or restarts. Without this step, every uploaded file — profile
photos, signatures, Documents, Audit report files, expense receipts,
the company logo, stamps — would silently vanish the next time you push
a code change. `storageService.js` (v1.29.1) sends every upload to an
external, persistent bucket instead, so files survive redeploys forever.
This guide uses **Cloudflare R2** because it has a generous free tier
(10 GB storage, no charge for the bandwidth this app uses) and no
surprise egress bill — but the code works identically with AWS S3,
Backblaze B2, or DigitalOcean Spaces if you'd rather use one of those;
only the env var values below would change, not the app.

1. **Create a Cloudflare account** (free) at
   [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up) if
   you don't already have one.
2. In the Cloudflare dashboard, find **R2 Object Storage** in the left
   sidebar (under "Storage" — Cloudflare sometimes calls it just "R2").
   The first time you open it, Cloudflare asks you to "activate" R2 —
   this requires adding a card, but the free tier below normal usage
   costs nothing.
3. Click **Create bucket**. Give it a name like `cms-uploads` (Company
   B, if you're running a second company, should get its own separate
   bucket — e.g. `cms-b-uploads` — so the two companies' files never
   mix). Leave the default region/location setting as-is. Click
   **Create bucket**.
4. Now generate API credentials so the backend can write to that
   bucket:
   - Still inside R2, click **Manage R2 API Tokens** (or **API** in the
     sidebar, depending on Cloudflare's current layout).
   - Click **Create API token**.
   - Give it **Object Read & Write** permission, and scope it to the
     one bucket you just created (not "all buckets") — that way, even
     if this token ever leaked, it couldn't touch anything else in your
     Cloudflare account.
   - Click **Create API Token**. Cloudflare shows you an **Access Key
     ID** and a **Secret Access Key** exactly once — copy both
     somewhere safe immediately (a password manager, not a plain text
     file). If you lose them, you'll just delete the token and make a
     new one; there's no way to view the secret again later.
   - Cloudflare also shows a **jurisdiction-specific endpoint URL** on
     this same screen, something like
     `https://<a long account id>.r2.cloudflarestorage.com`. Copy that
     too — it's the value the app calls `S3_ENDPOINT`.
5. Back in the Render dashboard, open the **cms-backend** service
   (or **cms-b-backend** for Company B) → **Environment** tab, and fill
   in the four blank values `render.yaml` already left waiting for you:
   - `S3_ENDPOINT` — the endpoint URL from step 4
   - `S3_BUCKET` — the bucket name from step 3 (e.g. `cms-uploads`)
   - `S3_ACCESS_KEY_ID` — the Access Key ID from step 4
   - `S3_SECRET_ACCESS_KEY` — the Secret Access Key from step 4
   - (`S3_REGION` is already set to `auto` for you — R2 always uses
     that exact value, so there's nothing to change here.)
6. Click **Save Changes** — Render redeploys the backend automatically
   with the new values. From this point on, every new upload goes to
   R2 instead of the backend's local disk.

**A note on files uploaded before this step:** anything uploaded while
the app was still using local disk only survives until the next
redeploy/restart — this step only makes *future* uploads persistent. If
you already have real photos/signatures/documents in production that
predate setting this up, they may already be gone by the time you read
this (that's the exact problem this step fixes going forward). There is
no automatic migration of old local-disk files into R2, since Render's
disk being wiped on redeploy means those old files are typically already
unrecoverable by the time you're reading this section.

---

## Step 3c — Google Calendar (Meet auto-creation) — optional

**Why this step exists:** on the Events page, marking an event "online"
can automatically create a real Google Meet link for it (`v1.63.0`) —
no manual link needed, and it's kept in sync if the event's date
changes or it gets cancelled. This is entirely optional: skip this step
and online events still work fine, you'll just paste a meeting link in
by hand each time instead. Unlike the file-storage step above, this one
needs two separate things set up before it works: the OAuth app's own
credentials (this step, in Google Cloud Console), and a one-time
"Connect" click inside the app itself (Settings → Integrations) — the
second part needs the first part done first.

1. **Create a Google Cloud project.** Go to
   [console.cloud.google.com](https://console.cloud.google.com) and sign
   in with the Google account you want the company's Meet links created
   under (a shared company account, or whoever's account is acting as
   Secretary/Treasurer day to day — any Meet links created later belong
   to this account's calendar). Click the project dropdown at the top of
   the page → **New Project**. Give it a name like `CMS Meet
   Integration` and click **Create**. Wait a few seconds for Google to
   finish creating it, then make sure it's selected in the project
   dropdown before continuing.
2. **Enable the Google Calendar API.** With your new project selected,
   go to **APIs & Services** → **Library** (left sidebar, or search
   "API Library" in the top search bar). Search for `Google Calendar
   API`, click it, then click **Enable**.
3. **Configure the OAuth consent screen.** Go to **APIs & Services** →
   **OAuth consent screen**. Choose **External** (unless you have a
   Google Workspace organization and want to restrict this to your own
   domain, in which case **Internal** is fine too — either works for
   this app). Fill in the required fields — App name (e.g. your
   company's name), User support email, Developer contact email — and
   click through **Save and Continue** on each remaining screen
   (Scopes, Test users) without needing to add anything extra; you can
   leave scopes blank here since the app requests the specific scope it
   needs at connect time.
   - **If you chose External**: Google will show the app as
     "unverified" to anyone who tries to authorize it, which is fine
     for this use case — only your own company account will ever
     authorize it (add that account under **Test users** on the
     consent screen so it's allowed to proceed past the "unverified
     app" warning without needing Google's full verification review).
   - **Then click Publish app** (page **Audience**), so that the status
     says **In production**. While it says *Testing*, Google ends the
     permission 7 days after each connection, and Meet links and backups
     to Google Drive stop. No verification is needed for your own
     account: at "Google hasn't verified this app" click **Advanced**,
     then **Go to …**.
4. **Create the OAuth Client ID.** Go to **APIs & Services** →
   **Credentials** → **Create Credentials** → **OAuth client ID**.
   - **Application type**: **Web application**.
   - **Name**: anything, e.g. `CMS Backend`.
   - **Authorized redirect URIs**: click **Add URI** and paste in your
     backend's own callback address — it must be *exactly*
     `https://YOUR-BACKEND-ADDRESS/api/settings/google/callback`
     (replace `YOUR-BACKEND-ADDRESS` with the backend service's real
     Render address, e.g. `cms-backend-xxxx.onrender.com` — the exact
     value is also shown, once deployed, on Settings → Integrations in
     the app itself, so you can copy it from there instead of typing it
     by hand).
   - **Backups to Google Drive too (v1.102.0)?** Add a second URI,
     `https://YOUR-BACKEND-ADDRESS/api/backups/connected/google`, and
     enable the **Google Drive API** as in step 2. Click **Create**.
   - Google shows a **Client ID** and **Client Secret** — copy both
     somewhere safe (a password manager, not a plain text file).
5. **Add the credentials to Render.** In the Render dashboard, open the
   **cms-backend** service (or **cms-b-backend** for Company B) →
   **Environment** tab, and fill in the two blank values `render.yaml`
   already left waiting for you:
   - `GOOGLE_CLIENT_ID` — the Client ID from step 4
   - `GOOGLE_CLIENT_SECRET` — the Client Secret from step 4
   - (`BACKEND_URL` can stay blank — Render already provides the
     backend's own address automatically at runtime. Only fill it in if
     this backend is later given its own custom domain.)

   Click **Save Changes** — Render redeploys the backend automatically.
6. **Connect it from inside the app.** Log in to the CMS as an Admin,
   go to **Settings → Integrations**, and click **Connect Google
   Calendar**. You'll be sent to Google's own consent screen — sign in
   with the same account from step 1 if prompted, and click **Allow**.
   You'll land back on Settings → Integrations showing "Connected."
   From this point on, marking any event "online" on the Events page
   auto-creates a real Meet link for it.

**If you ever want to stop this** — click **Disconnect** on Settings →
Integrations. Events that already have a Meet link keep it; new online
events just go back to needing a manual link, same as before this step
was ever done.

---

## Step 4 — Load the database schema (one-time)

The database exists now, but it's empty — no tables yet. This is a
one-time manual step (not something the Blueprint automates, since
`schema.sql` is meant to run exactly once against a brand-new
database).

1. In the Render dashboard, open the **cms-db** database → click
   **Connect** → copy the **External Connection String** (it looks
   like `postgresql://cms:...@....render.com/cms`).
2. On your own computer, open a terminal in your project folder and
   run:

   ```
   psql "PASTE_THE_CONNECTION_STRING_HERE" -f cms/schema.sql
   ```

   (If `psql` isn't installed, install
   [PostgreSQL's command-line tools](https://www.postgresql.org/download/)
   — you only need the client, not a full server.)
3. You should see a long stream of `CREATE TABLE`, `CREATE INDEX`, and
   `INSERT` messages with no errors. That's the whole schema —
   tables, indexes, permissions, seed roles/categories/currencies —
   loaded in one shot.

**If you already had a database running an older version** (v1.1.0
through v1.3.0) instead of setting up fresh, run the matching
`migration_vX.X.0.sql` file(s) from the `cms/` folder in order instead
of `schema.sql` — each one is safe to run even if you're not sure
whether it already ran (they check before making changes).

---

## Step 5 — Verify it's actually live

1. Open the **cms-backend** service page in Render and copy its URL
   (something like `https://cms-backend-xxxx.onrender.com`). Visit
   `https://cms-backend-xxxx.onrender.com/health` in your browser —
   you should see a small JSON response with `"status": "OK"`. If you
   get an error instead, check the **Logs** tab on that service for
   what went wrong (most often: a typo in an environment variable, or
   Step 4 wasn't completed yet).
2. Open the **cms-frontend** service's URL — you should see the login
   page, complete with the company logo.
3. Try logging in. A fresh database has no Admin account yet — there's
   no seeded default login. Register your own account through the app,
   then follow **Step 4 — Bootstrap your first real Admin user** in
   `GOING_LIVE_GUIDE.md` (one SQL command against this same database)
   to promote yourself. Every other user after that gets their role
   assigned normally, through Users → Assign Role.

---

## Running this for a second, separate company

If you need to run this same system for a second, unrelated company with
completely separate books (separate users, accounts, transactions —
nothing shared), don't reuse the steps above against the same services.
Instead:

1. `render.company-b.yaml` (in this same folder) is a ready-to-use second
   Blueprint — same codebase, different service names
   (`cms-b-backend`/`cms-b-frontend`/`cms-b-db`), so it deploys as a
   totally independent set of resources instead of colliding with
   Company A's.
2. Before pushing, open it and replace the two `COMPANY_B_NAME_HERE`
   placeholders (and the `CB` initials placeholder) with the real second
   company's name — everything else can be changed later through
   Settings → Company, same as Company A.
3. In the Render dashboard: **New +** → **Blueprint** → connect this
   same GitHub repo again → in the **Blueprint Path** field, type
   `render.company-b.yaml` instead of leaving it on the default. Render
   creates a brand new, separate `cms-b-backend`/`cms-b-frontend`/
   `cms-b-db`.
4. Repeat Steps 3–5 above exactly, just pointed at these new services
   and this new database — fill in secrets, run `cms/schema.sql`
   against `cms-b-db`, verify `/health`, and bootstrap Company B's own
   first Admin (register + the same one-time SQL promotion from
   `GOING_LIVE_GUIDE.md` Step 4, run against `cms-b-db` this time).

Both companies now run from the exact same code, so a future bug fix or
feature only ever needs to be written once — see the note on schema
changes just below for the one thing that does need doing twice.

---

## Step 6 — Custom domain (optional)

By default your site lives at an address like
`https://cms-b-frontend-xxxx.onrender.com` — that works, but it's not
memorable and doesn't look professional. If you already own a domain
(bought through Squarespace, GoDaddy, Namecheap, etc.), you can point a
part of it at your CMS instead.

**Worked example used below:** Company B (INVESTABO GLOBAL INVESTMENTS
LIMITED) owns `iamininvest.com` through Squarespace, and wants the CMS
reachable at `cms.iamininvest.com` — a *subdomain*, leaving the bare
domain (`iamininvest.com`) and `www.iamininvest.com` free for a future
separate marketing website. The same steps work for Company A
(`render.yaml` / `cms-frontend`) with a different address later — just
swap the domain and service name.

As of v1.32.2, `render.company-b.yaml` already declares
`cms.iamininvest.com` under the `cms-b-frontend` service's `domains:`
list, and the backend's `FRONTEND_URL`/`EXTRA_ORIGINS` are already set up
to trust it (see the comments in that file). That covers the *code* side
— what's left is telling Render's Blueprint to actually apply that
change, and telling Squarespace where to send traffic for that
subdomain. Three steps:

### 6a. Let Render pick up the domain

1. Push this updated `render.company-b.yaml` to GitHub (`git add`,
   `git commit`, `git push`) if you haven't already — Render Blueprints
   only pick up changes from what's actually on GitHub, not from files
   sitting on your computer.
2. In the [Render Dashboard](https://dashboard.render.com), open your
   Blueprint (or the `cms-b-frontend` service directly) and confirm it
   syncs the new `render.company-b.yaml`. If your Blueprint isn't set to
   auto-sync, open it and click **Manual Sync** → **Sync now**.
3. Once synced, open the **cms-b-frontend** service → **Settings** →
   scroll to **Custom Domains**. You should see `cms.iamininvest.com`
   listed with a status saying DNS still needs to be configured — that's
   expected, that's the next step.

### 6b. Point Squarespace's DNS at Render

1. Log into your Squarespace account and open **Domains** →
   `iamininvest.com` → **DNS Settings** (Squarespace sometimes calls this
   "Advanced DNS Settings").
2. Add a new DNS record:
   - **Type:** `CNAME`
   - **Host / Name:** `cms` (just the subdomain part, not the whole
     `cms.iamininvest.com` — Squarespace appends the rest of the domain
     automatically)
   - **Value / Points to:** the exact `onrender.com` address shown for
     `cms-b-frontend` on that same Custom Domains screen in Render (something
     like `cms-b-frontend-xxxx.onrender.com`) — copy it exactly as shown,
     don't type it from memory.
   - **TTL:** leave whatever Squarespace defaults to (usually fine — an
     hour or less).
3. **Remove any `AAAA` record** Squarespace may have set up by default
   for `cms` if one exists — `AAAA` records are for IPv6 addresses, and
   they can conflict with Render's setup. A plain `CNAME` is all this
   needs.
4. Save the DNS changes.

### 6c. Verify in Render and go live

1. Back in the Render dashboard's **Custom Domains** screen (from 6a),
   click **Verify** next to `cms.iamininvest.com`.
2. DNS changes can take anywhere from a few minutes to a few hours to
   spread across the internet ("propagate"). If verification fails the
   first time, wait 15–30 minutes and click **Verify** again — this is
   normal and not a sign anything is wrong.
3. Once verified, Render automatically issues a free SSL certificate for
   `cms.iamininvest.com` — no extra step needed for this. Visiting
   `https://cms.iamininvest.com` should now show your CMS login page. If
   you briefly see a "502 Bad Gateway," wait a few more minutes — Render
   is still updating its routing.
4. The old `cms-b-frontend-xxxx.onrender.com` address keeps working too
   (both as a plain fallback, and because `EXTRA_ORIGINS` in
   `render.company-b.yaml` explicitly keeps the backend trusting it) —
   you don't have to tell anyone the new address until you're ready.

**Repeating this for Company A later:** duplicate steps 6a–6c against
`render.yaml` / `cms-frontend` with whatever address you choose then
(e.g. `app.zwecktukula.com`) — the same `domains:` / `FRONTEND_URL` /
`EXTRA_ORIGINS` pattern shown in `render.company-b.yaml` applies
unchanged, just add the equivalent lines to `render.yaml` and
`cms-backend`'s `startCommand` first.

---

## Ongoing maintenance

- **Every future code change**: push to the `main` branch on GitHub —
  Render redeploys every service watching that branch automatically
  (both companies' backends/frontends, if you've set up a second one).
- **Maintenance mode while you update** (v1.74.0): an Admin turns on
  **Settings › Maintenance** before starting (optionally emailing all
  members) and turns it off afterwards. If the database itself is being
  rebuilt or is down, add `MAINTENANCE_MODE` = `on` to the backend
  service's **Environment** in Render instead — members then see the
  maintenance page even without a database. Delete it when finished.
- **Round 2 asks each reserve; holding status** (v1.97.0): run the updater
  on each database (adds `capital_goal_reserve_requests`, `company_relations`,
  round-2 settings and `reserve_in_pledge`); no new package. Then, on each
  database, run `convert_past_pledges_v1.97.0.js` with `--dry-run` first and
  again without it — it shows the pledges of months before v1.93 as accepted +
  reserve called, and saves only if every check is ✅. Push and let Render
  redeploy.
- **Corrections** (v1.98.0): run the updater on each database (adds
  `capital_goal_changes` and the "not in use" columns of `documents`, and lets
  a cancelled goal be replaced); no new package. Then, on each database, run
  `repair_side_fund_credit_v1.98.0.js` with `--dry-run` first and again
  without it. Make sure at least two people hold the Director role: one
  Director approves goals, never the person who asked.
- **Late fines on capital goals can be switched off** (v1.98.1): run the
  updater on each database (adds `fines_enabled` to
  `capital_call_fine_settings` and `capital_goals`, both on); no new package,
  no script.
- **Documentation of projects, capital goals and investments** (v1.98.2): run
  the updater on each database (adds `lifecycle_reports` and the document type
  `LIFECYCLE_REPORT`); no new package, no script. The first night, or the first
  change to a project, goal or investment, files the final documentation of
  everything that ended before.
- **A Director signs the final documentation** (v1.98.3): no database change,
  no new package, no script. Final ones filed before it are sent to the
  Directors for signature by the next nightly run.
- **The rest of the statistics, legal deadlines and the manual with pictures**
  (v1.100.0): run the updater on each database (adds `legal_deadlines`,
  `usage_*` and `system_*` tables); no new package, no script. The manual is
  the file `cms/assets/manual/visual-manual.pdf` in the backend; only people
  signed in can download it. Render's backups cannot be seen by the system:
  the Admin notes them under Statistics › System health.
- **Backups** (v1.102.0): one new backend package (`npm install` in `cms`; Render
  does it by itself). Run the updater on each database (adds the `backup_*`
  tables and `system_copy`). New settings of the backend, only for the places
  you use: `MICROSOFT_CLIENT_ID` / `_SECRET`, `DROPBOX_CLIENT_ID` / `_SECRET`,
  `PCLOUD_CLIENT_ID` / `_SECRET`; Google Drive uses the values of the calendar.
  Each click, the password and putting one back: `docs/BACKUPS_GUIDE.md`.
- **Figures that agree** (v1.102.1): code only; no database change, no package,
  no script. Afterwards open Statistics › System health › Check again now and
  Savings › Ledger › Every member in each company.
  Never set `PUT_BACK_KEY` on the running system.
- **Meetings, events and documents together** (v1.101.0): run the updater on
  each database (adds `meeting_types`, `meeting_series`, `meeting_decisions`,
  `meeting_actions`, `meeting_document_choices` and a few columns on
  `company_meetings` and `meeting_attendance`); no new package, no script.
  The job of 08:10 (Kampala) makes the next regular meetings, sends the
  invitations that are due and reminds of action points.
- **One look on the computer** (v1.100.1): no database change, no new
  package, no script. The frontend rebuilds.
- **Statistics, the yearly budget and figures to look at** (v1.99.0): run the
  updater on each database (adds `budgets`, `budget_versions`, `budget_lines`
  and the `statistics_*` tables); no new package, no script. The nightly check
  runs at 02:00 (Kampala), the summary for the officers on Mondays at 08:40.
- **The phone-first redesign** (v1.96.0): no database change and no new
  package — push and let Render redeploy (the frontend rebuilds). The home
  page is now the redesigned Home; the former dashboard is at /company.
- **Consent to electronic signatures, renewed** (v1.95.0): run the updater on
  each database (adds `esign_consent_settings`, `esign_consents`, the document
  type `ESIGN_CONSENT` and the Electronic Signatures / Data Protection Acts
  under Laws); no new package. Push and let Render redeploy. Members are asked
  for the consent before their next signature, and once by notification.
- **The URA return balances to the shilling** (v1.94.1): no database change,
  no new package — push and let Render redeploy, then download the filing
  worksheet again.
- **Laws cited in versions, meetings in the calendar, the yearly anniversary**
  (v1.94.0): run the updater on each database (adds `legal_acts`,
  `legal_provisions`, `legal_act_versions`, `legal_version_sections`,
  `tax_rates.provision_key` and `events.source / meeting_id /
  last_occurrence_notified`). No new package, no build change. After it, a
  Director approves the waiting versions under Office › Laws (Companies Act
  Cap. 106 — unless Meetings › Rules already named it —, Income Tax Act
  Cap. 338, Tax Procedures Code Act Cap. 343).
- **Pledges accepted up to the equal share, round 2 from the reserves, "I have
  paid", fines pardoned on their own, earlier money put on pledges** (v1.93.0):
  run the updater on each database (adds `capital_goal_payment_claims`, the
  accepted / reserved columns of `capital_goal_pledges`, and converts the open
  pledges of months still in round 1). No new package, no build change.
- **Codes and QR codes instead of "Generated", documents printable for signing
  by hand** (v1.92.0): no database change. The frontend has one new package,
  `qrcode` — locally run `npm install` in `cms-frontend` once; Render installs
  it when it builds the frontend. The QR codes hold the address the system is
  opened at (`<address>/find/<code>`), so each company's codes open its own
  system.
- **URA return line by line, start-up costs, TIN reminders, profile saved on
  purpose, PDFs online** (v1.91.0): run the updater on each database (adds
  `ura_line_mappings`, `tax_years.startup_cost_spread`, `tin_reminders`).
  **The backend's build command changed** to
  `npm install && npx puppeteer browsers install chrome` — this downloads the
  Chrome that makes PDFs into `cms/.cache/puppeteer` (see `cms/.puppeteerrc.cjs`);
  without it every PDF failed online with "Something went wrong". Render takes it
  from `render.yaml` / `render.company-b.yaml` when the Blueprint syncs; if a
  backend's **Settings › Build Command** still shows `npm install`, change it by
  hand to the line above and deploy. Locally, run
  `npx puppeteer browsers install chrome` once in `cms` after `npm install`.
- **Tax filing worksheet / annual pack connection fix** (v1.90.1): no database
  change and no new package — push the code. Optional: the backend reads
  `DB_CONNECT_TIMEOUT_MS` (how long a request waits for a free database
  connection, default 15000) and `DB_POOL_MAX` (default 20); leave them unset
  unless told otherwise.
- **Months closed and locked, tax filing worksheet and URA confirmation,
  pledge pardons, one goal per contribution** (v1.90.0): run the updater on
  **both** databases before pushing the code (it applies 1.88.0, 1.89.0 and
  1.90.0 together if they are missing). No new package. Nothing is closed by
  the update itself: every month starts OPEN, and the Treasurer closes them
  under **Reports › General Ledger › Months**, oldest first. Past contributions
  are put in their goal automatically (from their pledge payments, otherwise
  the goal covering their date); check **Capital goals › a goal ›
  Contributions** afterwards.
- **Personal access rules; written resolutions collect their signatures**
  (v1.89.0): run the updater on **both** databases (it applies 1.88.0 and
  1.89.0 together if both are missing). No new package. Nothing changes for
  anyone until an Admin adds a rule under Members › Access limits.
- **Meetings corrected after the event, email controls, annual financial
  statements pack, blue signatures, investment documents in groups** (v1.88.0):
  on **both** databases, before pushing the code, run
  `node update_live_database.js --url "…"` then `--apply --confirm=<database name>`.
  No new package (PDF and Excel use puppeteer and exceljs, already installed).
  After the deploy: existing signature images turn blue by themselves about
  15 seconds after the backend starts (once each); an Admin reviews
  **Settings › Email** (every kind starts at *Each time*, as before); the
  Treasurer fills **Reports › General Ledger › Annual Pack & Books › Settings**
  (auditors, bankers, non-current accounts) and the directors approve each
  finished year there.
- **Bank of Uganda's new daily rate card** (v1.87.1): no database change,
  nothing to run — push the code. BoU stopped updating its "OPENING RATES"
  workbook on 22 Oct 2026; the daily check now reads BoU's new "Daily Exchange
  Rate Cards" file (USD, GBP, EUR, KES, TZS, ZAR). Enter 23 Oct 2026 by hand if
  a transaction needs that day's rate.
- **Requisitions in four steps, notice date, proxy forms, role-less accounts**
  (v1.87.0): on **both** databases, before pushing the code, run
  `node update_live_database.js --url "…"` then `--apply --confirm=<database name>`.
  Requisitions are now approved, then released by a different person (the
  payment is posted at release), then acknowledged by the requester (a
  Requisition Form is filed); ones paid before become *Released*. Meeting
  notices take the date actually given and can be corrected; members fill in
  proxy forms in the system (closing 48 hours before). **Accounts that never
  received a role are removed 7 days after registering** (nightly, 03:20
  Kampala) and cannot sign in unless invited — give every real member a role
  before the first night after the update. Nothing to set on Render.
- **Bank of Uganda rate check retries** (v1.86.2): no database change,
  nothing to run — push the code.
- **Register of members and officers** (v1.86.1): no database change. The
  backend gains one package (`exceljs`, for the Excel download): Render
  installs it by itself; on your computer run `npm install` in `cms` once.
  System › Members › Register — always made from the live records.
- **Access control — invitations, declining unknown accounts** (v1.86.0): on
  **both** databases, before pushing the code, run `node update_live_database.js
  --url "…"` then `--apply --confirm=<database name>`. After the code is live,
  **new accounts are by invitation only** (Members › Invitations); change it
  under Members › Access Requests › Access settings (Admin). Then, in each
  company, open Members › Access Requests, tick the accounts nobody recognises
  (*Select the … flagged in red* picks the scanner accounts) and **Decline
  selected** with "Block the email address" and "Remove … if it has no
  activity" ticked. The backend now trusts one proxy hop (Render's) to read
  the visitor's real address; nothing to set (`TRUST_PROXY_HOPS` only if that
  ever needs changing). A nightly job (03:20 Kampala) declines accounts left
  unverified for 3 days or without a role for 30 days — both changeable.
- **Investments page shows what is held now** (v1.85.2): no database change,
  nothing to run — push the code.
- **Signatories in their own positions; settling fines with savings**
  (v1.85.1): no database change. Push the code, then once per database run
  `node update_live_database.js --url "…" --script
  backfill_v1.85.1_receipt_signatories.js --dry-run` and again without
  `--dry-run` — receipts issued before then list everyone involved (only
  the list of signatories is added; figures are not touched).
- **Projects on their own or inside an investment; documents on project and
  investment pages** (v1.85.0): on **both** databases, before pushing the code,
  run `node update_live_database.js --url "…"` then `--apply
  --confirm=<database name>` (safe to run twice; it applies 1.84.0 too if that
  is still missing). Nothing already recorded changes value. Afterwards open
  Reports › Records check — the new Projects section should show no
  differences.
- **Share certificates and meetings on URSB-registered shares; share-register
  correction** (v1.84.0): on **both** databases, before pushing the code, run
  `node update_live_database.js --url "…"` then `--apply --confirm=<database
  name>` (adds the REGISTRATION certificate type and the new columns; safe to
  run twice). Then, only where the 4,000 check showed differences, run
  `node update_live_database.js --url "…" --script
  rebuild_share_register_v1.84.0.js --dry-run`, read the report, and run it
  again without `--dry-run` to save. Push the code. Finally an Admin,
  Secretary or Treasurer opens Share capital › Registered (URSB) and clicks
  **Issue certificates for registered shares** once. The correction
  allotments show as awaiting a return of allotment until it is filed with
  URSB and marked filed — that issues their registration certificates.
- **Charts** (v1.83.1): no database change. Exchange-rate charts (Money ›
  Accounts › Market History and Money › Transfers) are now smooth gradient
  areas without dots; the investment charts (Investments › Portfolio and the
  shareholder dashboard) show the whole portfolio's money invested and
  returns as running totals over time, in UGX, instead of one point per
  investment. Push the code; nothing to run. Two helper scripts came with
  it: `check_fixed_rate_share_impact_v1.83.1.js` (read-only report of what
  the 4,000 rule would change in the share register) and an updated
  `apply_fixed_rates_v1.76.0.js` that may run after the opening share
  conversion as long as no contribution changes value.
- **Bank of Uganda rates every weekday, the transfer rate check, realised
  exchange results** (v1.83.0): run `cms/migration_v1.83.0.sql` on **both**
  databases **before** pushing the code — `node update_live_database.js
  --url "…"` then `--apply --confirm=<database name>`. Safe to run twice. It
  adds the source of every rate (all existing rates become "Entered by
  hand"), the suggestion and run-log tables, three settings, the accounts
  4610 / 5610 (realised exchange gains / losses) and the realised result of
  every transfer since the last month you closed (closed months are not
  touched). Afterwards:
  1. Nothing else is required: the server reads Bank of Uganda's published
     opening rates Monday to Friday at 10:15, 13:15 and 16:15 Kampala time
     and the Treasurer, Assistant Treasurer and Admins get a notice and an
     email when rates are waiting. Approve them under **Money › Accounts ›
     Bank of Uganda daily rates** (or press **Check BoU now** to try at
     once). Nothing enters the books until someone approves; rates you
     type with **Set Rate** are never replaced.
  2. Look at **Compliance › Reports & ledger › Financial Statements ›
     Income Statement**: the "Net foreign exchange" line now shows the
     realised and unrealised parts underneath (the total is unchanged).
  3. Settings › Currencies › **Daily Bank of Uganda rates**: switch the
     check off, or change the 3 % limits, if you wish.
  4. *Optional backup source.* Only if you decide to use AllRatesToday as a
     backup / cross-check: get a key from their site yourself, then put it
     in `cms/.env` as `BOU_RATES_API_KEY=…` on your computer and, on
     Render, add an environment variable `BOU_RATES_API_KEY` to **each**
     backend service (Environment › Add environment variable). Never paste
     the key in a chat or a document. Without it everything works from
     Bank of Uganda alone. (`BOU_RATES_CRON` can change the schedule —
     not normally needed.)
  5. If your computer's or Render's network blocks bou.or.ug, the run log
     on the Accounts page says so; enter the day's rate by hand as before.
- **Document previews on phones** (v1.82.1): no database change. The
  website uses a new library, **pdfjs-dist** (already in
  `cms-frontend/package.json`) — on your own computer run `npm install`
  once in `cms-frontend` before `npm start`; Render installs it by itself.
  (npm may print warnings about an optional part called "canvas" that it
  cannot build — that part is not needed and the warning can be ignored.)
  "Save as PDF" on phones uses the server's Puppeteer (already used for
  certificates): on your own computer, if a PDF fails with "Could not find
  Chrome", run `npx puppeteer browsers install chrome` once in `cms`.
  Afterwards open a few documents on a phone: an uploaded PDF shows page
  by page; a receipt or minutes has "Save as PDF" and (on most phones)
  "Share".
- **Guided tour and the new user manual** (v1.82.0): run
  `cms/migration_v1.82.0.sql` on **both** databases **before** pushing the
  code — `node update_live_database.js --url "…"` then
  `--apply --confirm=<database name>`. It adds one column,
  `users.tours_seen` (which guided tours each person has finished or
  skipped). Safe to run twice. Afterwards:
  1. Everybody — including people who have used the system for a long
     time — sees the guided tour once, the next time they sign in. "Not
     now" or Esc skips it; it is then not offered again by itself (it
     stays available from the profile menu, the (?) button and About).
  2. If the code goes live before the migration has run, nothing breaks:
     the tour simply does not start by itself until the column exists.
  3. Download the manual once from **About › Download manual ›
     Complete manual** and keep it with the company records.
- **Documents by category, drafts, registered shares, app icons** (v1.81.0):
  run `cms/migration_v1.81.0.sql` on **both** databases **before** pushing
  the code — `node update_live_database.js --url "…"` then
  `--apply --confirm=<database name>`. It adds the archive fields on
  documents, the `form_drafts` and `member_registered_shares` tables and
  repairs old "file with URSB" notification links. Safe to run twice.
  The backend now uses the image library **sharp** (already in
  `cms/package.json`; Render installs it automatically with `npm install`;
  on your own computer run `npm install` once in `cms`). Afterwards:
  1. **App icon:** make sure each company has its logo uploaded in
     **Settings › Company** — the browser tab, the phone home-screen icon
     and the "install app" name now come from it. People who already
     added the system to their home screen should remove the shortcut and
     add it again to pick up the new icon.
  2. **Registered shares:** the Secretary (or Treasury) opens **Share
     capital › Registered (URSB)** and enters each member's figure from
     the URSB register / latest annual return, with the date it is as at.
     After that, marking a return of allotment as filed updates it.
  3. Nothing else to set: the Documents page now opens on the category
     tiles, unfinished forms are kept automatically, and every preview
     uses the new viewer.
- **Requisitions, investment costs, meeting documents** (v1.80.0): run
  `cms/migration_v1.80.0.sql` on **both** databases **before** pushing the
  code — `node update_live_database.js --url "…"` then
  `--apply --confirm=<database name>`. It adds the buying / running /
  maintenance purpose on transactions (existing investment funding is set
  to "buying"), ledger accounts 5150 and 5160, the investment, reversal and
  documents fields on requisitions (status REVERSED), the
  `requisition_document_links` table, one signature slot per position
  (and repairs documents already filed where one person held two
  positions), captured-signature columns and the "recorded after the
  meeting" flag. Safe to run twice. Afterwards:
  1. Every director, secretary and member who will confirm attendance or
     sign a written resolution saves their signature once in
     **My Profile › Signature** — without it the system refuses to sign.
  2. The Treasurer opens each investment and classifies the expenses
     listed as **Not classified** (recorded before this update) as
     running, maintenance or buying. Until then they count as part of the
     investment's value, exactly as before.
  3. Expense requisitions now need at least one document before they can
     be approved — tell members to attach the invoice / quotation when
     they request.
- **Company meetings & resolutions** (v1.79.0): run
  `cms/migration_v1.79.0.sql` on **both** databases **before** using the new
  *Meetings & resolutions* page — `node update_live_database.js --url "…"`
  then `--apply --confirm=<database name>`. It adds `governance_settings`,
  `company_meetings`, `meeting_attendance`, `meeting_resolutions`,
  `resolution_signatories`, four address/contact columns on
  `company_settings`, five document types and the MEETING_VIEW /
  MEETING_MANAGE permissions (granted to the usual roles). Nothing existing
  changes and it is safe to run twice. Afterwards an Admin or the Secretary
  fills in **Settings › Governance**: registered office, postal address,
  phone, email, and checks the notice days, quorum and the legal section
  references against the company's Articles and the edition of the Act in use.
- **Capital goals hub + transactions ↔ documents** (v1.78.0): run
  `cms/migration_v1.78.0.sql` on **both** databases — easiest with
  `node update_live_database.js --url "…"` (it lists what is missing) and
  then the same with `--apply --confirm=<database name>` (it prints the
  exact command). It adds `transaction_document_links`,
  `capital_goals.investment_id`, `transfers.capital_goal_id` and
  `investment_funding.capital_goal_id`; nothing existing is changed and it
  is safe to run twice. The new code also works before the migration
  (counts show 0, tying a goal to an investment and connecting documents
  explain that the update is needed), so push first or migrate first —
  either order is safe.
- **Fixed exchange rate before 20 Aug 2025** (v1.76.0): 1 EUR = UGX 4,000
  for every date before 20 August 2025, in both companies. After pushing and
  applying `migration_v1.76.0.sql`, run on each database:
  `node update_live_database.js --url "…" --script apply_fixed_rates_v1.76.0.js --dry-run`,
  read the report, then the same without `--dry-run`. Do this **before** the
  opening share conversion (it refuses afterwards). Then re-run the FX
  revaluation if it reopened any months. Transfers keep their own rate.
  Full walkthrough: `UPDATE_GUIDE_v1.76_fixed_rate.md`.
- **Password and email changes** (v1.75.0): run `cms/migration_v1.75.0.sql`
  on every database. Deploying the code before or after the migration is
  safe — nobody is signed out by the update itself — but changing a
  password from the profile and changing an email address only work once
  the migration has run. The links in these emails use `FRONTEND_URL`
  (already set in `render.yaml` / `render.company-b.yaml`), so they always
  point at the live site.
- **Updating a live system that is several versions behind** (v1.73.0):
  use `cms/update_live_database.js` from your own computer — no psql
  needed. `node update_live_database.js --url "<External Database URL>"`
  shows which migrations a database already has (read-only);
  add `--apply --confirm=<database name>` to run the missing ones in
  order; `--script <backfill file> …` runs a one-time script against
  that same database. The full walkthrough for the v1.59.0 → v1.73.0
  update is in `UPDATE_GUIDE_v1.59_to_v1.73.md`.
- **Every future schema change**: a new `migration_vX.X.0.sql` file
  gets added to `cms/` (matching the pattern already established this
  session) — run it against **every** live database you have (`cms-db`,
  and `cms-b-db` too if a second company is set up), the same way as
  Step 4, once each, after deploying the matching code. The code only
  needs writing once; the migration needs running once per database.
- **Custom domain**: see Step 6 above — as of v1.32.2 this is a
  code-and-DNS setup (`domains:` + `FRONTEND_URL`/`EXTRA_ORIGINS` in the
  relevant `render.company-b.yaml`/`render.yaml`), not something you can
  do purely from the dashboard.
- **Uploaded files**: as of v1.29.1, this is resolved — file uploads
  go to Cloudflare R2 (Step 3b above) instead of the backend's local
  disk, so they survive every future redeploy. If `S3_ENDPOINT` etc.
  are ever left blank, the app quietly falls back to local disk (fine
  for local development, **not** safe for production — go back and
  complete Step 3b).

---

## Deployment flow at a glance

```mermaid
flowchart TD
    A[Step 1: Push code to GitHub] --> B[Step 2: Connect Render Blueprint]
    B --> C[Render builds cms-db, cms-backend, cms-frontend]
    C --> D[Step 3: Enter secrets in Render dashboard]
    D --> D2[Step 3b: Set up Cloudflare R2 for file storage]
    D2 --> E[Step 4: Run schema.sql once against cms-db]
    E --> F[Step 5: Check /health and log in]
    F --> G{Working?}
    G -- Yes --> H[Live. Future pushes to main auto-redeploy]
    G -- No --> I[Check Logs tab on the failing service]
    I --> D
    H --> J[Step 6, optional: point a custom domain via DNS]
```

(This code block renders as a diagram automatically on GitHub. If you
open this file in a plain text editor instead, the steps above in
Step 1 through Step 5 are the same information written out in full.)
