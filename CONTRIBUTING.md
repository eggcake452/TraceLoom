# Contributing to TraceLoom

[中文贡献指南](CONTRIBUTING.zh-CN.md) · [Setup](README.md) · [Release notes](CHANGELOG.md)

TraceLoom helps people explore local project dependencies and review notes, code and logs. A good first change could improve a translation, add a small parsing example or fix keyboard navigation. A model, GitHub login and Docker are optional.

## Get a green baseline

1. Use Node.js 24 with npm. Work on a branch in your fork. Run these commands at the root of a clean checkout.

```sh
npm ci --ignore-scripts
npm run check
npm start
```

2. Open [the workspace](http://localhost:3721) and switch languages with **EN**. Try **Project review → Try sample → Review files → Map**. Select `view.tsx` and follow a line reference.
3. In **Knowledge**, choose **Try two notes**. Confirm that both citations open their own original lines.
4. Stop the server with Ctrl+C. To run without a locally installed model, set `LOCAL_AI=off` in the terminal before startup.

`npm run check` runs the Node tests, a dummy OAuth redirect check on port 3782, and a temporary loopback server on an available port. The smoke test checks the version, lockfile, application assets, video range requests and a second launch. The GitHub Actions workflow runs this command on Windows and Ubuntu. It requires no accounts, tokens or model downloads.

## Find the right file

| Change | Implementation | Checks |
| --- | --- | --- |
| Project parsing and navigation | `public/project.js`, `project-worker.js`, `locator.js` and `map.js` | `project.test.js`, `retrieval.test.js` and `semantic.test.js` |
| Note search and citations | `public/library.js`, `retrieval.js`, `semantic.js` and `workflow.js` | `retrieval.test.js` and `semantic.test.js` |
| Storage and exports | `history.mjs`, `public/archive.js` and `public/delivery.js` | `history.test.js` and `quality.test.js` |
| Installation and startup | `Start-TraceLoom.cmd`, `scripts/launch.mjs` and `server.mjs` | `npm run smoke` |

## Send a focused change

- Describe the behavior you want to change and include a small, fictional example. For a bug, add a regression test that fails before the fix.
- Keep both interface languages in sync. Check narrow and wide layouts and include redacted screenshots for visible changes.
- Keep imported source in the browser and preserve the distinction between saved notes and temporary notes. Check exports with synthetic data. Never attach real repositories, user prompts, credentials, SQLite files, models or local runtime directories to an issue or pull request.
- Keep the diff focused. Include `package-lock.json` when changing packages. Run `npm run check` again and report skipped checks honestly.
- Use the issue and pull request templates in `.github/`. For sensitive reports use the guidance in [SECURITY.md](SECURITY.md).

Contributions are distributed under the project's [ISC license](LICENSE).

