# The runs on this site

Every value and every answer about these runs comes out of these files. They were made by real runs, not by hand.

| File | What ran |
|---|---|
| `evening.json` | An address list in an app, made with HACI Footprint. A person and an AI agent act in it (`evening.mjs`). |
| `night.json` | The flow that sends the parcels after that evening, made with footprintjs (`night.mjs`). |
| `cut.json` | The same flow, but its program was killed in the fourth step. This is what was left in its file (`cut.mjs`). |
| `own.txt` | What the small program of the quick start prints (`own.mjs`). |

`made` in each JSON file says when it was recorded and with which versions. A script plays the evening: the person and
the AI agent are calls with the sources `user` and `agent`, and no model runs.

To record them again:

```bash
cd docs-site/records
npm install --no-package-lock
node save.mjs
```

`save.mjs` saves the evening and the night only if their start and their commits give the state that the program itself had
at the end. The night that was killed has no such end: a test compares what is left of it with the first three commits of
the whole night.

What the pages say about these runs is checked while the site is built: `agrees` in `src/snow/story.ts`, and `agree` in
`src/how/shown.ts` and `src/features/shown.ts`. Which steps ran, what each one wrote, who acted and what the answers say
must be what the files hold, or there is no site. The other sentences on the site are not checked by a program.
