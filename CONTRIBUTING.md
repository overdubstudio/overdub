# Contributing

Thanks for wanting to help. Overdub is small on purpose: native ES modules, no dependencies, no build.

## Where to start

- [ROADMAP.md](ROADMAP.md) says what's live, what's being built and where help is wanted.
- Issues labelled **good first issue** are small and say which files to open and which commands prove the change.
  **good first device** issues are effects and instruments you can write from [`docs/DEVICES.md`](docs/DEVICES.md)
  alone. **help wanted** is bigger, or needs something we don't have (a room to record, a phone to test on).
- Found a bug, or want a device that doesn't exist? Use the issue forms: they ask for what we'd ask anyway.
- Comment on an issue before you start on it, so two people don't write the same thing.

## Before you start

- Read [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). It says which module owns what, and the rules a change must
  keep: every change to a song is an op dispatched through the store with an author, renders are deterministic, and
  ids are never renamed.
- Writing an instrument or effect? [`docs/DEVICES.md`](docs/DEVICES.md). Driving the studio from an agent?
  [`docs/AGENTS.md`](docs/AGENTS.md).
- For anything bigger than a fix, open an issue first so we can agree on the shape.

## Running it

```sh
node server/serve.js                 # the site at http://localhost:3279/, the studio at /app/
node tools/<area>-test.js            # one area's checks
node --test "test/unit/*.test.js"    # the unit tests, what CI runs (seconds)
node tools/run-all.js                # every check (minutes, three at a time, silent; it fetches any missing kit first)
node tools/run-all.js --due          # while you work: only the suites your edits since their last pass can reach
node tools/run-all.js --changed      # only the suites your change can reach since origin/main (a change to the studio,
                                     # the server, the docs or the harness still runs them all): what the suites
                                     # workflow runs on the Mac mini for every push to a branch
npm run check                        # the static checks CI runs: lint, format, types, shell, workflows (seconds)
npm run format                       # format the paths on the formatting ratchet (Biome)
```

The browser checks (most of `tools/*-test.js`) need playwright-core and a Chromium. Once, from the repo root:

```sh
npm i --no-save playwright-core
npx playwright-core install chromium-headless-shell
```

CI runs only the unit tests and the static checks on a pull request. The browser and render suites run on the Mac
mini: every push to a branch of this repo starts `.github/workflows/suites.yml`, whose job is the check `suites` that
`main` requires, so a pull request shows it running, with its log, on exactly what's being merged. A push runs the
suites its change can reach (`tools/changed.js` says which and why): a change to a suite or its helpers runs those
suites, and any change to the studio, the server, the docs or the harness runs all of them. A pull request from a
fork doesn't run anything on that machine (the repo is public): it gets `suites` once a maintainer has read it and
pushed its branch here. Dependabot's branches are left out the same way: once its change has been read, push that
commit to a branch of your own and open the pull request from there (a run started with Run workflow doesn't count
toward a pull request's required checks; only a push's does). On your own machine, `node tools/run-all.js` runs the same suite for you; only the workflow sets `suites`.
Production gets them again either way: the deploy-live workflow runs the whole suite on the Mac mini before it asks
for approval.

On macOS `tools/pw.js` finds that Chromium by itself. Elsewhere, point `CHROMIUM` at the binary it installed (under
`~/.cache/ms-playwright/` on Linux), and `PLAYWRIGHT_CORE` at playwright-core if it lives somewhere else. Chrome is
the reference browser, and `tools/compat-test.js` and `tools/phone-test.js` hold Safari,
Firefox and phones to it.

## Static checks

`npm run check` runs what CI's static job runs: Biome's lint and format check, `tsc`, ShellCheck, actionlint,
zizmor, and on `infra/` `terraform fmt` and `validate`, tflint and trivy. The checkers are pinned in `mise.toml`, not `package.json`, so the studio still has no dependencies. With
[mise](https://mise.jdx.dev/), fetch them once:

```sh
mise trust && mise install
```

Without mise, run the two most changes need through npx, at the pinned versions:

```sh
npx -p typescript@5.9.3 tsc -p jsconfig.json   # what `npm run typecheck` runs
npx @biomejs/biome@2.5.15 ci .                  # lint and the format check
```

A change to tests or app code needs only those; ShellCheck, actionlint and zizmor matter when you touch shell
scripts or workflows, and Terraform, tflint and trivy when you touch `infra/` (`infra/README.md`).

Lint covers the whole repo. Formatting and types are ratchets, turned on a piece at a time so nobody's open branch
is rewritten under them. Each step is a pull request of its own:

- **Type-check a file:** add `// @ts-check` as its first line, then make `npm run typecheck` pass, with JSDoc where
  inference falls short (`/** @type {Op} */`; the song's types are in `app/src/core`). Never take the line off a file.
- **Format a directory:** add it to `formatter.includes` in `biome.jsonc` and run `npm run format`. Nothing else
  goes in that pull request, and it lands when nobody has a branch open in that directory. A branch that conflicts
  with it can run `npm run format` itself before rebasing, and most of the conflicts go.
- **Turn on a lint rule:** take it off the list in `biome.jsonc` (each one there says why it's off), fix what it
  finds or suppress a deliberate case with `// biome-ignore <rule>: <why>`, and run the full suite. Some rules stay
  off for good: their fixes move the sound.

Some files are never formatted, wherever the list grows to: their source becomes kernel text, which is trusted by
its hash, or it ships inside a size-capped deploy. `biome.jsonc` names them and says why.

## Sound changes

Nobody can judge a mix from a diff. After a change to anything that makes sound, render it offline and measure it
(`app/src/audio/measure.js`), and say what moved and by how much. `tools/golden.json` holds the hashes of the
canonical renders: if yours moves one on purpose, regenerate only that scene (`UPDATE_GOLDEN=<scene>
node tools/golden-test.js`) and say why in the pull request.
Its pins (`tools/pins.json`, each device's presets and params) move with it: `UPDATE_PINS=<device>`, the same rule.
Then run the device's lab (`tools/lab/`), which measures it against what it is meant to sound like, and
`FULL=1 node tools/golden-test.js`, which renders every golden scene whole. No suite runs either for you.

## Sounds

Contributed audio (samples, impulse responses, anything recorded) must be CC0, so anyone can ship it and nobody's
song owes it anything. Pin its source and add it to [`docs/SOUNDS.md`](docs/SOUNDS.md).

## Pull requests

Keep one change per pull request, with its checks passing, and copy that follows [`docs/BRAND.md`](docs/BRAND.md):
calm, quick, a little dry. There are no feature toggles: what is merged to `main` ships at the next live deploy, so
merge only what's ready to be live, and keep unfinished work on its branch. By contributing you agree your work is released under the MIT licence in
[LICENSE](LICENSE).
