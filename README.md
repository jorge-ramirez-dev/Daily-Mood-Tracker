# Daily Mood Tracker

A privacy-first mood tracking app that runs entirely in your browser. Log how you feel each day using a simple color-coded system, then look back at your weeks, months, and year to spot patterns in your emotional well-being. No accounts, no servers, no tracking — your data stays yours.

## Link
https://daily-mood-tracker-blue.vercel.app/

## App Screenshot
<img width="1509" height="819" alt="Screenshot 2026-03-18 at 11 17 15" src="https://github.com/user-attachments/assets/093c01b7-6833-4ea1-baa2-04190e9d4ccc" />

## Features

### Mood Logging

- **Five mood levels** — Great (blue), Good (green), Okay (yellow), Bad (red), and Awful (black). Each mood is mapped to a distinct color that carries through every visualization in the app.
- **Light and dark theme** — The app follows your system setting until you pick one with "Dark mode" / "Light mode" in the menu; the choice is remembered on that device. Mood colors are identical in both themes; in dark mode the mood buttons, legend and chart get a thin light outline so the black "Awful" stays visible (the year grid has no outlines).
- **Split-day tracking** — Toggle "Split this day between two moods" to record a morning mood and an afternoon mood separately. Split days render as a diagonal two-color cell in the year grid.
- **Daily notes** — Attach an optional note (up to 500 characters) to any day. Notes are preserved during merges and backups, with per-entry conflict resolution when two versions of the same note collide.
- **Edit any past day** — Click any cell in the year-at-a-glance grid to jump to that day's entry. The selector updates to show the selected date and lets you change the mood or note. Clicking anywhere outside the grid or selector resets back to today.

### Yearly Overview

Toggle "Show yearly overview" to expand a full analytics dashboard for the selected year:

- **Year-at-a-glance grid** — A color-coded grid showing every day of the year. Available in two orientations:
  - **12x31** (months as rows, days as columns) — compact, fits the full year horizontally
  - **31x12** (days as rows, months as columns) — wider cells, easier to read individual months

  Each cell shows the mood color (or a diagonal split for dual-mood days), highlights today with a ring, and marks the currently selected day. Days with only a note (no mood) display a subtle note-only indicator. Hovering a cell shows a tooltip with the date and mood(s).

- **Insight pills** — Automatic highlights calculated from your data:
  - **Best month** — the month with the highest weighted mood average (prioritizes fully-completed months when available)
  - **Toughest month** — the month with the lowest weighted mood average
  - **Total days tracked** — total entries logged for the selected year

  Mood scoring uses weighted values (Great = highest, Awful = lowest) divided by the number of days tracked that month.

- **Mood accumulation table** — A heat-mapped table showing the count of each mood per month, with a totals row at the bottom. Cells are tinted with the mood's color, stronger for higher counts (relative to the largest count in the table), and the tint is capped so the numbers stay readable in both themes.

- **Distribution by month chart** — A 100% stacked bar chart (built with Recharts) showing the percentage breakdown of each mood per month. Hover a bar for that month's days and share per mood. Useful for spotting shifts in mood distribution across the year.

- **Mood legend** — Color-coded legend displayed alongside the overview for quick reference.

### Multi-Year Support

- Navigate between years using the year selector. The selector dynamically shows all years that have at least one entry, plus the current year.
- All visualizations (grid, chart, table, insight pills) update to reflect the selected year.

### Data Management

All data operations are accessible through the settings menu (hamburger icon in the top corner):

- **Backup** — Export all mood entries to a timestamped CSV file (`mood-tracker-backup-YYYY-MM-DD.csv`), one row per day. See [Data format](#data-format).
- **Restore** — Import a backup. Both the current CSV format and JSON backups from older versions are accepted; the format is detected from the file's content. The restore process:
  1. Reads the file and reports any rows it could not understand (unreadable date, unknown mood)
  2. Shows a confirmation modal with the number of incoming entries
  3. Merges incoming entries with existing data: days you don't have are added, identical days are skipped
  4. For each day that differs (mood or note), prompts with both versions to choose "Use Incoming" or "Keep Current"
  5. Reports how many days were added, unchanged, and reviewed
- **Copy for AI** — Copies an AI-readable digest of your history to the clipboard (averages per month and weekday plus the day-by-day grid; notes only if you say so), ready to paste into any assistant. No API key needed, and the app itself sends nothing.
- **Clear** — Delete all entries after a confirmation prompt showing exactly how many entries will be removed.

### Data format

Mood data is stored, backed up, and synced as CSV: one row per logged day, sorted by date.

```csv
date,mood,mood2,note
2025-01-02,Bad,,"slept badly, long day"
2025-01-03,Good,Okay,
2025-01-04,,,note without a mood
```

| Column  | Content |
| ------- | ------- |
| `date`  | `YYYY-MM-DD` |
| `mood`  | `Great`, `Good`, `Okay`, `Bad` or `Awful`. Blank for a note-only day |
| `mood2` | Second mood of a split day, otherwise blank |
| `note`  | Free text, quoted per RFC 4180 when it contains commas, quotes or line breaks |

Why CSV: it is roughly 35–45% smaller than the previous JSON files, opens directly in any spreadsheet, diffs line by line, and can be pasted into an AI assistant as is. Columns are matched by header name, so extra columns are ignored.

**Coming from the JSON format.** Older versions stored data as JSON. That still works everywhere:

- A device that still holds JSON data keeps working, and keeps saving JSON, until you convert it. On first load the app offers to convert ("Switch to the new data format?"); if you decline, **Convert to CSV** stays in the settings menu.
- Converting is lossless and verified by reading the result back. The original JSON is kept on the device, untouched, until you use **Clear**.
- JSON backup files can still be imported, and the JSON file in Google Drive is still read when no CSV file exists there yet.

### Cloud Sync (BYOS — Bring Your Own Storage)

Sync mood data across devices using your own cloud storage. Data is written directly to your personal Google Drive — it never passes through any intermediary server.

- **Google Drive** — Authenticates via Google's OAuth redirect flow (no popups, so it works reliably on mobile browsers and with strict cross-origin policies), stores data as `mood-tracker-data.csv` in Drive's hidden `appDataFolder` (invisible in your Drive UI, scoped only to this app). Tokens persist in localStorage with expiry checking and automatic reconnection on reload. Google issues one-hour tokens to browser apps; when one expires the panel returns to "Connect" with a message instead of failing silently.
- **Dropbox** — Provider implemented with PKCE OAuth flow (currently disabled in the UI while the callback handler is being finalized).
- **Backup to Drive** — Pushes your current local entries to Drive. The remote copy is read first: if Drive holds days this device lacks (or days that differ), you are asked whether to merge them in before backing up or to overwrite Drive. Nothing in Drive is discarded without that confirmation.
- **Restore from Drive** — Pulls the remote file and merges it with local entries using the same merge strategy as a file restore, including per-day conflict resolution. If Drive only has the `mood-tracker-data.json` file written by an older version, that is read instead; the next backup writes the CSV file and leaves the JSON file untouched.
- **Status indicators** — Real-time badge showing sync state: Idle, Syncing, Synced, or Error, along with last sync timestamp.
- **Connect/Disconnect** — Connect to a provider from the Cloud Sync panel in settings. Disconnect at any time to revoke access and clear stored tokens.

### Ask AI (BYOK — Bring Your Own Key)

Ask questions about your mood data in natural language, powered by an LLM **you** connect with your own API key. Like Cloud Sync, nothing routes through our servers — your browser calls your chosen provider directly.

- **Bring your own key** — Choose Claude (Anthropic), OpenAI, or Gemini and paste your own API key. The key and settings live only in your browser's localStorage; they are never sent anywhere but the provider you pick.
- **Custom OpenAI-compatible endpoint** — With the OpenAI provider selected, set an optional base URL to point at any OpenAI-compatible API (Groq, OpenRouter, Mistral…) for a free or cheaper key. Leave it blank to use OpenAI itself.
- **Model choice** — Pick a model per provider, defaulting to a low-cost one (Claude Haiku 5.5, GPT-6 Luna, Gemini 3.8 Flash) so casual use stays cheap; switch up for deeper analysis. Providers retire models often, so "Refresh model list" loads the models your own key can use straight from the provider (only the key is sent), and a saved setting that names a retired model is moved to its replacement. Any model name can also be typed by hand.
- **Chat history** — Conversations are saved in your browser as soon as the provider accepts a question, and the one you had open comes back after a reload. Each chat gets a short AI-written title (one small extra request, sending only the first question and the start of its answer). "History" lists them, reopens one to continue it, and deletes one or all. Chats stay on the device: they are not in cloud sync or backups, and the newest 50 are kept.
- **Whole answers** — If an answer breaks off (the model's length limit, a dropped connection, an error mid-answer), the app asks the model to continue and joins the text, up to three times. If the provider's safety filter ends an answer, or it is still unfinished, the reason is shown.
- **Formatted replies** — Answers are shown with their headings, bold text, lists, tables and code blocks instead of raw Markdown symbols. Reply text is never inserted as HTML.
- **Busy providers** — When a provider answers "overloaded" or "busy", the question is sent again automatically (up to three times, a few seconds in total) before an error is shown. A failed question can be asked again with **Retry**, without retyping it.
- **Aggregates by default, details opt-in** — By default only a statistical summary is sent: mood counts, the average per month and per weekday, and the best/toughest month. No individual day leaves your device. Two separate switches add more: *day-by-day moods* (a compact one-row-per-week grid, for questions about streaks or specific dates) and your written *daily notes*. Both are off until you turn them on.
- **Consent gate** — A required, destination-specific consent checkbox (with a link to the provider's privacy/retention policy) must be accepted before any question can be sent.
- **Prompt suggestions** — Pre-filled starter prompts ("What patterns do you see this year?", "Which days am I happiest?") to get going quickly, plus free-form multi-turn chat.
- **Cost transparency** — A live session token readout, a configurable history window, and an optional "warn me after N messages" soft threshold. Because it's your key, the design favors visibility over hard caps — the only hard stop is a safety abort for a runaway response.
- **Access** — A floating ✦ launcher (and an optional Settings menu entry) opens an overlay panel on top of the home screen, keeping the main page uncluttered. The feature is gated behind the `VITE_ENABLE_ASK_AI` env flag.

### UI & Accessibility

- **Dark mode** — Automatically follows system preference via `prefers-color-scheme: dark`. All components, badges, and grid cells adapt their colors for dark backgrounds.
- **Responsive layout** — Breakpoints at 640px and 768px adjust the grid, chart, and selector layouts for tablet and mobile screens.
- **Keyboard accessible** — The settings menu uses Headless UI for proper focus management, arrow-key navigation, and Escape to close. The confirmation modal traps focus and supports Escape to dismiss.
- **Animations** — Framer Motion provides smooth transitions for interactive elements.

## Tech Stack

- [React 19](https://react.dev/) + [TypeScript](https://www.typescriptlang.org/)
- [Vite](https://vite.dev/) for dev server and builds
- [Tailwind CSS 4](https://tailwindcss.com/)
- [Framer Motion](https://motion.dev/) for animations
- [Recharts](https://recharts.org/) for charts
- [Headless UI](https://headlessui.com/) for accessible menus and modals
- [Phosphor Icons](https://phosphoricons.com/) for UI icons

## Getting Started

```bash
# Clone the repo
git clone https://github.com/jorge-ramirez-dev/Daily-Mood-Tracker.git
cd Daily-Mood-Tracker/client

# Install dependencies
npm install

# Start the dev server
npm run dev
```

The app will be available at `http://localhost:5173`.

### Cloud Sync Setup (optional)

To enable Google Drive sync:

1. Create a project in [Google Cloud Console](https://console.cloud.google.com)
2. Enable the Google Drive API
3. Configure an OAuth consent screen (External, add `drive.appdata` scope)
4. Create an OAuth Client ID (Web application) with your origins (`http://localhost:5173` for dev, your production URL for deployed)
5. Copy the client ID into `client/.env`:

```bash
cp client/.env.example client/.env
# Edit .env and set VITE_GOOGLE_CLIENT_ID
```

### Ask AI Setup (optional)

Ask AI is a dark-launched feature, hidden by default. To enable the launcher and menu entry, set the flag in `client/.env`:

```bash
# Edit client/.env
VITE_ENABLE_ASK_AI=true
```

No API keys go in `.env` — each user enters their own provider key in the app's Ask AI settings, stored only in their browser.

## Scripts

| Command          | Description                  |
| ---------------- | ---------------------------- |
| `npm run dev`    | Start the development server |
| `npm run build`  | Build for production         |
| `npm run lint`   | Run ESLint                   |
| `npm run typecheck` | Type-check with `tsc`     |
| `npm run test`   | Run unit tests               |

## Deployment

The app is deployed on [Vercel](https://vercel.com/) as a static SPA from the `client/dist` directory.
