# The runs on this site

Every value, name and answer on the pages comes out of these files. They were made by real runs, not by hand.

| File | What ran |
|---|---|
| `evening.json` | An address list in an app, made with HACI Footprint. A person and an AI agent act in it (`evening.mjs`). |
| `night.json` | The flow that sends the parcels after that evening, made with footprintjs (`night.mjs`). |
| `cut.json` | The same flow, but its program was killed in the fourth step. This is what was left in its file (`cut.mjs`). |
| `own.txt` | What the small program of the quick start prints (`own.mjs`). |

`made` in each file says when it was recorded and with which versions. In the evening the AI agent is a call with the
source `agent`: no model runs here.

To record them again:

```bash
cd docs-site/records
npm install --no-package-lock
node save.mjs
```

`save.mjs` saves a record only if its start and its commits give the state that the program itself had at the end.

What the pages say about these runs is checked while the site is built: `agrees` in `src/snow/story.ts`, and `agree` in
`src/how/shown.ts` and `src/features/shown.ts`. Which steps ran, what each one wrote, who acted and what the answers say
must be what the files hold, or there is no site. The other sentences on the site are not checked by a program.
