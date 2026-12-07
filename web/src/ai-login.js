// Messages and answers from an AI login are kept in the chat with `own`. This is the rest: what chat's server and other AIs may see.
// `ctx` is the form values of a button turn and goes with its words; saved interface state (`ui`) is never sent.
const sent = (x) => ({role: x.role, content: x.ctx ? x.content + '\n' + x.ctx : x.content});
// `hadFiles` stops chat from publishing on its own after an attachment (#930). It goes to chat's server only.
export const serverMsgs = (msgs) => msgs.filter((x) => !x.own).map((x) => ({...sent(x), ...(x.hadFiles ? {hadFiles: true} : {})}));
// What a login is asked: the chat so far and the new message, with the interface instructions added here in the page.
export const loginMessages = (msgs, task, instructions = '') => [...msgs.slice(-20).map(sent), {role: 'user', content: task + instructions}];

// What chat cannot do with a login, because it would send the message to chat's server or another AI (docs/adr/0003).
export const LOGIN_NO = {
  voice: 'Voice talk, voice typing and read aloud use chat\'s servers, so they are off with your AI login. Choose another AI to use them.',
  retry: 'That message came from your AI login. Choose the login again to send it again.',
};

// A login that was chosen before but is not in the list now (inference is down, or signed out). It stays chosen and refuses, so a
// private message never goes to the free AI instead.
const GONE = 'Your AI login is not available right now. Reload the page, or choose another AI.';
export const loginGone = (id) => (String(id).startsWith('login:') ? {id, name: 'Your AI login', provider: '', providerName: 'AI', description: '', free: false, runner: 'gone', setup: GONE, gone: GONE} : null);

// Asks a model from an AI login (docs/adr/0003). The row's `runner` is a page on inference's origin: it goes in a hidden iframe, gets
// the messages and sends the answer back in pieces. Nothing goes to chat's server, and nothing about the login reaches this page.
// Same shape as runTask: onEv gets chat's events, {status: 200} at the end, an AbortError when the person presses Stop.
export function runWithLogin(model, messages, onEv, signal, {doc = document, win = window, startMs = 15000} = {}) {
  return new Promise((resolve, reject) => {
    const stopped = () => new DOMException('Stopped', 'AbortError');
    if (signal.aborted) { reject(stopped()); return; }
    const origin = new URL(model.runner).origin;
    const frame = doc.createElement('iframe');
    let started = false;
    const clean = () => {
      clearInterval(poll); clearTimeout(late);
      win.removeEventListener('message', on); signal.removeEventListener('abort', abort);
      frame.remove(); // also stops the answer, if one is being written
    };
    const finish = (error) => { clean(); if (error) onEv({type: 'error', error, kind: 'other'}); resolve({status: 200}); };
    const abort = () => { clean(); reject(stopped()); };
    const post = (m) => { try { frame.contentWindow.postMessage(m, origin); } catch (e) { /* not loaded yet */ } };
    const on = (e) => {
      const d = e.data || {};
      if (e.origin !== origin || e.source !== frame.contentWindow || d.from !== 'flisk-ai-login') return;
      if (d.ev === 'ready' && !started) {
        started = true; clearInterval(poll); clearTimeout(late);
        post({cmd: 'generate', id: 'a', login: model.login, model: model.model, messages});
      } else if (d.ev === 'delta') onEv({type: 'delta', text: String(d.text)});
      else if (d.ev === 'done') finish();
      else if (d.ev === 'error') finish(String(d.error).slice(0, 300));
    };
    const poll = setInterval(() => post({cmd: 'status'}), 300);
    const late = setTimeout(() => finish('The AI login did not start. Try again.'), startMs);
    signal.addEventListener('abort', abort);
    win.addEventListener('message', on);
    frame.hidden = true; frame.title = 'AI login';
    // Chrome asks the person once before a page may reach a program on their computer; a framed page also needs this.
    frame.setAttribute('allow', 'loopback-network; local-network-access');
    frame.src = model.runner;
    doc.body.appendChild(frame);
  });
}
