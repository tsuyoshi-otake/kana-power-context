// Keep the original direct-writing link working after moving A4 to its own page.
function openLegacyPad() {
  if (location.hash === '#write') location.replace('a4.html#write');
}
openLegacyPad();
window.addEventListener('hashchange', openLegacyPad);
