# QA report, 2026-12-23

Scope: code, functional, end-to-end and performance testing of the Lotto Number Picker (Jackpot-first layout, Midnight Gold theme, Firebase sync, jackpot feed).
Engine tested: Chromium (Playwright 1.63). Firefox and WebKit were not available in the test environment, so they were not run.

## Results
| Type | What ran | Result |
|---|---|---|
| Code | ESLint on all scripts, HTML validation, axe-core WCAG 2.1 AA (both tabs, phone and desktop), review of every DOM-injection path, hostile-data tests | Pass after fixes |
| Functional | 15 groups: generator (all games), per-game picks, copy, schedule for 2026-11-26 to 2028-03-05 at four times per day, routing, result entry/validation/paste/replace/remove, date limits, keyboard use, reduced motion, 200% text, offline | Pass after fixes |
| End to end | Visitor, unapproved account, editor, second device, reload, removal sync, real security rules (targaryen) behind a stand-in Firebase, draw-night rollover, two tabs; Pixel 7, iPhone 14, desktop | Pass |
| Performance | Payload budgets, 4x CPU load with slow feed, layout shift, 100,000 draws, 2,000 clicks, 790 stored results, 24 h simulated run, visibility storms | Pass after fixes |

## Defects found and fixed
| # | Severity | Defect | Fix | Regression test |
|---|---|---|---|---|
| 1 | Medium | Layout jumped about 0.5 CLS shortly after load: the page could paint before its script had built the game selector and numbers | Page stays hidden until the first render is complete (with a 2.5 s safety net); fonts load without blocking | qa-perf "layout stability" |
| 2 | Medium | Results tab built every day of history at once: 14,000+ DOM nodes after a year | History is shown 30 days at a time with a "Show earlier draws" button; every day and result stays reachable | qa-perf stress |
| 3 | Medium | Jackpot feed with an impossible date (for example 2026-13-45) displayed "undefined 45, 2026" | Dates must be real calendar days | qa-functional prizes |
| 4 | Low | Jackpot amounts above any real prize (1e30) overflowed the layout | Amounts above ₱100 billion are ignored | qa-functional prizes |
| 5 | Low | Results tab overflowed sideways by up to 93 px at 200% text size on 320 px phones (date and game fields, long day names, Add result buttons) | Grid minimums capped to the container; headings and result headers wrap | qa-functional 200% text |
| 6 | Low | Jackpot list and notes appeared late and pushed content down | Five rows and note space are reserved from the start | qa-perf layout stability |
| 7 | Info | Useless `null` assignment (ESLint) | Removed | ESLint |

## Open items
- Real Google sign-in and the live Firebase database cannot be reached from the test environment. They are covered by the stand-in plus the real rules file, not by the live service.
- The jackpot is the amount at the last draw from a third-party copy of PCSO results, not PCSO's figure for the next draw.
- html-validate reports headings that JavaScript fills in and a few inline styles; axe finds no violations at runtime.
