// The computer in the visitor's own browser tab (github.com/flisk-sh/linux2wasm, served by fleet at /browserpod/): a small Linux on WebAssembly, no key, no cost.
// The task loop runs here on the Worker as always; each computer call is sent down the task's WebSocket to the page,
// which runs it in its pod and sends the result back. Nothing is stored, and a call to the tab is not a subrequest.
import { cleanMode, searchWeb } from './search.js';
import { MAX_TASK, cleanFiles, runTask } from './loop.js';

export const POD_ID = 'browser';
// How long one call may take: the page gives a command 60 seconds, the first call also loads the Linux (about 13 to
// 16 MB), and the first python command on the unkernel engine also installs Python (about 10 MB, a few seconds).
export const CALL_MS = 180_000;

// What the model must know about this computer, added to its instructions.
export const BROWSER_NOTE = `

IMPORTANT, about this computer: it is a small Linux inside the user's own browser tab. It has busybox sh only (ls, cat, sed, awk, grep, tar, gzip, base64, wc).
It has NO internet, NO python3, NO node, NO flisk, NO git, and nothing can be installed (no apt, apk, pip or npm).
So here: never use curl or wget, and never use the "system", "video" or share steps. For a website, send one "site" action (it needs no computer); only when no layout fits, "write" one complete index.html (inline CSS and JS) and "publish" it.
To show an API or a small backend (not a plain page): "write" ONE Cloudflare Worker as a single ES module (no imports from packages; a global fetch handler written as export default { async fetch(request, env) { ... } }, answering an unknown path with status 404 and a list of the real paths; env.KV, env.BUCKET and env.DB are not available unless it says so below) to worker.js, then send {"worker": "worker.js"}. It runs in the user's own tab and they send requests to it from the chat. Keep data in a variable inside the module, never in files. Durable Objects, Queues and AI do not exist there.
For the internet (news, a web page, a feed, prices, a lookup) use the "web" widget: it reads any public address for you. If the task truly needs Python, Node, an installed package or a running app, do not try: reply with "say" and tell the user this needs a cloud computer, which they connect once: sign in with GitHub, then open Computers in the menu.`;

// The unkernel engine (linux2wasm picks it where the browser can): a real Linux kernel with Alpine, and Python 3.
export const PYTHON_NOTE = `

IMPORTANT, about this computer: it is a real Linux (Alpine) inside the user's own browser tab, running as root in /root.
It HAS python3 (Python 3.14, standard library only: math, random, statistics, json, csv, sqlite3, datetime, itertools...); the first command that uses python takes a few seconds longer while it installs. For a calculation, simulation or data task, "write" a .py file and "run" it with python3; keep each run under a minute.
It has NO internet, NO node, NO flisk, NO git, and no pip packages (no numpy, pandas or requests): pip, apk and apt cannot download anything.
So here: never use curl or wget, and never use the "system", "video" or share steps. For a website, send one "site" action (it needs no computer); only when no layout fits, "write" one complete index.html (inline CSS and JS) and "publish" it.
To show an API or a small backend (not a plain page): "write" ONE Cloudflare Worker as a single ES module (no imports from packages; a global fetch handler written as export default { async fetch(request, env) { ... } }, answering an unknown path with status 404 and a list of the real paths; env.KV, env.BUCKET and env.DB are not available unless it says so below) to worker.js, then send {"worker": "worker.js"}. It runs in the user's own tab and they send requests to it from the chat. Keep data in a variable inside the module, never in files. Durable Objects, Queues and AI do not exist there.
For the internet (news, a web page, a feed, prices, a lookup) use the "web" widget: it reads any public address for you. If the task truly needs a pip package, Node, or a running app, do not try: reply with "say" and tell the user this needs a cloud computer, which they connect once: sign in with GitHub, then open Computers in the menu.`;



// The note for the computer the page started: pod is what the page says it got ({ engine, python }).
export const noteFor = (pod) => (pod && typeof pod === 'object' && pod.python === true ? PYTHON_NOTE : BROWSER_NOTE);

// send(event) goes to the page. Returns the computer for runTask plus reply(message) and close() for the socket.
export function browserComputer(send, { callMs = CALL_MS, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let n = 0;
  let closed = false;
  const waiting = new Map();
  const fail = (status, error) => ({ status, data: {}, error });
  const call = (op, args = {}) =>
    new Promise((resolve) => {
      if (closed) return resolve(fail(410, 'the browser tab closed'));
      const id = ++n;
      waiting.set(id, resolve);
      send({ type: 'pod_call', id, op, ...args });
      wait(callMs).then(() => {
        if (waiting.delete(id)) resolve(fail(504, 'the computer in your browser did not answer in time'));
      });
    });
  return {
    computer: {
      // No network: Flisk cannot be installed there, so a system of services is never tried on it.
      offline: true,
      start: () => call('start'),
      run: (_id, command) => call('run', { command: String(command) }),
      write: (_id, path, content) => call('write', { path: String(path), content: String(content) }),
      read: (_id, path) => call('read', { path: String(path) }),
      share: async () => fail(400, 'A computer in your browser cannot give an app a public link. Connect a cloud computer for that.'),
      stop: () => call('stop'),
    },
    // One answer from the page: { id, data } or { id, error }. Unknown and repeated ids are ignored.
    reply(msg) {
      const resolve = waiting.get(msg?.id);
      if (!resolve) return;
      waiting.delete(msg.id);
      const data = msg.data && typeof msg.data === 'object' ? msg.data : {};
      resolve(msg.error ? fail(500, String(msg.error).slice(0, 500)) : { status: 200, data, error: null });
    },
    close() {
      closed = true;
      for (const resolve of waiting.values()) resolve(fail(410, 'the browser tab closed'));
      waiting.clear();
    },
    get closed() {
      return closed;
    },
  };
}

// One task over one socket. The first message is the task ({ task, history, files, ai, genui, fromUi, pod: { engine, python } }); after that the page only sends
// pod_reply messages. gate(body) -> { refuse: { status, ... } } or { model, free, maxSteps, modelName, vision }.
// genui: true asks for interfaces in the answer. fromUi needs nothing here: a task over the socket never gets a GitHub token.
// socket: { send(text), close(), addEventListener('message' | 'close' | 'error', fn) }.
// onResult(result) sees a finished task (for traces), unless the tab closed and cut it short.
export function runOverSocket(socket, { gate, origin, publish, loadSite, publishShop = null, photo, saveImage = null, saveVideo, fetchImpl = fetch, callMs, wait, run = runTask, lookupFacts = null, search = null, webRead = null, uiTools = null, onResult = null }) {
  const send = (e) => {
    try {
      socket.send(JSON.stringify(e));
    } catch {}
  };
  const pod = browserComputer(send, { callMs, wait });
  let started = false;
  let reported;
  let finish;
  const done = new Promise((r) => (finish = r));
  const end = () => {
    pod.close();
    try {
      socket.close(1000);
    } catch {}
    finish();
  };
  socket.addEventListener('close', () => {
    pod.close();
    finish();
  });
  socket.addEventListener('error', () => {
    pod.close();
    finish();
  });
  socket.addEventListener('message', async (m) => {
    let msg;
    try {
      msg = JSON.parse(typeof m.data === 'string' ? m.data : '');
    } catch {
      return;
    }
    if (msg?.type === 'pod_reply') return pod.reply(msg);
    if (msg?.type !== 'task' || started) return;
    started = true;
    let ok;
    try {
      const task = String(msg.task || '').trim();
      const refuse = !task ? { status: 400, error: 'type a task' } : task.length > MAX_TASK ? { status: 400, error: `keep the task under ${MAX_TASK} characters` } : null;
      ok = refuse ? { refuse } : await gate(msg);
      if (ok.refuse) {
        send({ type: 'refused', ...ok.refuse });
        return end();
      }
      // A closed tab cannot run anything: stop asking the model too.
      const model = async (messages) => (pod.closed ? { error: 'the browser tab closed', kind: 'other' } : ok.model(messages));
      const tools = msg.genui === true && uiTools ? await uiTools(task, msg.history, !!ok.free) : [];
      const genui = msg.genui === true ? { free: !!ok.free, ...(tools.length ? { tools } : {}) } : null;
      const r = await run({ mode: cleanMode(msg.mode), search: search ?? ((q) => searchWeb(q, { fetch: fetchImpl })), lookupFacts, webRead, task, genui, history: msg.history, origin, model, maxSteps: ok.maxSteps, computer: pod.computer, fetchImpl, files: cleanFiles(msg.files), vision: ok.vision, modelName: ok.modelName, note: noteFor(msg.pod), publish, publishShop, loadSite, photo, saveImage, saveVideo, emit: send, ...(wait ? { wait } : {}) });
      // Started before 'done': the page may close the socket on it, and the job must still wait for this.
      if (onResult && !pod.closed) reported = Promise.resolve(r).then(onResult).catch(() => {});
      send({ type: 'done', ms: r.ms, error: r.error });
    } catch (e) {
      send({ type: 'error', error: String(e?.message || e).slice(0, 200) });
      send({ type: 'done', error: 'failed' });
    }
    // A free task the free AI never answered is given back (gate's settle).
    try {
      await ok?.settle?.();
    } catch {}
    end();
  });
  return done.then(() => reported);
}
