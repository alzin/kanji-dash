# Local test environment

Created September 10, 2026. Credentials are stored only in the ignored `backend/.env` file.

- Neon: branch [`test`](https://console.neon.tech/app/projects/gentle-violet-12126837/branches/br-dawn-meadow-b3ty1e0v) (`br-dawn-meadow-b3ty1e0v`) of the **Kanji Quest Production** project, PostgreSQL 18 in AWS Singapore; database `neondb`, compute `ep-rapid-flower-b3nu1bau`, limited to 0.25–0.5 CU with suspension after five idle minutes. It was created schema-only on December 7, 2026, so it holds no production rows, and it has its own `neondb_owner` and `kq_cloud_run` passwords. It replaced the standalone *Kanji Quest Test* Neon project, whose data was copied into it and which was then deleted. Run migrations here before production with this branch's direct owner URL.
- Google Cloud: [Kanji Quest Test](https://console.cloud.google.com/auth/overview?project=kanji-quest-test), project ID `kanji-quest-test`, number `950662221239`.
- Google OAuth: external audience in Testing mode, web client `Kanji Quest Local Test`. The console owner's Gmail account is registered as a test user. Add further testers through Google Auth Platform → Audience.
- JavaScript origin: `http://localhost:5173`.
- Redirect URI: `http://localhost:5173/api/auth/google/callback`.
- API: `http://127.0.0.1:3001`; Vite and Nitro development proxies forward `/api` to it.

The environment contains pooled and direct database URLs, Google client credentials, and a generated cookie encryption secret. Do not copy these values into frontend variables or commit them.

Migration `001_initial.sql` was applied successfully. The live Neon driver integration tests passed in an isolated temporary schema, and `/api/ready` returned `ready`. A real Google sign-in completed through the localhost callback and the app confirmed that progress was saved to the account.

Start the local API with `npm run backend:start` (after building) and the frontend with `npm run dev -- --port 5173 --strictPort`. A separate deployed API now runs in the `nipporia-lp-493210` project; see [Cloud Run configuration](./CLOUD_RUN.md).
