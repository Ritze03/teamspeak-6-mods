# Mod `copyimage`: copy chat images to the clipboard

Switch on the mod's card (Settings -> Mods, "Copy images"), **default off**, no settings. With it on, right-click an image in a chat
message: the stock **Copy** entry of that menu is enabled, and clicking it puts the picture itself (bitmap, `image/png`) on the system
clipboard, so it pastes into other apps and image editors. Not a URL, not text, not a file path. No second entry is added; the stock one
is the one that works. Code: `panel/mods/copyimage/index.js` (registration only), `panel/core/x-copyimage.js` (all TeamSpeak names,
`api.copyimage`, test helpers), test `panel/mods/copyimage/test.mjs`. Framework background: [ts6-mod-api.md](ts6-mod-api.md).

## Why Copy is gray (cause)

Every right-click menu of a chat message (own and received, inline text, attachments, search results) is built by the message
component's context-menu handler and shown by the one shared context-menu container (see
[ts6-ui-extension-points.md](ts6-ui-extension-points.md)). Its data is `{allowTextInteraction: true, textInteractionElement: <the
clicked element>, textInteractionSelectAllHandler, buttons, sections}`. `allowTextInteraction` makes the menu render a **read-only text
interaction block** on top (component `ts-text-interaction-dialog`: Copy, Select All; Cut and Paste are hidden when read-only). There:

- Copy is enabled by the computed `hasCopy = hasSelection || (readonly && window.getSelection().toString().length > 0)`, and
- the click handler `copyClicked` copies the **current text selection** (`copy` command), and does nothing when `hasCopy` is false.

A picture has no text, so on an image nothing is selected, `hasCopy` is false and the entry is drawn disabled. It is not a missing
permission or a broken click: the stock menu simply has no image path at all. (The image menu has no other entries either: the
`buttons` row is empty for a single non-selected message.)

## Mechanism

`api.copyimage.hook({onError})` (called by the mod's `enable`):

1. `$watch('data')` on the shared context-menu container fires whenever any menu opens. Only data with `allowTextInteraction` whose
   `textInteractionElement` resolves to an image is handled; everything else returns at once (the menu stays 100 % stock).
2. The image is resolved from the clicked element (`imageOf` in `x-copyimage.js`): the displayed picture of a file attachment
   (`.ts-chat-message-attachment-image img.display`; inline attachments of TS3 server chats and file shares of account chats render the
   same box, which also holds a blurred backing image, so a click on either maps to the displayed one) or an `<img>` inside the parsed
   message text (`.ts-parsed-text-content`, Markdown images) that is not an emoji. Detection is by DOM structure, not by label, so it
   works in every client language.
3. The menu's dialog component is created on the next render(s), so the hook polls briefly (25 ms steps, 1 s at most, timers tracked)
   for the dialog whose `data.element` is that image, then patches **that one instance**: an own getter `hasCopy -> true` (shadowing
   the computed) and an own `copyClicked`, then `$forceUpdate()`. The instance dies with the menu; nothing global is changed.
4. The patched `copyClicked`: if text is selected it calls the original (stock text copy, see Limits), otherwise it starts
   `navigator.clipboard.write([new ClipboardItem({'image/png': <Promise<Blob>>})])` **synchronously inside the click** and closes the
   menu. The PNG is produced while the write is pending, so the user activation of the click is not lost to the async work.
5. Pixels: the displayed `<img>` is drawn at its natural size onto an `OffscreenCanvas` and `convertToBlob({type: 'image/png'})`.
   Chromium's clipboard accepts only PNG, so JPEG, WebP and GIF (the frame the page shows, i.e. the first one) are converted this way;
   alpha is kept.
6. Failure (image not loaded, canvas tainted, clipboard refused): `api.toast('Copy image', 'The image could not be copied: <why>')`.
   Success shows no toast, like the stock text copy.

Disable (`track('copyimage')` ledger entry): the watcher and timers are removed and every patched dialog that is still alive (a menu
open while the mod goes off) gets its original `copyClicked` back and its own `hasCopy` removed, so it is drawn disabled again.

### Why this route

- **Patch the stock entry instead of adding one.** The user asked for the existing entry to work; adding an entry next to a gray one
  would leave a dead item. The dialog is not part of the context-menu data (`buttons` / `sections` hold only normal items), so the
  menu-hook route used by `api.contextMenu.*` cannot reach it; an instance patch can, and it is as local as it gets.
- **Canvas of the displayed `<img>`, not `fetch`.** In the client's page `fetch()` of `https:`, `data:` and the client's own scheme is
  unreliable or blocked (see "Page constraints (CSP)" in [ts6-mod-api.md](ts6-mod-api.md)), while the `<img>` has already loaded the
  picture. Measured in the installed client: an `https:` image drawn onto a canvas does **not** taint it (`toDataURL` works) although
  `fetch` of the same URL fails. `data:` images are never tainted. So the displayed element is the one route that works for every
  source the chat uses, with no network request and no CDP binding.
- **The displayed image is already the original.** Attachments render `<img src=url>` with the full file (the thumbnail URL is only a
  placeholder for the lightbox), so there is no larger version to prefer. The client appends `ts-frame=1` to image URLs while its
  window is unfocused (a paused first frame of animated images); the mod copies whatever the page shows and does not refetch.
- **A promise inside `ClipboardItem`** keeps the write call inside the click handler, which is what Chromium wants for user
  activation, while decoding and encoding run asynchronously.
- **No fallback to text.** If the image cannot be written the user gets the toast, never a URL or a path on the clipboard.

## What is covered

| Place | Covered | Notes |
|---|---|---|
| Inline image attachment in a message (TS3 server chats: an image link becomes an `inline-file` attachment) | yes | exercised with the stock component |
| Image file share in an account (Matrix) chat (`ts-chat-attachment-myts-file`) | by construction | same `.ts-chat-message-attachment-image` box and the same message menu; **not exercised**, the test server has no account chats |
| Markdown image inside message text | by construction | same menu; not exercised (TS3 server chats do not render Markdown images) |
| Enlarged (lightbox) view | n/a | right-click there opens no menu at all (checked), so there is nothing to enable |
| Avatars, emoji, icons | no | not message images; their menus (if any) are untouched |
| Text messages, links, other files | untouched | Copy stays gray without a selection, copies the selected text with one |

Image sources: `data:` PNG, JPEG, WebP and GIF (all copied as PNG, dimensions and pixels checked) and an `https:` image (800x600 PNG)
were copied end to end. Other schemes the client uses for downloaded account-chat files (its own file-cache URLs) were not available
to test; they take the same canvas route, and if one of them taints the canvas the user gets the error toast ("the image comes from
another origin and cannot be read") instead of a wrong clipboard.

## Limits and notes

- **Text selected while right-clicking an image:** Copy then copies the selected text (stock behaviour wins; the stock entry cannot
  know which of the two the user meant, and breaking text copy is worse than needing one more click). Clear the selection first.
- Very large images (beyond the browser's canvas limits) fail with the error toast.
- Animated images copy one frame; clipboards hold no animation anyway.
- The stock dialog reads the clipboard when it opens (for Paste); that is stock and unchanged.
- Anchors: `copyimage.menu` (health-checked) and `copyimage.dialog` (optional, resolves only while a chat menu is open) in
  `x-copyimage.js`. If a client update renames the dialog component or `hasCopy` / `copyClicked`, the mod falls back to doing nothing
  (Copy stays stock-gray) and `anchors.check()` names the anchor.

## Test procedure

Automatic: `node tools/test/run-all.mjs --cdp-port <cdp> --control-port <ctl> --only copyimage` against an isolated client connected to
the local test server, in a headless Sway (see [test-rig.md](test-rig.md)). `panel/mods/copyimage/test.mjs`:

1. Renders the **stock** attachment component for an image by giving the last chat message a realistic `inline-file` attachment
   (`api.copyimage.test.showImage`), then right-clicks the real `<img>`.
2. Mod off: the menu shows Copy **disabled**; clicking it puts nothing on the clipboard.
3. Mod on: Copy is enabled (same label, no extra entry); a **trusted** mouse click on it; the clipboard (read back with a CDP permission
   grant) offers `image/png` that decodes to 64x40 with a red pixel at (5,5) and a blue one at (50,30). The same for a JPEG and a WebP source
   (tolerance for lossy codecs). The menu closes.
4. Text menu without a selection: Copy disabled. With a selection: enabled, copies exactly that text and no image. A right-click on an
   image while text is selected: copies the text.
5. Failure: the image is made unreadable after the menu opened; the click shows one error toast and leaves no image on the clipboard.
6. Disable: Copy disabled again; disabling while a menu is open puts that menu back too; `assertClean`.

Outside the test (done once by hand): a copy **without any CDP permission grant** (the user's client has none) with trusted right-click
and click, then the X11 and Wayland clipboard of the headless session read from outside the page
(`DISPLAY=<sway display> xclip -selection clipboard -t TARGETS -o` listed `image/png`; `-t image/png -o` gave a PNG of the source size
with the expected pixels; `WAYLAND_DISPLAY=<sway wayland> wl-paste -l` listed `image/png` too).

Known gaps of the test: no account (Matrix) chat on the test server, so a real downloaded file share was not produced; the stock
component is driven with a realistic attachment instead (its DOM and context menu code are the real ones). The test must close menus
with a trusted Escape (a menu closed by data reset stays drawn and swallows the next right-click); the test does.

## Why a separate mod

Every feature has its own switch and defaults to off ("everything off = vanilla"). Copying images is a behaviour change of a stock
menu entry, so it is its own mod and not part of `files` (upload compression) or `chat` (message splitting).
