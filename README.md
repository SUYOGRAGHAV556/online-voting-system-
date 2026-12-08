# Campus Ballot — online-voting-system-

A mobile-first student-election app built with Next.js, strict TypeScript, Tailwind CSS, Supabase, Zod, React Hook Form, Framer Motion, Lucide, Vitest, and Playwright.

## What is implemented

- Passwordless email sign-in with Supabase Auth; admin enrollment is limited to a one-use email allowlist.
- Election scheduling, candidate/NOTA management, private image storage, voter registration, approval/rejection, and eligible-roll CSV matching.
- Voter links and published-results links, QR codes, WhatsApp sharing, countdowns, confirmation, and one atomic database vote operation.
- Aggregate-only admin turnout, published public results, tie/winner reporting, PDF download, and anonymous coercion reports.
- RLS on every application table and scoped Storage policies.
- Plus Jakarta Sans is bundled locally, so voter pages do not request fonts from a third-party host.

## Run locally

1. Use Node.js 24 and npm.
2. Copy `.env.example` to `.env.local`; fill in the Supabase project URL, anon key, service-role key, and a random `RATE_LIMIT_SECRET`. The service-role key must remain server-side.
3. In Supabase Auth, enable Email sign-in and add `http://localhost:3000/auth/callback` to the redirect allowlist. Supabase sends a one-time email link; the built-in email service has delivery limits.
4. Apply `supabase/migrations/202612080001_initial_schema.sql` in the Supabase SQL editor or with the Supabase CLI.
5. Add the initial admin email to the allowlist:

   ```sql
   insert into public.admin_allowlist(email) values (lower('admin@college.edu'));
   ```

   The allowlist is intentionally not writable by app clients. Add another row manually to authorize another admin.
6. Add the Vercel/local site URL to Supabase Auth redirect URLs. Create the private `election-assets` bucket through the migration.
7. Run:

   ```sh
   npm install
   npm run dev
   ```

   Open `http://localhost:3000`.

## Checks

```sh
npm run typecheck
npm run lint
npm test
npm run test:e2e
npm run build
```

`npm run test:e2e` launches the local Next.js development server. The database security tests are in `supabase/tests/voting_security.test.sql`; run them against a local Supabase stack with Docker and the Supabase CLI:

```sh
supabase start
supabase db reset
supabase test db
```

The database cases cover an approved vote, a second vote, an unapproved voter, an election outside its window, cross-admin access, and direct access to private counters/vote flags. `cast_vote` locks the voter's election registration, checks the database clock, updates `has_voted`, and increments exactly one candidate counter in a single transaction.

## Security and anonymity limits

- There are no ballot rows and no voter-to-candidate field. `candidate_totals` is not directly readable by app roles. The vote RPC returns no candidate or receipt. The voter's own registration status is returned separately; admins receive only aggregate turnout.
- RLS is enabled on all application tables. Table writes are restricted to audited database functions. The admin audit records only administrator actions; it excludes voter-level turnout and vote data.
- Complaint records contain only an ID, election ID, and message. A separate restricted rate-limit table stores a short-lived HMAC of the request network address and a time window; it does not store complaint text or an account ID. Provider access logs can still contain request metadata.
- The database owner and infrastructure operators can access database state. PostgreSQL transaction metadata, WAL, logs, network timing, and backups can weaken anonymity. This design does **not** promise cryptographic anonymity or protection against a colluding database operator.
- PostgreSQL cannot erase all transaction-ID evidence through an application transaction. After an election closes, an operator may run the best-effort maintenance statements in `supabase/maintenance/freeze_closed_election_data.sql` outside a transaction. This can reduce transaction-ID visibility in live tuples; it cannot erase WAL, logs, backups, or other copies.
- Vote eligibility and duplicate-vote prevention are database-enforced. Per-vote persistent rate-limit timestamps are intentionally not written because they would add correlatable vote timing metadata. Admin actions, voter registration, and complaint submissions are rate-limited. Consider provider-level abuse controls for traffic floods.
- The public turnout visualization is an aggregate count/percentage, not a time series; per-vote timestamps are not stored.

## Free deployment

1. Create a Supabase project on its free plan. Do not select paid add-ons; free projects may pause when inactive and have resource limits.
2. Apply the migration, enable Supabase Email Auth, add the production callback URL (`https://YOUR-APP.vercel.app/auth/callback`), and provision the initial admin email in `admin_allowlist`.
3. Create a Vercel Hobby project from this repository. Add all `.env.example` values in Vercel Project Settings. Keep the service-role key and rate-limit secret server-only.
4. Add the production domain to Supabase Auth redirect URLs and set `NEXT_PUBLIC_SITE_URL`.
5. Deploy. Verify email sign-in, Storage image upload, the voter link, and anonymous complaint submission before an election.
6. GitHub Actions runs lint, strict type-checking, unit tests, Playwright smoke tests, and a production build on pushes and pull requests.

No paid Vercel add-on, Supabase paid plan, paid database, or card-required service is required by this project. Provider free-tier terms and quotas can change; stay within the free plans and do not enable paid features.
