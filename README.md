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

| Where the app runs | Where results are stored |
|---|---|
| GitHub Pages or another web host | Firebase Realtime Database, shared by everyone who opens the link |
| With `window.firebaseConfig` set to `null` | The browser's local storage, on that device only |
| claude.ai artifact | The artifact's own database |

The claude.ai data and the Firebase data do not sync with each other.

### Firebase setup

1. Create a Realtime Database and enable Google sign-in under Authentication.
2. Add the site's domain to Authentication > Settings > Authorized domains.
3. Put the web app settings in `firebase-config.js`.
4. Publish `database.rules.json` under Realtime Database > Rules.
5. Open the app and sign in. Copy the user ID it shows.
6. In Realtime Database > Data, add `editors/<user ID>` with the boolean value `true`.

Anyone can read results. Only accounts listed under `editors` can add, replace or remove them.

## Tests

```
npm install
npx playwright install chromium
npm test
```

The tests run in Chromium. Tests use simulated databases or the browser's local storage and do not contact Firebase. The rules are checked with a simulator, not the Firebase service.

## Notes

The draw schedule is hard-coded and does not follow holiday cancellations.
For fun only. Not affiliated with any lottery operator.
