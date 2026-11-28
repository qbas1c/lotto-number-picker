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

The Results tab stores data using the database and user features of a claude.ai artifact.
When the page is opened from a file, GitHub Pages or any other host, the number generator
and schedule work, but results cannot be loaded or saved.

## Tests

```
npm install
npx playwright install chromium
npm test
```

The tests run in Chromium. The results tests use a simulated database.

## Notes

The draw schedule is hard-coded and does not follow holiday cancellations.
For fun only. Not affiliated with any lottery operator.
