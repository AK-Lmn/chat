// Loads the interface bundle only when an answer holds a block (docs/adr/0004).
let pending = null;
let failures = 0;

function addStyles(href) {
  if (!href || document.querySelector(`link[href="${href}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.onerror = () => link.remove();
  document.head.appendChild(link);
}

export function loadOpenUI() {
  const files = window.__BOOT__?.openui;
  if (!files?.js) return Promise.reject(new Error('The interface bundle is not available.'));
  addStyles(files.css);  // on every call: a stylesheet that failed is asked for again
  if (pending) return pending;
  // A browser remembers a failed import by address, so a retry asks under a new one.
  pending = import(/* @vite-ignore */ failures ? `${files.js}?retry=${failures}` : files.js).catch((e) => {
    pending = null;
    failures++;
    throw e;
  });
  return pending;
}

// One block on screen. The bundle has its own React, so it gets a new element of its own inside `host`, and props that
// change while it is still loading are the ones it is mounted with.
export function showBlock(host, props, {onReady, onFail, load = loadOpenUI}) {
  let latest = props, handle = null, el = null, gone = false;
  const fail = (e) => {
    el?.remove();
    el = handle = null;
    if (!gone) onFail(e);
  };
  load().then((mod) => {
    if (gone) return;
    el = host.ownerDocument.createElement('div');
    host.appendChild(el);
    handle = mod.mount(el, latest);
    onReady();
  }).catch(fail);
  return {
    update(next) {
      latest = next;
      try { handle?.update(next); } catch (e) { fail(e); }
    },
    destroy() {
      gone = true;
      handle?.unmount();
      el?.remove();
      el = handle = null;
    },
  };
}
