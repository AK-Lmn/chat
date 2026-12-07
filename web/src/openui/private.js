// A program that reads the person's own data (docs/adr/0004). It is model text, so it must not be able to send what it
// reads anywhere: nothing is read before Allow, it can call no public tool, its links are only those a private read
// returned, it names the tools of one private connector only, and its buttons send only words written in the program itself,
// after the person has seen them and pressed again.
import {CONNECTOR_TOOLS} from '../../../src/ui-tools.generated.js';
import {TOOL_NAMES, isPrivateTool} from './tools.js';

const PRIVATE = TOOL_NAMES.filter(isPrivateTool).map((name) => [name, new RegExp(`(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9_])`)]);

// Every private tool written anywhere in a program. A name put together while it runs is not in this list and is refused.
export const privateNamesIn = (program) => PRIVATE.filter(([, written]) => written.test(program || '')).map(([name]) => name);

// Where the answers of connectors link to.
const HOSTS = /^(?:github\.com|linear\.app|drive\.google\.com|docs\.google\.com|(?:www\.)?notion\.so|(?:[a-z0-9-]+\.)?slack\.com|(?:[a-z0-9-]+\.)?thorcommerce\.io)$/;

function address(value) {
  try {
    const u = new URL(String(value));
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && HOSTS.test(u.hostname) ? u.href : '';
  } catch {
    return '';
  }
}

const LINK_FIELD = /(?:url|link|href|web|map)s?$/i;

export const describeTool = (name) => `${CONNECTOR_TOOLS[name].label}: ${CONNECTOR_TOOLS[name].title}`;

// A private message as it is shown and as it is sent: characters nobody can see, and runs of spaces, would let two
// messages that look the same tell the model different things.
export const visibleWords = (text) => String(text || '').replace(/(?!\n)[\p{Default_Ignorable_Code_Point}\p{Cc}]/gu, (c) => (/\s/.test(c) ? ' ' : '')).replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 4000);

export const MIXED = 'one interface can read only one of them, so that one’s data cannot be passed into another';

// One per drawn block. Once a program has named a private tool the block stays private, whatever the program becomes: the
// data it read is still in its state.
export function createGate() {
  const seen = new Set(), allowed = new Set(), links = new Set();
  let waiting = [];
  // The private connectors named, when there is more than one. All tools of one connector (github_…) count once.
  const mixed = () => {
    const by = new Map([...seen].map((name) => [CONNECTOR_TOOLS[name].connector, CONNECTOR_TOOLS[name].label]));
    return by.size > 1 ? [...by.values()] : [];
  };
  // Only address fields: a link typed into a message or a description is somebody's words, not the service's link.
  const learn = (value, key = '', depth = 0) => {
    if (typeof value === 'string') {
      if (!LINK_FIELD.test(key)) return;
      const href = address(value);
      if (href) links.add(href);
    } else if (value && typeof value === 'object' && depth < 10) Object.entries(value).forEach(([k, v]) => learn(v, Array.isArray(value) ? key : k, depth + 1));
  };
  return {
    see: (program) => privateNamesIn(program).forEach((name) => seen.add(name)),
    isPrivate: () => seen.size > 0,
    hasRead: () => allowed.size > 0,
    mixed,
    pending: () => (mixed().length ? [] : [...seen].filter((name) => !allowed.has(name))),
    allow() {
      if (mixed().length) return;
      seen.forEach((name) => allowed.add(name));
      waiting = waiting.filter(({name, go}) => !(allowed.has(name) && (go(), true)));
    },
    wait(name) {
      if (mixed().length) return Promise.reject(new Error(`This interface names ${mixed().join(' and ')}: ${MIXED}.`));
      if (!seen.has(name)) return Promise.reject(new Error('Write the tool name out in full.'));
      return allowed.has(name) ? Promise.resolve() : new Promise((go) => { waiting.push({name, go}); });
    },
    learn: (value) => learn(value),
    linkOk: (value) => links.has(address(value)),
    // Words that stand as a string in the program were written before anything was read, so they carry none of it.
    messageOk: (message, program) => !!message && [JSON.stringify(message), `'${message}'`].some((s) => String(program).includes(s)),
  };
}

// The tools of one block: `all` behind the gate.
export function blockTools(all, gate) {
  return Object.fromEntries(Object.entries(all).map(([name, call]) => [name, async (args) => {
    if (isPrivateTool(name)) {
      await gate.wait(name);
      const result = await call(args);
      gate.learn(result);
      return result;
    }
    if (gate.isPrivate()) throw new Error('This interface reads your own data, so it cannot call other services.');
    return call(args);
  }]));
}
