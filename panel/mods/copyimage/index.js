/* Copy images mod: the stock "Copy" entry of a chat image's right-click menu is grayed out; this enables it and makes it copy the
 * picture itself (PNG) to the clipboard. No settings. Docs: superdoc/features/mod-copyimage.md. */
ts6mod.register({
  id: 'copyimage',
  title: 'Copy images',
  group: 'Chat & files', order: 3,
  icon: 'M8 8h12v12H8z M16 8V4H4v12h4',
  summary: 'Right-click an image in a chat and Copy puts the picture itself on the clipboard.',
  description: 'Enables the grayed-out Copy entry in the right-click menu of chat images. It copies the image as a picture (PNG), so it can be pasted into other apps. Text copying and all other menus stay as they are. Off = vanilla.',
  enable(api) {
    api.copyimage.hook({ onError: msg => api.toast('Copy image', 'The image could not be copied: ' + msg) });
  },
});
