# miniPaint for NorthStar

The NorthStar package has its own version in [manifest.json](manifest.json). The original [miniPaint](https://github.com/viliusle/miniPaint) editor keeps its upstream version, standalone build and [MIT license](MIT-LICENSE.txt).

## Run locally

Use Node 24 and the NorthStar tools and test shell from a sibling checkout. Set `NORTHSTAR_ROOT` if the platform is elsewhere. Build the shell with the matching Home checkout after installing its dependencies. Set `NORTHSTAR_TEST_SHELL` to use an existing matching shell build.

```powershell
npm ci --ignore-scripts
node ../../NorthStar/packages/test-shell/build.mjs
npm run build:northstar
npm run test:northstar
npm run walk:northstar
npm run test:browsers
npm run preview:northstar
```

The preview serves [Home with miniPaint](http://acme.localhost:5196/minipaint/new) on loopback with a simulated company Drive. Stop it with Ctrl+C. The simulated server forgets its files on restart. Download your work before stopping the preview. If Playwright needs a specific Chromium executable, set `CHROME_PATH` before the walk.

## Storage and permissions

- Home makes this editor available with Drive through the CORE feature `drive.files`. Home owns authentication, storage choice and synchronization. The editor has no disk management capability. The manifest contributes `.minipaint` and the routes `/minipaint/new` and `/minipaint/file-:id`. For Home fixture tests the manifest is mirrored in `crates/app-manifest/fixtures/apps/northstar.minipaint.json`.
- File → Save and Ctrl+S store a layered miniPaint 5 document. The first save or a copy opens the destination picker. Subsequent saves use the opened revision. A stale or read-only file can be copied. Unsaved changes are checkpointed in the person's browser storage when available. Recovered drafts start as separate projects.
- Import a PNG, JPEG, WebP or PSD using the Home file picker. PNG export can download a flat image or create a separate ordinary file via the picker. For a layered local backup use File → Save as and choose JSON.
- The iframe has an opaque origin and a private message channel. Remote model downloads, external image search and browser-global quick saves are disabled. Core controls have Vietnamese translations with English fallback.
- `npm run build:northstar` packages the app in `dist/version`. It leaves the standalone editor in `dist` intact. The package and the platform registration are separate from production publication.

## 0.1.10 · Context menus and keyboard controls

Right-click the canvas, a layer, a tool or either ruler. Use the **•••** button in Layers for the active selection. Shift+F10 opens the menu for a focused layer or tool, or for the canvas. Arrow keys, Home, End and Tab move through controls. Escape cancels. On touchscreens hold a stationary finger on the canvas, a tool or a layer. Clone and sampled Heal retain their own source gesture. A second finger before the hold completes starts a viewport gesture.

- With Move (V), pick the visible layer under the pointer or transform the current layer. With Brush (B), choose a preset, size, hardness and spacing. Press X to swap colors, D for defaults, and 1–9 or 0 for 10–100% brush opacity. Two digits within 600 ms set a percentage. Text (T) offers font and style controls.
- Right-click a selection for Feather, Fill, Layer via Copy or Cut, and Stroke. Stroke adds a separate layer. The project copy and paste commands keep a raster copy in this editor frame only. Use Duplicate for editable text or layer properties.
- Ctrl/Cmd+J copies a layer or selected pixels. Ctrl/Cmd+G groups selected layers, Ctrl/Cmd+Shift+G ungroups, Ctrl/Cmd+/ toggles locking and F2 renames. Use N for a new layer or Alt+T for Free Transform if browser shortcuts take priority. Open Help → Keyboard Shortcuts to see the bindings.
- Run `node northstar/browsers.mjs --context chromium firefox webkit` after packaging. These checks cover both languages, narrow layouts, simulated touch, layer targeting, keyboard, reversible edits and fresh Drive profiles. Compare the saved PNGs byte for byte and compare decoded RGBA hashes across fresh profiles. Screenshots stay in `.northstar/context`.

## 0.1.4 touch text checks

- Run `npm test -- tests/smoke/touch.spec.js tests/smoke/text.spec.js` for Chromium's IME replacement commands, touch gestures, text history and desktop editing.
- After `npm run build:northstar`, run `npm run test:browsers`. The phone profiles replay native text edits, including Gboard-style rewrites of committed letters. The keyboard test resizes and scrolls the host visual viewport, checks the active line after zooming, and compares the project before and after the canvas shifts. It saves the text layers, opens them again from simulated Drive and downloads a PNG.
- On a real iPhone and Android phone, select Vietnamese Telex and tap Text near the bottom of a drawing. Type `ddaf tieengs` one key at a time and check for `đà tiếng`. Add another line, move the caret and hide the keyboard. Verify that the caret stayed visible and the drawing returned to its original position. Save to Drive, reopen in a fresh session and compare both the editable text and exported PNG. Keep Preview until both phones pass.

## 0.1.3 checks

- `npm run test:browsers` runs desktop and touch checks on Chromium, Firefox and WebKit. Install the engines for the Playwright version in NorthStar's tools. To select an engine, run e.g. `npm run test:browsers -- firefox`. On Windows the suite uses Chromium to decode the AVIF bytes produced by WebKit. The touch profiles simulate a phone viewport and touch events. Also check physical phones before removing Preview.
- A dirty project is checkpointed before the PNG picker opens. Go Back with the picker open, then restore the latest draft. Check that the draft contains the latest layer and the Drive file still has its previous revision.
- PNG layers, masks and imported images must pass chunk, decompression, checksum and scanline validation. A damaged image or mask must block overwriting the project. A damaged import must leave the active project available.
- Check Classic Remove and a pixel filter using real worker replies, then exercise animated GIF, BMP, TIFF and layered JSON downloads. The engine passes blobs to its host for downloads without navigating the sandbox.
- For the live QA runner set `MINIPAINT_BROWSER` to `chromium` (the default), `firefox` or `webkit`. Each run creates its own test files. The retry cases deliberately remove the test browser's cookie between upload and commit, then verify one successful write and a matching download in a fresh session.
- For a candidate test involving repeated sandbox creation after reload, use the Playwright Chromium headless shell via `CHROME_PATH`. In full Chromium a new sandbox can miss route interception and request the unpublished bundle from the server. The local browser suite serves the package directly without interception.
- Re-rendering a project in a fresh Firefox profile can change the 16-byte PNG `deBG` chunk. The QA comparison checks its CRC and excludes that metadata from the render hash. Drive attachment downloads must match the original bytes in full.

## Earlier regression coverage

- Live text, including IME composition, is checkpointed without ending the current undo step. Home language changes keep the editor mounted. A cancelled copy or export rechecks any Drive change received while the picker was open.
- Embedded PNG pixels and masks must pass container checks and decoding before the project can be edited. If opening fails, keep the source and use Drive history to retrieve an intact revision.
- The PNG receipt is separate from project save status. A shell with the optional attachment callback confirms the queued revision after reconnection. Older shells can report only that it was queued. Check Drive for completion there.
- PSD and AVIF use self-contained workers loaded on demand in the opaque frame. The AVIF worker receives its bundled WASM bytes directly.
- The shared QA runner lives in NorthStar at `apps/home-web/live/minipaint.mjs`. Its `--candidate <absolute-path-to-dist/version>` mode loads only this package locally in the QA browsers. It writes real test files to the QA company Drive, checks revisions and exported images, and moves the generated files to the bin.
