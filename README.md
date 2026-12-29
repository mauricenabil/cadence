# Cadence

A personal habit tracker that installs from the browser and works offline. No server, no account, no build step.

## What it does (version 1.0, phase 1)

- **Today**: tick habits, skip one or take the day off, move between past days, see day, week and month progress and a bar per category.
- **Habits**: add, edit, reorder, pause, archive, restore or delete, grouped in categories with colours.
- **Backup & settings**: automatic backup to a file you choose, JSON export and import, CSV export, success target, monthly goal, day-start hour.

## Rules worth knowing

- A week starts on Saturday. A week belongs to the month that holds its 4th day.
- "N times a week" habits count in the week and the month, not in a single day.
- Skipped and paused days are not counted and do not break a streak.
- Changes to a habit apply from today. Past days keep their percentages.
- The day ends at 4 AM by default.

## Run it locally

Serve the folder over HTTP (opening `index.html` as a file does not work):

```
python -m http.server 8000
```

Then open `http://localhost:8000`.

## Tests

```
npm test
```

Runs the calculation and backup-format tests with Node 20 or newer. No packages to install.

## Deploy with GitHub Pages

1. Put the contents of this folder at the root of a public repository.
2. Settings → Pages → Build and deployment → Deploy from a branch → `main`, `/ (root)` → Save.

## Releasing an update

1. Raise `APP_VERSION` in `js/version.js`.
2. Add any new file to `FILES` in `sw.js`.
3. Upload the changed files. The installed app shows "A new version is ready" with an "Update now" button.

## Data and privacy

- Everything is stored in the browser (IndexedDB) on your device. A Content Security Policy limits the app to its own files.
- The repository holds code only. Never commit backup or export files.
- Data is tied to the address. All GitHub Pages sites of one account share `username.github.io`. If the address changes, export first and import at the new one.

## Layout

```
index.html, sw.js, manifest.webmanifest
css/app.css
js/domain/   dates, habit rules, statistics, backup format (pure, tested)
js/ui/       screens and dialogs
js/store.js  app state and every change
js/db.js     IndexedDB
js/backup.js automatic backup to a file
fonts/, icons/, tests/
```

## Credits

- Figtree and Sora fonts: SIL Open Font License 1.1 (`fonts/OFL.txt`).
- Icons from Lucide: ISC License (`js/ui/LICENSE-lucide.txt`).
