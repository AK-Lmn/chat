// Keep the message box ready to type. One focus on mount was not enough: the editor can mount after the effect runs,
// the shared bar or a late render can take focus, and a tab opened in the background never gets it.
const EDITOR = '.astryx-chat-composer-input [contenteditable], .astryx-chat-composer-input textarea';

export const editor = (doc = document) => doc.querySelector(EDITOR);

export const typing = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

// A key that would insert text, with no shortcut modifier held.
export const printable = (e) => e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;

export function keepComposerFocused(handle, {touch = false, win = window} = {}) {
  const doc = win.document;
  const inLayer = (a) => !!a?.closest?.('dialog,[role=dialog],[role=menu],[role=listbox]');
  let acted = false; // true once the visitor has pressed a key or the pointer: from then on, where they are is their choice
  const onAct = () => { acted = true; };
  const grab = () => {
    if (touch) return;
    const el = editor(doc);
    const a = doc.activeElement;
    // Typing elsewhere, inside an open menu or dialog, or on a control they moved to: leave them there.
    if (a !== el && (typing(a) || inLayer(a) || (acted && a && a !== doc.body))) return;
    if (handle()?.focus) handle().focus(); else if (el) el.focus();
    if (doc.activeElement !== el && el) el.focus();
  };
  const timers = [0, 50, 150, 400, 1000, 2500].map((ms) => win.setTimeout(grab, ms));
  const onKey = (e) => {
    onAct();
    if (touch || !printable(e) || e.defaultPrevented) return;
    const a = doc.activeElement;
    if (typing(a) || inLayer(a)) return;
    if (e.key === ' ' && a && a !== doc.body) return; // Space presses the focused control
    const el = editor(doc);
    if (el) el.focus(); // the key then types into the box
  };
  win.addEventListener('focus', grab);
  win.addEventListener('pageshow', grab);
  doc.addEventListener('visibilitychange', grab);
  doc.addEventListener('keydown', onKey, true);
  doc.addEventListener('pointerdown', onAct, true);
  return () => {
    doc.removeEventListener('pointerdown', onAct, true);
    timers.forEach((t) => win.clearTimeout(t));
    win.removeEventListener('focus', grab);
    win.removeEventListener('pageshow', grab);
    doc.removeEventListener('visibilitychange', grab);
    doc.removeEventListener('keydown', onKey, true);
  };
}
