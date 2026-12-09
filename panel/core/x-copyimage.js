/* Core extension of the "copyimage" mod (panel/mods/copyimage/): every TeamSpeak name the mod needs, exposed as api.copyimage.
 * Docs: superdoc/features/mod-copyimage.md (cause, mechanism, why).
 * Cause in one line: the right-click menu of a chat message carries a read-only "text interaction" block (Copy / Select all)
 * whose Copy is enabled only while text is selected; an image has no text, so Copy is grayed out. This file enables that stock
 * entry on chat images and makes its click copy the picture. Nothing runs until a mod calls hook(); everything is undone by it. */
(function (boot) {
  'use strict';
  const A = boot.anchors, core = boot.core;

  /* ---------- anchors ---------- */
  const DLG = 'ts-text-interaction-dialog';
  const walk = (v, pred) => { if (pred(v)) return v; for (const c of v.$children || []) { const r = walk(c, pred); if (r) return r; } return null; };
  const dialogOf = el => walk(A.get('dom.contextMenu'), v => v.$options.name === DLG && v.data && v.data.element === el);
  A.def('copyimage.menu', 'context menu container: reactive data with allowTextInteraction + textInteractionElement (chat message menus), $watch', () => { const cm = A.get('dom.contextMenu'); return typeof cm.$watch === 'function' && cm; });
  A.def('copyimage.dialog', 'read-only text-interaction block of a chat menu (ts-text-interaction-dialog: computed hasCopy, method copyClicked, data.element); only while such a menu is open', () => { const cm = A.get('dom.contextMenu'), el = cm.data && cm.data.textInteractionElement; const d = el && dialogOf(el); return d && typeof d.copyClicked === 'function' && 'hasCopy' in d && d; }, true);

  /* the image a chat-menu target stands for: the displayed picture of a file attachment (inline attachment and account-chat file
   * share use the same box, which also holds a blurred "backing"), or an image inside the parsed message text (not an emoji) */
  const IMG_BOX = '.ts-chat-message-attachment-image', TEXT = '.ts-parsed-text-content';
  function imageOf(el) {
    if (!el || !el.closest) return null;
    const box = el.closest(IMG_BOX); if (box) return box.querySelector('img.display');
    if (el.localName === 'img' && el.closest(TEXT) && !el.closest('[class*="emoji"]')) return el;
    return null;
  }
  const hasSelectedText = () => String(window.getSelection && window.getSelection()).length > 0;

  /* ---------- pixels -> PNG ---------- */
  /* The displayed <img> is the original the client already loaded (attachments use the full file; the thumbnail is only a lightbox
   * placeholder). Drawing it onto a canvas works for data:, blob:, the client's own scheme and https images (verified: not tainted
   * in this client). Chromium's clipboard takes only PNG, so JPEG/WebP/GIF (current = first frame) are re-encoded here. */
  async function toPng(img) {
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!img.complete || !w || !h) throw new Error('the image is not loaded (yet)');
    const cv = new OffscreenCanvas(w, h);
    cv.getContext('2d').drawImage(img, 0, 0);
    try { return await cv.convertToBlob({ type: 'image/png' }); }
    catch (e) { throw new Error(e && e.name === 'SecurityError' ? 'the image comes from another origin and cannot be read' : (e && e.message) || 'encoding failed'); }
  }

  /* ---------- the hook ---------- */
  core.coreApi('copyimage', (api, track) => ({
    /* hook({onError(message)}): enable the stock Copy entry on chat images; its click puts the image (image/png) on the clipboard.
     * Menus of anything else, and image menus while text is selected, stay exactly stock. */
    hook({ onError } = {}) {
      const cm = A.get('copyimage.menu'), patched = new Map(), timers = new Set();   // dialog vm -> undo
      const fail = e => { try { onError && onError(String(e && e.message || e)); } catch (x) { /* ignore */ } };

      function patch(dlg, img) {
        if (patched.has(dlg)) return;
        const orig = dlg.copyClicked;
        const had = Object.prototype.hasOwnProperty.call(dlg, 'hasCopy');
        Object.defineProperty(dlg, 'hasCopy', { configurable: true, get: () => true });   // the computed reads the text selection; a picture has none
        dlg.copyClicked = function (ev) {
          if (hasSelectedText()) return orig(ev);   // text is selected: stock copy of the text
          // the write call must run inside the click (user activation); the PNG is handed over as a promise and encoded meanwhile
          const png = toPng(img);
          try { navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]).catch(fail); }
          catch (e) { png.catch(() => {}); fail(e); }
          dlg.$emit('close');
        };
        dlg.$forceUpdate();
        patched.set(dlg, () => { dlg.copyClicked = orig; if (!had) delete dlg.hasCopy; try { dlg.$forceUpdate(); } catch (e) { /* vm gone */ } });
      }

      const unwatch = cm.$watch('data', d => {
        if (!d || !d.allowTextInteraction) return;
        const el = d.textInteractionElement, img = imageOf(el); if (!img) return;
        // the menu's own components are created on the next render(s): wait for the dialog that belongs to this element
        let n = 0;
        const t = () => {
          timers.delete(h);
          let dlg = null; try { dlg = dialogOf(el); } catch (e) { /* container gone */ }
          if (dlg) return patch(dlg, img);
          if (++n < 40) { h = setTimeout(t, 25); timers.add(h); }
        };
        let h = setTimeout(t, 0); timers.add(h);
      });
      return track('copyimage', () => { unwatch(); timers.forEach(clearTimeout); timers.clear(); [...patched.values()].forEach(u => u()); patched.clear(); });
    },

    /* ----- test helpers (the test must not name TS classes): a stock image message and its stock menu ----- */
    test: {
      messageVm() {   // the stock message component of the last chat message in the displayed chat
        const el = [...document.querySelectorAll('.ts-chat-room-event-detailed')].pop(); if (!el || !el.__vue__) return null;
        return walk(el.__vue__, v => v.$options.name === 'ts-chat-room-event-message-detailed');
      },
      async showImage(url, contentType) {   // render the stock attachment component for an image message -> {w,h} of the displayed <img>
        const vm = this.messageVm(); if (!vm) throw new Error('no chat message displayed');
        Object.defineProperty(vm, 'parsedAttachments', { configurable: true, get: () => [{ kind: 'inline-file', spoilerAssociatedNode: null, url, thumbnailUrl: url, contentType: contentType || 'image/png', contentSize: 1000 }] });
        vm.$forceUpdate();
        for (let i = 0; i < 40; i++) { const m = vm.$el.querySelector(IMG_BOX + ' img.display'); if (m && m.src === url && m.complete && m.naturalWidth) return { w: m.naturalWidth, h: m.naturalHeight }; await A.wait(100); }
        throw new Error('the image did not render');
      },
      hideImage() { const vm = this.messageVm(); if (vm) { delete vm.parsedAttachments; vm.$forceUpdate(); } },
      target(kind) { const vm = this.messageVm(); return kind === 'image' ? vm.$el.querySelector(IMG_BOX + ' img.display') : vm.$el.querySelector(TEXT); },
      async openMenu(kind) {   // right-click the image / the message text; -> {open, copy: {text, disabled} | null}
        const cm = A.get('dom.contextMenu'), el = this.target(kind); if (!el) throw new Error('no ' + kind + ' in the message');
        cm.data = null; await A.wait(50);
        el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 200, button: 2, buttons: 2 }));
        for (let i = 0; i < 30 && !(cm.data && cm.data.allowTextInteraction && dialogOf(cm.data.textInteractionElement)); i++) await A.wait(100);
        await A.wait(200);   // let the hook patch and re-render
        return this.menuState();
      },
      menuState() {
        const cm = A.get('dom.contextMenu'), el = cm.data && cm.data.textInteractionElement, d = el && dialogOf(el); if (!d) return { open: false, copy: null };
        const li = d.$el.querySelector('li.tsv-item');
        return { open: true, copy: li ? { text: li.textContent.trim(), disabled: li.classList.contains('disabled') } : null };
      },
      copyRect() { const cm = A.get('dom.contextMenu'), d = dialogOf(cm.data.textInteractionElement), b = d.$el.querySelector('li.tsv-item').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; },
      closeMenu() { A.get('dom.contextMenu').data = null; },
      breakImage() { this.target('image').src = 'data:image/png;base64,AAAA'; },   // the picture can no longer be read (error path)
      toasts: () => A.get('app.controller').notificationCenter.findNotificationsByTagPrefix('ts6mod:copyimage').length,
      selectText() {   // select the first few words of the message text -> the selected string
        const t = this.target('text'), w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT); let n = w.nextNode(); while (n && !n.data.trim()) n = w.nextNode();
        if (!n) return '';
        const r = document.createRange(); r.setStart(n, 0); r.setEnd(n, Math.min(n.data.length, 9)); const s = window.getSelection(); s.removeAllRanges(); s.addRange(r); return s.toString();
      },
      clearSelection() { window.getSelection().removeAllRanges(); },
    },
  }));
})(window.__ts6modBoot);
