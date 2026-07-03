# JobCraft

AI-powered job application assistant. Syncs job alerts from Gmail (LinkedIn + Indeed), tracks applications, and generates tailored resumes and cover letters with Gemini.

## Stack

- Next.js 16 (App Router) + React 19 + Tailwind 4
- Supabase (Postgres) for data
- NextAuth v5 with Google OAuth (Gmail read scope)
- Gemini for resume/cover-letter generation
- Export to PDF (`@react-pdf/renderer`) and DOCX (`docx`)

## Run locally

```bash
npm install
cp .env.local.example .env.local   # fill in values
npm run dev
```

## Environment variables

| Variable | Purpose |
| --- | --- |
| `NEXTAUTH_URL` | Base URL of the deployment (e.g. `https://jobcraft.vercel.app`) |
| `NEXTAUTH_SECRET` | Random secret for NextAuth (`openssl rand -base64 32`) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth app credentials |
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase project |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role (server only) |
| `GEMINI_API_KEY` | Google AI Studio API key |

## Deploy on Vercel

1. Import this repo in Vercel — the Next.js app is at the repo root, no root-directory override needed.
2. Add all environment variables above in Project Settings → Environment Variables.
3. In Google Cloud Console → OAuth client, add the authorized redirect URI:
   `https://<your-domain>/api/auth/callback/google`
   and for linking extra Gmail accounts:
   `https://<your-domain>/api/auth/link-gmail/callback`
4. Deploy.

## Database

Migrations live in `supabase/migrations/`. Apply them in the Supabase SQL editor in order.
