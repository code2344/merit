# Merit

Merit is a pnpm workspace. The frontend lives in `apps/web`; the Express API lives in `apps/api` and serves `/api/v1`.

```sh
pnpm install
pnpm dev
```

Run `pnpm api:dev` in another terminal for the API. Copy `apps/api/.env.example` to `apps/api/.env` and set the database and R2 values. For local development, use a TCP `DATABASE_URL` pointing to a development database.

The web app runs at `http://localhost:5173` and proxies `/api/v1` to the local API on port 3001. Sign in with an account created through the administrator flow. A setup or reset token can be opened at `/reset-password?token=<token>`. The frontend keeps the bearer session in browser session storage, so closing the tab or browser ends the local session.

The existing database is described in `database/schema.sql`. Apply `database/migrations/001_api_support.sql` manually after reviewing it. The migration adds the missing criterion creation timestamp, persistent login attempt counters, audit events, and a unique result supersession constraint. The API does not run migrations itself.

Apply `database/migrations/002_rubrics_and_grading.sql` manually after the first migration. It adds reusable course criteria, independently graded rubrics, configurable rating scales, rubric descriptors, named result categories, saved rubric template versions, and a revision guard. Existing criteria remain ungrouped and existing results retain the `Overall` category. The API does not apply this migration automatically.

For historical records, create a class for each course and academic year, then add its assessments manually. Set a grading scale in Settings and choose it as the class default. In an assessment, add one rubric for each independently graded section, link repeated rows to the same course criterion, and enter each result category separately. Save a rubric as a template to reuse its rows and descriptors, or save a new version after changing it. Letter grades and rubric ratings are analysed as categories; numerical averages only use assessment-level marks with a recorded maximum. An importer and TASC award calculations are outside this release.

```sh
pnpm api:db:test
pnpm --filter @merit/api admin:bootstrap admin@example.com admin 'Administrator'
pnpm --filter @merit/api uploads:cleanup
pnpm api:build
pnpm api:test
pnpm build
```

Bootstrap works only while the users table is empty. It prints a one-time setup token for `/api/v1/auth/reset-password`; save it securely and set a password within 24 hours. The cleanup command deletes abandoned pending or failed uploads older than one hour. Schedule it outside Vercel or run it manually.

For database integration tests, run `pnpm --filter @merit/api test:integration:local` to start a disposable embedded PostgreSQL instance, apply the schema and migration, run Vitest, and stop it. You can instead create a separate disposable PostgreSQL database whose name ends in `_test`, apply `database/schema.sql` and the migration to it, then set `TEST_DATABASE_URL` before `pnpm api:test`. The test suite truncates that database. Never point it at the live Merit database.

## Docker deployment

GitHub Actions builds the API and frontend images and publishes them to GitHub Container Registry. The Compose stack pulls those images, serves the frontend with Caddy, and joins the API to an existing PostgreSQL Docker network. It does not create another database. Find the network used by the PostgreSQL container with `docker inspect atlas-postgres --format '{{json .NetworkSettings.Networks}}'` and use its network name in the root `.env` file.

```sh
cp compose.env.example .env
cp apps/api/.env.example apps/api/.env
```

Set `MERIT_DOMAIN` and `POSTGRES_NETWORK` in `.env`. The web container joins the existing `proxy` network, where Traefik routes the Merit hostname to it; it does not bind host ports. In `apps/api/.env`, set `DATABASE_URL` to the database service's Docker network address, such as `postgresql://merit_app:<password>@postgres:5432/merit`, set `WEB_ORIGINS=https://<your-domain>`, and fill in the R2 variables. The API uses direct TCP access inside Docker; it does not need the WebSocket proxy. Keep both `.env` files out of Git.

After reviewing `database/migrations/002_rubrics_and_grading.sql`, apply it with a PostgreSQL administrator account if the first migration is already installed. For the existing `atlas-postgres` container, one option is:

```sh
docker exec -i atlas-postgres psql -U <admin-role> -d merit -v ON_ERROR_STOP=1 < database/migrations/002_rubrics_and_grading.sql
docker compose config -q
docker compose pull
docker compose up -d
docker compose exec api node dist-cli/scripts/test-db.js
docker compose logs --tail=50 api web
```

The two images are initially private unless their GitHub package visibility is changed to public. Make `merit-api` and `merit-web` public in GitHub Packages for anonymous pulls, or authenticate Docker to `ghcr.io` with a token that has `read:packages`. Traefik serves the public hostname and passes HTTP to Caddy over the `proxy` network. If the users table is empty, create the first account with `docker compose exec api node dist-cli/scripts/bootstrap-admin.js <email> <username> '<display name>'`, then open `/reset-password?token=<printed-token>` on your Merit domain. Run `docker compose exec api node dist-cli/scripts/cleanup-uploads.js` periodically to remove abandoned uploads. For updates, pull the repository, then run `docker compose pull` and `docker compose up -d` again. The Compose services have CPU and memory limits so Merit cannot take all of a shared server's resources.

For WebSocket database access, run the [Neon wsproxy](https://github.com/neondatabase/wsproxy) on the services VM with its target restricted to the internal PostgreSQL address, such as `postgres:5432`. Expose only the proxy through Cloudflare Tunnel. Protect its hostname with a Cloudflare Access service-token policy. Set `DATABASE_TRANSPORT=websocket`, `DATABASE_WS_PROXY=wss://<protected-host>/v1`, `CF_ACCESS_CLIENT_ID`, and `CF_ACCESS_CLIENT_SECRET` on Vercel. Keep `DATABASE_URL` pointed at the internal PostgreSQL host; the driver sends that target to the restricted proxy. Test the transport with `pnpm api:db:test` using the WebSocket environment before deployment. This setup has not been tested against the live proxy.

Create a private Cloudflare R2 bucket and an S3 API token scoped to that bucket. Set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_BUCKET`. Configure bucket CORS to allow the web origin to send `PUT` with `Content-Type`, `x-amz-checksum-sha256`, and `If-None-Match`. The API uses presigned direct uploads; clients must calculate a SHA-256 digest before requesting an upload. This is the one intentional OpenAPI contract change: `AttachmentCreate.sha256` is now required. R2 verifies that digest on upload, and completion checks the stored object size and checksum. Keep the bucket private.

Deploy the repository root as the Vercel project. `vercel.json` builds the frontend and API and routes `/api/v1` to the Express function. Set the environment variables in Vercel; do not put credentials in the repository. Use a dedicated PostgreSQL role with access only to the Merit schema objects the API needs. The API does not require cloudflared in Vercel and PostgreSQL should remain private.
