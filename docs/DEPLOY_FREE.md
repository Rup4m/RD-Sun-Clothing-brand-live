# Deploy RD-Sun for free (practice setup)

Three free services, each doing one job:

| Part | Service | Address you'll get |
|---|---|---|
| Database (PostgreSQL 17) | **Neon** — neon.tech | `postgresql://…neon.tech/rdsundb?sslmode=require` |
| API (NestJS) | **Render** — render.com | `https://rd-sun-api.onrender.com` |
| Website (Next.js) | **Netlify** — netlify.com | `https://rd-sun.netlify.app` |

How they connect: the browser only talks to **Netlify**. Netlify forwards every `/api/…` and `/uploads/…` request to **Render**, and Render reads/writes **Neon**. Because the browser sees one address, login cookies just work.

The project already contains the config these services read: `render.yaml`, `netlify.toml`, `.node-version` (Node 22).

> Keep a Notepad file open and paste each address/value into it as you go. You'll need them later.

---

## PART 1 — Code on GitHub

1. Go to **https://github.com/new**.
2. Repository name `rd-sun`, choose **Private**, leave README / .gitignore / license **unticked** → **Create repository**.
3. Copy the repo URL (e.g. `https://github.com/yourname/rd-sun.git`).
4. In PowerShell:
   ```powershell
   cd E:\Projects\RD-Sun
   git add -A
   git commit -m "RD-Sun fashion ERP"
   git branch -M main
   git remote add origin https://github.com/yourname/rd-sun.git
   git push -u origin main
   ```
5. Approve the GitHub sign-in window if it appears. Refresh GitHub — you should see `apps`, `docs`, `infra`, `render.yaml`, `netlify.toml`.

Later changes: `git add -A` → `git commit -m "what changed"` → `git push` (Render and Netlify redeploy automatically).

---

## PART 2 — Database on Neon

1. **https://neon.tech** → Sign up with GitHub.
2. Create project: Postgres **17**, region **AWS Asia Pacific (Singapore)**.
3. Click the green **Connect** button (top-left).
4. In the window: Database `rdsundb`, Role `rdsundb_owner`, and switch **Connection pooling OFF**.
   The address must **not** contain `-pooler`.
5. Click **Show password** → **Copy snippet** → paste into Notepad as **DATABASE_URL**.
   It looks like:
   `postgresql://rdsundb_owner:PASSWORD@ep-xxxx.c-5.ap-southeast-1.aws.neon.tech/rdsundb?sslmode=require&channel_binding=require`

Never post this string publicly — it contains the password. (If it leaks: Neon → Connect → **Reset password**, then update it on Render.)

---

## PART 3 — Copy your local data into Neon

This copies all products, photos' records, orders, customers and staff accounts.

1. **PowerShell window 1** — start the local database and leave it running:
   ```powershell
   cd E:\Projects\RD-Sun\.devdb
   node start.mjs
   ```
2. **PowerShell window 2** — make a backup file:
   ```powershell
   cd E:\Projects\RD-Sun
   & "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" "postgresql://rdsun:rdsun@localhost:54329/rdsun" --no-owner --no-acl -Fc -f rdsun.dump
   ```
3. Load it into Neon (paste your DATABASE_URL inside the quotes):
   ```powershell
   & "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" --no-owner --no-acl -d "PASTE_DATABASE_URL_HERE" rdsun.dump
   ```
   A few warnings are normal. Many red `error:` lines are not — see Troubleshooting.
4. Check: Neon → **Tables** → you should see `products`, `orders`, `customers` with rows.
5. Delete the backup: `del rdsun.dump` (it's git-ignored, but don't keep it around).
6. You can stop window 1 now (Ctrl+C).

---

## PART 4 — API on Render

1. **https://render.com** → Sign up with GitHub.
2. **New +** → **Blueprint** → connect GitHub → select the `rd-sun` repo.
3. Render reads `render.yaml` and shows service **rd-sun-api**. It asks for three values:

   | Key | Value |
   |---|---|
   | `DATABASE_URL` | your Neon string (non-pooler) |
   | `APP_URL` | `https://example.com` (temporary — fixed in Part 6) |
   | `CORS_ORIGINS` | `https://example.com` (temporary) |

   Everything else (Node 22, build/start commands, a random `JWT_ACCESS_SECRET`, free plan, Singapore) is filled in by `render.yaml`.
4. Click **Apply**. Open **rd-sun-api → Logs** and wait 5–10 min for **"Your service is live"**.
5. Copy the address at the top (e.g. `https://rd-sun-api.onrender.com`) into Notepad as **API_URL**.
6. Test: open `API_URL/health` in the browser → you should see an OK response.

If you'd rather not use Blueprint: **New + → Web Service**, pick the repo, then set
Build `pnpm install --frozen-lockfile && pnpm --filter api build && pnpm --filter api prisma:deploy`,
Start `pnpm --filter api start`, Instance **Free**, and add the variables from `render.yaml` by hand
(`NODE_ENV=production`, `NODE_VERSION=22`, `COOKIE_SECURE=true`, `JOBS_ENABLED=true`, `STORAGE_DRIVER=local`, `UPLOAD_DIR=uploads`, `JWT_ACCESS_SECRET`=any random 40+ characters, plus the three above).

---

## PART 5 — Website on Netlify

1. **https://netlify.com** → Sign up with GitHub.
2. **Add new site** → **Import an existing project** → **GitHub** → select `rd-sun`.
3. Settings are pre-filled from `netlify.toml`; confirm:
   Base directory `apps/web` · Build command `pnpm build` · Publish directory `apps/web/.next`.
4. **Add environment variables** before deploying:

   | Key | Value |
   |---|---|
   | `API_INTERNAL_URL` | your API_URL, e.g. `https://rd-sun-api.onrender.com` — **no trailing `/`** |
   | `NEXT_PUBLIC_APP_URL` | `https://example.com` (temporary) |

5. **Deploy**. Takes 3–5 min.
6. Optional nicer name: **Site configuration → Change site name** → `rd-sun` → `https://rd-sun.netlify.app`.
7. Copy the final address into Notepad as **SITE_URL**.

---

## PART 6 — Connect them

1. **Render** → rd-sun-api → **Environment**: set `APP_URL` and `CORS_ORIGINS` to SITE_URL → **Save** (it redeploys).
2. **Netlify** → Site configuration → **Environment variables**: set `NEXT_PUBLIC_APP_URL` to SITE_URL → **Deploys → Trigger deploy → Deploy site**.
3. Open SITE_URL. Log in with the same admin email and password you use locally (the data was copied in Part 3). Staff accounts use `RdSun!Staff2026`, customer accounts `Customer!2026`.

Done.

---

## Good to know

- **Slow first load:** Render's free API sleeps after 15 min idle; the first request then takes ~50 s. Normal on the free plan.
- **Photos:** the seeded photos are in the repo (`apps/api/uploads`), so they survive restarts. Photos you upload through Admin are **lost** whenever Render restarts or redeploys (free disk isn't permanent). For permanent uploads set `STORAGE_DRIVER=s3` with a bucket (Cloudflare R2, Supabase Storage) — see `.env.example`.
- **Payments / couriers / SMS / email** stay off until you add their keys — expected for practice.
- **Neon free:** 0.5 GB storage, plenty for this project.

## Troubleshooting

| Problem | Fix |
|---|---|
| `pg_restore` errors like `relation already exists` | Neon wasn't empty. Neon → **Branches** → reset/create a fresh branch (or new project) and run step 3 again. |
| `pg_restore`: `server version mismatch` / `unsupported version` | Use the PostgreSQL 18 tools path shown above (newer tools work with older/newer-by-one servers). |
| Render build fails at `prisma migrate deploy` with a pooler / prepared-statement error | `DATABASE_URL` contains `-pooler`. Use the non-pooled string. |
| Render build: `pnpm: command not found` or wrong pnpm version | Change Build Command to start with `corepack enable && ` and redeploy. |
| Render log: `JWT_ACCESS_SECRET must be at least 32 chars` | Set it to any random 40+ character text. |
| Website loads but products/login fail (500 / network error) | Check `API_INTERNAL_URL` on Netlify (exact Render address, no trailing `/`), then redeploy. Wait 60 s in case the API was asleep. |
| Login seems to work then logs you out | `APP_URL`/`CORS_ORIGINS` on Render and `NEXT_PUBLIC_APP_URL` on Netlify must equal SITE_URL exactly (`https://…`, no trailing `/`). |
| Netlify build fails | Copy the red lines from **Deploys → (failed deploy) → Deploy log** and fix/ask. |
