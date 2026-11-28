# Lotto Number Picker

A single-page web app for 6/58, 6/55, 6/49, 6/45 and 6/42.

## Features

- Random six-number generator for each game
- Games synced to the weekly draw schedule in Philippine time (9:00 PM draws)
- Manual entry of draw results, limited to each game's number range
- Layout for mobile browsers

## Run

Open `index.html` in a browser. There is no build step.

## Saved results

Where results are stored depends on where the app runs.

- **GitHub Pages, other hosts or a local file:** in the browser's local storage. Results stay on that
  browser and device, other visitors don't see them, and clearing site data removes them.
- **claude.ai artifact:** in the artifact's shared database.

The two do not sync with each other.

## Tests

```
npm install
npx playwright install chromium
npm test
```

The tests run in Chromium. Tests use a simulated database or the browser's local storage.

## Notes

The draw schedule is hard-coded and does not follow holiday cancellations.
For fun only. Not affiliated with any lottery operator.
