# PoshFlow — AI Home Office Makeover Blueprint

PoshFlow finds the best spot for your desk in a spare-room office — door in view, solid wall behind, no glare, a clean video-call backdrop — using the furniture you already own.

Built for the Outskill AI Orchestrator 48-hour hackathon (product: **AI Interior Makeover**).

## How it works
- **Layout engine** (`src/lib/scoring.ts`) — deterministic code tests every desk position (10 cm grid × 8 directions) and scores five rules: door in view (25), solid wall behind (20), screen glare (20, hemisphere-aware), video-call backdrop (15), clear 75 cm walkway (20). It rejects anything that hits the door swing or leaves no room for the chair, then places the other furniture without blocking the walkway.
- **AI layer** (`api/`) — Claude picks between the top layouts for the user's priority and explains the trade-off, critiques a photo of the call backdrop, and suggests three budget upgrades for that specific room. If AI is unavailable, the plan and scores still show.
- **Data** — no account needed. Optional email sign-in (Supabase) saves rooms. Backdrop photos are never stored.

## Run locally
```
npm install
cp .env.example .env.local   # fill in values
npm run dev
```

## Deploy
Vercel (framework: Vite). Environment variables: `ANTHROPIC_API_KEY` (server only), `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Database: run `supabase/schema.sql` in the Supabase SQL editor.
