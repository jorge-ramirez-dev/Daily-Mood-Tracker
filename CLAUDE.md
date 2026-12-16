# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Daily Mood Tracker - A privacy-first mood tracking app with a "Bring Your Own Storage" (BYOS) architecture where users sync data to their own Google Drive or Dropbox.

## Architecture

This is a **transitional monorepo** with two separate applications:

- **Root level**: Next.js backend (in development) - authentication, database, API routes
- **`client/` directory**: Vite + React SPA (production) - the current deployed frontend

The client app uses localStorage for data persistence, with cloud sync to user-owned storage (Google Drive) already implemented. See `GDPR_ANALYSIS.md` for the BYOS/BYOK privacy reasoning.

### Key Data Flow
- In memory: `TEntriesMap = { [dateKey: "YYYY-MM-DD"]: TEntry }`, where `TEntry = { first, second, note }` (all nullable). This is the only shape app code should build.
- On disk (localStorage, backup file, cloud file): CSV, `date,mood,mood2,note`, one row per day. Codec in `utils/entriesCodec.ts`, parser in `utils/csv.ts`.
- localStorage key `mood-tracker.entries.csv` (current). The legacy JSON key `mood-tracker.daily.entries` is still read and written on devices that have not converted; `utils/entriesStore.ts` owns that logic.
- Legacy JSON (polymorphic `TStoredEntry`) must stay readable: `legacyToEntries` / `decodeEntries`. Never write it except via `entriesToLegacyJson`.
- Parse date keys with `parseDateKeyStrict` (local time). Never `new Date("YYYY-MM-DD")`: that is UTC and shifts a day west of UTC.

### Ask AI chats
- Saved conversations live in localStorage key `mood-tracker.chats` (open one: `mood-tracker.chats.active`), owned by `utils/chatStore.ts`. Device-only by decision: do not add them to the entries CSV, backups or cloud sync without asking. Newest 50 kept; when storage is full the oldest are dropped, never mood data.
- AI replies are Markdown, parsed by `utils/markdown.ts` and drawn by `components/Markdown.tsx` with React elements. Never render reply text with `dangerouslySetInnerHTML`.

### Theming
- Theme is `data-theme="light|dark"` on `<html>`, set before paint by the inline script in `client/index.html` and afterwards by `hooks/useTheme.ts` (storage key `mood-tracker.theme`; absent = follow the OS). Dark overrides live under `:root[data-theme="dark"]` in `App.css`; do not add `prefers-color-scheme` media queries.
- Mood colours are CSS variables (`--mood-great` … `--mood-awful`, plus `-ink` for text on the solid fill), exposed as `MOODS[n].color` / `.ink`. Never hard-code a mood hex in a component. The palette is the same in both themes by decision: do not add dark-mode mood colours. Dark mode keeps black "Awful" visible with `--mood-outline` on buttons, legend and chart only; grid cells must stay without outlines.

## Commands

### Client (Vite SPA) - Primary Development
```bash
cd client
npm run dev          # Dev server on port 5173
npm run build        # Build to client/dist
npm run lint         # ESLint
npm run typecheck    # tsc --noEmit (the Vite build does not type-check)
npm run test         # Run tests: tsx --test src/utils/__tests__/*.test.ts
```

### Root (Next.js Backend) - Future Development
```bash
npm run dev          # Dev server on port 3000
npm run build        # Build Next.js
npm run lint         # ESLint
npm run type-check   # TypeScript checking (tsc --noEmit)
```

## Tech Stack

**Client**: React 19, Vite 7, TypeScript, Tailwind CSS 4, Framer Motion, Recharts

**Backend** (planned): Next.js 16, NextAuth v5, Prisma, PostgreSQL

## Client Structure

```
client/src/
├── components/     # React UI (DailyMoodSelector, DailyMoodGrid, MonthlyMoodChart, etc.)
├── utils/          # Helpers and types (appHelpers.ts, data.ts, entriesCodec.ts, entriesStore.ts, csv.ts, dateHelpers.ts, types.ts)
├── constants/      # Mood definitions (moods.ts, moodWeights.ts, breakpoints.ts)
└── App.tsx         # Main component with state management
```

## Database Schema (Prisma)

Key model for mood data:
- `MoodEntry`: userId, entryDate, firstMood, secondMood (optional), note (optional)
- Unique constraint on `[userId, entryDate]`

## Environment Variables

Client-side (prefix with `VITE_`):
- `VITE_GOOGLE_CLIENT_ID` - Google OAuth for Drive sync
- `VITE_DROPBOX_CLIENT_ID` - Dropbox OAuth

Server-side (see `.env.example`):
- `DATABASE_URL`, `NEXTAUTH_SECRET`, `GOOGLE_CLIENT_ID/SECRET`

## Deployment

Vercel deploys the client SPA from `client/dist` (configured in `vercel.json`).
