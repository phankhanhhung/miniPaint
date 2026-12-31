# miniPaint for NorthStar

The NorthStar package has its own version in [manifest.json](manifest.json). The original [miniPaint](https://github.com/viliusle/miniPaint) editor keeps its upstream version, standalone build and [MIT license](MIT-LICENSE.txt).

## Run locally

Use Node 24 and the NorthStar tools and test shell from a sibling checkout. Set `NORTHSTAR_ROOT` if the platform is elsewhere. The shell must already have its dependencies and `packages/test-shell/built/home/index.html`.

```powershell
npm ci --ignore-scripts
npm run build:northstar
npm run test:northstar
npm run walk:northstar
npm run preview:northstar
```

The preview serves [Home with miniPaint](http://acme.localhost:5196/minipaint/new) on loopback with a simulated company Drive. Stop it with Ctrl+C. The simulated server forgets its files on restart. Download your work before stopping the preview. If Playwright needs a specific Chromium executable, set `CHROME_PATH` before the walk.

## Storage and permissions

- Home makes this editor available with Drive through the CORE feature `drive.files`. Home owns authentication, storage choice and synchronization. The editor has no disk management capability. The manifest contributes `.minipaint` and the routes `/minipaint/new` and `/minipaint/file-:id`. For Home fixture tests the manifest is mirrored in `crates/app-manifest/fixtures/apps/northstar.minipaint.json`.
- File → Save and Ctrl+S store a layered miniPaint 5 document. The first save or a copy opens the destination picker. Subsequent saves use the opened revision. A stale or read-only file can be copied. Unsaved changes are checkpointed in the person's browser storage when available. Recovered drafts start as separate projects.
- Import a PNG, JPEG, WebP or PSD using the Home file picker. PNG export can download a flat image or create a separate ordinary file via the picker. For a layered local backup use File → Save as and choose JSON.
- The iframe has an opaque origin and a private message channel. Remote model downloads, external image search and browser-global quick saves are disabled. Core controls have Vietnamese translations with English fallback.
- `npm run build:northstar` packages the app in `dist/version`. It leaves the standalone editor in `dist` intact. The package and the platform registration are separate from production publication.
