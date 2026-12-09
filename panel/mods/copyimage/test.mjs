// Copy images mod: the stock "Copy" entry of a chat image's right-click menu is disabled (vanilla) and, with the mod on, enabled and
// copies the picture as image/png (PNG, JPEG and WebP sources, pixel-checked through the clipboard). Text menus stay stock (Copy is
// disabled without a selection and copies the selected text with one, also when the right-click hits an image). Disable = vanilla
// again + clean. The stock image attachment component is rendered by giving the last chat message a realistic image attachment
// (api.copyimage.test); the account (Matrix) chats of the real client cannot be created on a test server, see the doc.
// Needs a displayed chat with a message: on the LOCAL test server (ctx.onTestServer()) one is posted when the chat is empty; on any
// other server the part is skipped. The menu entry is clicked with a real (trusted) mouse click; the clipboard is read back with a CDP
// permission grant (a copy without any grant was checked by hand, see superdoc/features/mod-copyimage.md "Test procedure").
export default async function (ctx) {
  const T = 'window.__cit';
  const click = async (x, y) => {
    await ctx.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    for (const type of ['mousePressed', 'mouseReleased']) await ctx.cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
  };
  const src = (type, q) => ctx.eval(`(()=>{const cv=document.createElement('canvas');cv.width=64;cv.height=40;const g=cv.getContext('2d');g.fillStyle='#ff0000';g.fillRect(0,0,64,40);g.fillStyle='#0000ff';g.fillRect(32,20,32,20);return cv.toDataURL('${type}', ${q})})()`);
  const readImg = `(async()=>{const items=await navigator.clipboard.read();const types=items.flatMap(i=>i.types),it=items.find(i=>i.types.includes('image/png'));if(!it)return {types};
    const b=await it.getType('image/png'),bm=await createImageBitmap(b),cv=new OffscreenCanvas(bm.width,bm.height),g=cv.getContext('2d');g.drawImage(bm,0,0);
    const px=(x,y)=>[...g.getImageData(x,y,1,1).data];return {types,type:b.type,w:bm.width,h:bm.height,red:px(5,5),blue:px(50,30)}})()`;
  const near = (got, want, tol) => !!got && want.every((v, i) => Math.abs(got[i] - v) <= tol);
  const reset = () => ctx.eval(`navigator.clipboard.writeText('copyimage-test-reset')`);   // a stale image then cannot satisfy a check
  const clickCopy = async () => { const r = await ctx.eval(`${T}.copyRect()`); await click(r.x, r.y); await ctx.sleep(400); };
  const closeMenu = async () => { await ctx.eval(`${T}.closeMenu()`); await ctx.pressEscape(); await ctx.sleep(150); };   // a closed menu stays drawn until a trusted key arrives

  await ctx.pressEscape();   // a menu left open by an earlier test would swallow the next right-click
  await ctx.disable('copyimage');
  ctx.equal(await ctx.eval(`document.querySelectorAll('[data-ts6mod="copyimage"]').length`), 0, 'no mod DOM while off');
  await ctx.eval(`__ts6mod.showOwnChannelChat()`);
  await ctx.waitFor(`__ts6mod.anchors.chat.inputs().length > 0`, 'a chat composer is displayed', 8000);
  const local = await ctx.onTestServer();

  await ctx.enable('copyimage');
  await ctx.eval(`${T} = __ts6mod.mods().get('copyimage').api.copyimage.test`);   // the helpers do not depend on the switch
  await ctx.disable('copyimage');
  if (!await ctx.eval(`!!${T}.messageVm()`)) {
    if (!local) { ctx.skip('image menu', 'no chat message displayed and not on the local test server (nothing is posted elsewhere)'); await ctx.eval(`delete ${T}`); await ctx.assertClean('copyimage'); return; }
    await ctx.eval(`(()=>{const v=__ts6mod.anchors.chat.inputs()[0]; v.msg='copyimage test message'; return v.sendMessageContent()})()`);
    await ctx.waitFor(`!!${T}.messageVm()`, 'the test message shows up in the chat', 8000);
  }
  await ctx.cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  try { await ctx.cdp.send('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'], origin: 'tsui://default' }); } catch (e) { ctx.log('could not grant clipboard permission: ' + e.message); }

  try {
    const png = await src('image/png');
    const shown = await ctx.eval(`${T}.showImage(${JSON.stringify(png)}, 'image/png')`);
    ctx.equal(shown, { w: 64, h: 40 }, 'the stock attachment component renders the image at its natural size');

    /* ---------- 1. vanilla: the entry exists but is disabled ---------- */
    let st = await ctx.eval(`${T}.openMenu('image')`);
    ctx.assert(st.open && st.copy, 'the image menu shows the text-interaction block with Copy: ' + JSON.stringify(st));
    ctx.equal(st.copy.disabled, true, 'mod off: Copy on an image is disabled (stock)');
    await reset(); await clickCopy();
    ctx.equal((await ctx.eval(readImg)).types.includes('image/png'), false, 'mod off: clicking the disabled entry puts no image on the clipboard');
    await closeMenu();

    /* ---------- 2. on: enabled, copies the picture ---------- */
    await ctx.enable('copyimage');
    st = await ctx.eval(`${T}.openMenu('image')`);
    ctx.equal(st.copy && st.copy.disabled, false, 'mod on: Copy on an image is enabled');
    ctx.equal(st.copy && st.copy.text, 'Copy', 'it is the stock entry (same label, no extra entry)');
    await reset(); await clickCopy();
    let got = await ctx.eval(readImg);
    ctx.assert(got.types && got.types.includes('image/png'), 'clipboard offers image/png, got ' + JSON.stringify(got.types));
    ctx.equal([got.w, got.h], [64, 40], 'PNG source: clipboard image has the source dimensions');
    ctx.assert(near(got.red, [255, 0, 0], 2) && near(got.blue, [0, 0, 255], 2), 'PNG source: checked pixels are red / blue, got ' + JSON.stringify([got.red, got.blue]));
    ctx.equal(await ctx.eval(`${T}.menuState().open`), false, 'the menu closes after the click');

    for (const [name, mime, q] of [['JPEG', 'image/jpeg', 1], ['WebP', 'image/webp', 1]]) {
      await ctx.eval(`${T}.showImage(${JSON.stringify(await src(mime, q))}, '${mime}')`);
      st = await ctx.eval(`${T}.openMenu('image')`);
      ctx.equal(st.copy && st.copy.disabled, false, name + ' source: Copy is enabled');
      await reset(); await clickCopy();
      got = await ctx.eval(readImg);
      ctx.assert(got.types && got.types.includes('image/png'), name + ' source: clipboard offers image/png, got ' + JSON.stringify(got.types));
      ctx.equal([got.w, got.h], [64, 40], name + ' source: converted to PNG at the source dimensions');
      ctx.assert(near(got.red, [255, 0, 0], 12) && near(got.blue, [0, 0, 255], 12), name + ' source: checked pixels are red / blue, got ' + JSON.stringify([got.red, got.blue]));
    }

    /* ---------- 3. everything that is not an image stays stock ---------- */
    st = await ctx.eval(`${T}.openMenu('text')`);
    ctx.equal(st.copy && st.copy.disabled, true, 'text menu without a selection: Copy stays disabled');
    await closeMenu();
    const sel = await ctx.eval(`${T}.selectText()`);
    ctx.assert(sel.length > 0, 'a message text could be selected');
    st = await ctx.eval(`${T}.openMenu('text')`);
    ctx.equal(st.copy && st.copy.disabled, false, 'text menu with a selection: Copy is enabled (stock)');
    await reset(); await clickCopy();
    ctx.equal(await ctx.eval(`navigator.clipboard.readText()`), sel, 'text menu: Copy copies the selected text (stock path)');
    ctx.equal((await ctx.eval(readImg)).types.includes('image/png'), false, 'text menu: no image on the clipboard');
    // text selected, then the right-click hits an image: the stock text copy wins
    await ctx.eval(`${T}.selectText()`);
    st = await ctx.eval(`${T}.openMenu('image')`);
    await reset(); await clickCopy();
    ctx.equal(await ctx.eval(`navigator.clipboard.readText()`), sel, 'image menu while text is selected: Copy copies the text (stock)');
    await ctx.eval(`${T}.clearSelection()`); await closeMenu();

    /* ---------- 4. failure: an error toast, nothing on the clipboard ---------- */
    await ctx.eval(`${T}.showImage(${JSON.stringify(png)}, 'image/png')`);
    st = await ctx.eval(`${T}.openMenu('image')`);
    ctx.equal(st.copy && st.copy.disabled, false, 'Copy is enabled before the failure case');
    ctx.equal(await ctx.eval(`${T}.toasts()`), 0, 'no toast so far (a successful copy shows none)');
    await ctx.eval(`${T}.breakImage()`); await reset(); await clickCopy();
    await ctx.waitFor(`${T}.toasts() === 1`, 'an unreadable image shows one error toast');
    ctx.equal((await ctx.eval(readImg)).types.includes('image/png'), false, 'the failed copy left no image on the clipboard');
    await closeMenu();

    /* ---------- 5. disable: vanilla again ---------- */
    await ctx.disable('copyimage');
    st = await ctx.eval(`${T}.openMenu('image')`);
    ctx.equal(st.copy && st.copy.disabled, true, 'mod off again: Copy on an image is disabled');
    await closeMenu();
    // a menu that is open while the mod goes off is put back too
    await ctx.enable('copyimage');
    st = await ctx.eval(`${T}.openMenu('image')`);
    ctx.equal(st.copy && st.copy.disabled, false, 'enabled again: Copy is enabled');
    await ctx.disable('copyimage');
    await ctx.sleep(150);
    ctx.equal((await ctx.eval(`${T}.menuState()`)).copy.disabled, true, 'disabling with the menu open puts the stock state back');
    await closeMenu();
  } finally {
    await ctx.eval(`${T}.hideImage(); ${T}.clearSelection(); ${T}.closeMenu()`).catch(() => {});
    try { await ctx.cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false }); } catch (e) { /* ignore */ }
    await ctx.disable('copyimage');
    await ctx.eval(`delete ${T}`).catch(() => {});
  }
  await ctx.assertClean('copyimage');
}
