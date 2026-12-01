# Architecture — SIM PKL

## Product and principals

SIM PKL is a Next.js App Router application for managing school internship
(PKL) workflows at SMK-IT As-Syifa. Protected resources include student and
guardian records, PKL applications and placements, daily journals and
verification, mutaba'ah (daily worship/character checklist), tasks, official
letters and PDFs, notifications, school settings, and audit logs.

Principals, from lowest to highest practical trust:

| Principal | Normal authority |
|---|---|
| Anonymous visitor | Login page, public school assets, public verification routes |
| Siswa | Own profile, own application draft, own journal/mutaba'ah/tasks, own letters |
| Orang tua | Read-only data for linked children |
| Guru pembimbing | Read/verify assigned students' applications, journals, tasks, letters |
| Instruktur | Read/verify assigned company students' journals and grades |
| Admin sekolah | Full management of accounts, master data, placements, letters, settings, audit |

## Stack and deployment

- Next.js 16.4 App Router, React 19, TypeScript, Tailwind CSS v4.
- Supabase Auth, Postgres with RLS, and Storage.
- Server Components/Server Actions are the primary data path. A service-role
  Supabase client (`lib/supabase/admin.ts`) is used only in server code.
- `proxy.ts` refreshes Supabase SSR cookies and creates the double-submit CSRF
  cookie. API routes exclude proxy matching.
- `next.config.ts` adds basic security headers. No CSP/HSTS is configured in
  source.

The repository does not contain a deployment manifest that establishes the
hosting provider, edge/WAF policy, or Supabase project settings. No OS-enforced
sandbox is available in this environment, so target code was not executed and
no live endpoint was contacted. All review is source-only.

## Entry surfaces and sensitive flows

1. **Authentication** — `app/(auth)/login/page.tsx`,
   `components/auth/LoginForm.tsx`, `components/auth/ForgotPasswordForm.tsx`,
   `lib/actions/auth.ts`, and `lib/actions/password-reset.ts`. Login resolves a
   username to an email with the service-role client, then calls Supabase
   `signInWithPassword`. The new forgot-password flow directly calls
   `admin.auth.admin.updateUserById` and returns the generated password.
2. **Session propagation** — `proxy.ts` and `lib/supabase/server.ts` refresh
   Supabase cookies; `lib/auth.ts` enforces active-session/role checks.
3. **Protected pages** — role-specific layouts call `requireRole`; admin,
   guru, siswa, instruktur, and ortu data modules mix RLS-scoped clients and
   service-role clients.
4. **Server Actions** — `lib/actions/*.ts` handle mutations. Admin mutations
   use `assertAdminAction`; student/guru/instruktur mutations generally use the
   caller-scoped Supabase client and rely on RLS plus explicit relationship
   checks.
5. **API handlers** — `/api/notifikasi`, `/api/surat/[id]/pdf`,
   `/api/guru/jurnal/[id]/export`, and `/api/admin/laporan/export`. All are GET;
   each performs its own session/role/RLS check.
6. **Uploads** — browser uploads go directly to Supabase Storage buckets.
   `components/pkl/JournalForm.tsx` uploads journal photos; `PengajuanUpload`
   and letter upload components upload documents/letters. Server actions for
   documents and letters download the stored object and call
   `validateStoredFile` (`lib/file-validation.ts`) for signature and size.
   Journal creation validates only the storage path shape.
7. **Outputs** — letter PDFs/HTML, print pages, signed storage URLs, CSV export,
   and audit detail. React escapes normal page content; PDF/HTML templates are
   rendered from server-side records.

## Trust boundaries and strongest controls

| Boundary | Strongest source-visible control | Notes |
|---|---|---|
| Browser → Next.js | Supabase session cookies; `requireRole`; Next Server Action origin checks | Session cookie attributes are supplied by Supabase SSR; proxy refreshes them |
| Next.js → Supabase | RLS + service-role guard | RLS helpers in `supabase/migrations/20261117090100_rls.sql`; service role only after role/ownership checks |
| Browser → Storage | Storage RLS by path/folder; private buckets except `sekolah` | Journal path is keyed by `siswa_id`; document/surat by `pengajuan_id`; task by task/siswa |
| Storage → user | Signed URLs (1 hour) generated server-side | `lib/data/*` create signed URLs after data access |
| Public login/reset → account | Password authentication; reset action's username+email check | The reset action does not verify email ownership |
| API caller → data | Auth/role checks + RLS | `/api/admin/laporan/export` checks admin; guru export checks guru role and RLS |

## Repository starting paths

- Auth: `app/(auth)/login/page.tsx`, `components/auth/`,
  `lib/actions/auth.ts`, `lib/actions/password-reset.ts`, `lib/auth.ts`,
  `proxy.ts`, `lib/supabase/`.
- Authorization/RLS: `supabase/migrations/*_rls.sql`,
  `supabase/migrations/*_storage.sql`, `lib/actions/admin-guard.ts`,
  role layouts under `app/(app)/`.
- API: `app/api/**/route.ts`.
- Mutations/validation: `lib/actions/`, `lib/validators/`.
- Uploads: `components/pkl/JournalForm.tsx`, `PengajuanUpload.tsx`,
  `UploadSurat*.tsx`, `lib/file-validation.ts`, storage migrations.
- Secrets/config: `.env.local` (gitignored), `lib/supabase/admin.ts`,
  `next.config.ts`, `proxy.ts`, `scripts/`.

## Companion selection

- `WEB-PROTOCOL-AND-AUTH.md` — authentication, password recovery, cookies,
  CSRF, session fixation/transport.
- `DATA-ISOLATION-AND-LIFECYCLE.md` — IDOR/BOLA, RLS, storage signed references,
  export scope, cross-role data access.
- `CLIENT-SIDE.md` — DOM XSS, signed-URL navigation, browser storage.
- `RESOURCE-EXHAUSTION-AND-AVAILABILITY.md` — upload size/content abuse and
  storage quota (considered; primary upload finding is scoped under file
  handling).

No prior compatible ledger or findings were present. The lead is the only
writer of shared run files. All shared artifacts are under the user-requested
`audit-results/` directory; target source was not executed.
