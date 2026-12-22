# not a diary

Polaroids, stamps, stickers, diary pages, and design ideas. A static web app (PWA):
open it in Safari and use Share → Add to Home Screen.

Live: https://ryyyami.github.io/not-a-diary/

## Data (v1, local only)

- Everything is stored in this browser's IndexedDB on this device.
  No account, no sync, no sharing between devices yet.
- Clearing browser site data deletes the diary. Export/backup is not built yet.
- AI idea organizing needs a server and does not run in this build;
  ideas are archived manually (title, memo, source, folder color, images).
- Groups/codes exist locally only and cannot invite anyone yet.

## Next step: Supabase

To sync and share, connect Supabase (Auth + Postgres + Storage + RLS) and
replace `src/api.ts` (same action names/shapes) with Supabase calls.
That requires the owner to create a Supabase project and run the schema SQL
(tables mirroring polaroids/stickers/diary/ideas/groups) — not done yet.

## Develop

```bash
npm install
npm run dev
npm run build
```

Pushing to `main` deploys to GitHub Pages via Actions.

App icon: `public/icons/` (white, Special Elite "not / a diary.").
Paper/frame textures in `src/assets/` are regenerated approximations of the
original prints.
