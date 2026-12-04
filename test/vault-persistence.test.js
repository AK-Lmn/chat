import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { modelKeyNotice, saveModelChoice, SESSION_KEYNOTE, STORAGE_BLOCKED_MSG } from '../web/src/model-choice.js';

function makeFakeIdb({ failOpen = false, failPut = false, stores = new Map() } = {}) {
  const req = (run) => {
    const r = { result: undefined, error: null, onsuccess: null, onerror: null };
    queueMicrotask(() => {
      try {
        r.result = run();
        r.onsuccess?.({ target: r });
      } catch (e) {
        r.error = e;
        r.onerror?.({ target: r });
      }
    });
    return r;
  };
  return {
    open(name) {
      const r = { result: undefined, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
      queueMicrotask(() => {
        if (failOpen) {
          r.error = new Error('The operation is insecure.');
          r.onerror?.({ target: r });
          return;
        }
        const existed = stores.has(name);
        if (!existed) stores.set(name, new Map());
        const dbStores = stores.get(name);
        const db = {
          createObjectStore(storeName) {
            if (!dbStores.has(storeName)) dbStores.set(storeName, new Map());
          },
          transaction(storeName) {
            return {
              objectStore() {
                const map = dbStores.get(storeName) || new Map();
                return {
                  get: (k) => req(() => map.get(k)),
                  put: (v, k) => req(() => {
                    if (failPut) throw new Error('QuotaExceededError');
                    map.set(k, v);
                    return k;
                  }),
                  delete: (k) => req(() => { map.delete(k); }),
                  getAllKeys: () => req(() => [...map.keys()]),
                };
              },
            };
          },
        };
        r.result = db;
        if (!existed) r.onupgradeneeded?.({ target: r });
        r.onsuccess?.({ target: r });
      });
      return r;
    },
  };
}

let seq = 0;
const loadApi = async (tag) => import(`../web/src/api.js?vault-test-${++seq}-${tag}`);

const origIdb = globalThis.indexedDB;
afterEach(() => {
  if (origIdb === undefined) delete globalThis.indexedDB;
  else globalThis.indexedDB = origIdb;
});

describe('browser vault persistence', () => {
  test('returns false and keeps key in memory only when indexedDB is missing', async () => {
    delete globalThis.indexedDB;
    const api = await loadApi('missing-1');
    expect(await api.vaultReady).toBe(false);
    expect(api.vaultOk()).toBe(false);
    expect(await api.saveSecret('chat_key_openrouter', 'sk-or-v1-TESTKEY')).toBe(false);
    expect(api.keyFor('openrouter')).toBe('sk-or-v1-TESTKEY');
    expect(api.keyPersisted('openrouter')).toBe(false);

    const reloaded = await loadApi('missing-2');
    expect(await reloaded.vaultReady).toBe(false);
    expect(reloaded.keyFor('openrouter')).toBe('');
  });

  test('returns false when indexedDB.open rejects and loses the key on reload', async () => {
    globalThis.indexedDB = makeFakeIdb({ failOpen: true });
    const api = await loadApi('reject-1');
    expect(await api.vaultReady).toBe(false);
    expect(api.vaultOk()).toBe(false);
    expect(await api.saveSecret('chat_key_anthropic', 'sk-ant-TESTKEY')).toBe(false);
    expect(api.keyFor('anthropic')).toBe('sk-ant-TESTKEY');
    expect(api.keyPersisted('anthropic')).toBe(false);

    const reloaded = await loadApi('reject-2');
    expect(await reloaded.vaultReady).toBe(false);
    expect(reloaded.keyFor('anthropic')).toBe('');
  });

  test('persists encrypted keys across reloads when indexedDB works and preserves master migration', async () => {
    const stores = new Map();
    globalThis.indexedDB = makeFakeIdb({ stores });
    const api = await loadApi('ok-1');
    expect(await api.vaultReady).toBe(true);
    expect(api.vaultOk()).toBe(true);
    expect(await api.saveSecret('chat_key_openrouter', 'sk-or-v1-PERSISTED')).toBe(true);
    expect(api.keyFor('openrouter')).toBe('sk-or-v1-PERSISTED');
    expect(api.keyPersisted('openrouter')).toBe(true);

    // Raw record stored under k:chat_key_openrouter is encrypted, not plain text.
    const rawRec = stores.get('chat_vault').get('v').get('k:chat_key_openrouter');
    expect(rawRec?.iv).toBeTruthy();
    expect(rawRec?.ct).toBeTruthy();

    // Reload module against existing chat_vault DB with master key and decrypt saved keys.
    const reloaded = await loadApi('ok-2');
    expect(await reloaded.vaultReady).toBe(true);
    expect(reloaded.keyFor('openrouter')).toBe('sk-or-v1-PERSISTED');
    expect(reloaded.keyPersisted('openrouter')).toBe(true);

    expect(await reloaded.saveSecret('chat_key_openrouter', '')).toBe(true);
    expect(reloaded.keyFor('openrouter')).toBe('');
    expect(reloaded.keyPersisted('openrouter')).toBe(false);
  });

  test('returns false when an IDB write throws after vaultReady succeeded', async () => {
    const stores = new Map();
    globalThis.indexedDB = makeFakeIdb({ stores, failPut: true });
    // Pre-populate an open DB with a master key so vaultReady succeeds without writing.
    const master = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    stores.set('chat_vault', new Map([['v', new Map([['master', master]])]]));

    const api = await loadApi('put-fail');
    expect(await api.vaultReady).toBe(true);
    expect(await api.saveSecret('chat_key_openai', 'sk-quota-fail')).toBe(false);
    expect(api.keyFor('openai')).toBe('sk-quota-fail');
    expect(api.keyPersisted('openai')).toBe(false);
  });

  test('saveSecret awaits pending vaultReady and lsSet delegates for chat_key_*', async () => {
    globalThis.indexedDB = makeFakeIdb({ failOpen: true });
    const api = await loadApi('race');
    // Intentionally do not await api.vaultReady before calling saveSecret / lsSet.
    const first = api.saveSecret('chat_key_anthropic', 'sk-ant-race');
    const second = api.lsSet('chat_key_openai', 'sk-openai-race');
    expect(await first).toBe(false);
    expect(await second).toBe(false);
    expect(api.keyFor('anthropic')).toBe('sk-ant-race');
    expect(api.keyFor('openai')).toBe('sk-openai-race');
  });
});

describe('ModelDialog persistence UX', () => {
  test('never claims Key saved in this browser when key is only in memory and surfaces warning once', async () => {
    const blocked = modelKeyNotice({ hasKey: true, savedInBrowser: false, keyValue: '', vaultHealthy: false, storageWarned: true });
    expect(blocked.savedLine).toBe('');
    expect(blocked.sessionLine).toContain('Kept for this tab only');
    expect(blocked.footerText).toBe(SESSION_KEYNOTE);
    expect(blocked.footerText).not.toContain('encrypted in this browser');
    expect(blocked.footerColor).toBe('warning');
    expect(blocked.submitLabel).toBe('Use for this tab');

    const healthy = modelKeyNotice({ hasKey: true, savedInBrowser: true, keyValue: '', vaultHealthy: true, storageWarned: false });
    expect(healthy.savedLine).toBe('Key saved in this browser');
    expect(healthy.sessionLine).toBe('');
    expect(healthy.footerText).toContain('Your key is encrypted in this browser');
    expect(healthy.footerColor).toBe('secondary');
    expect(healthy.submitLabel).toBe('Save and use');

    // First failed save keeps dialog open with the warning while still enabling the model for the tab;
    // second attempt closes without a noisy loop.
    const used = [];
    const first = await saveModelChoice({
      draft: { id: 'claude', key: 'anthropic', model: 'claude-sonnet-5-5', free: false },
      key: 'sk-ant-123', model: '', storedKey: '', persisted: false, storageWarned: false,
      saveKey: async () => false, saveModel() {}, onUse: (m) => used.push(m),
    });
    expect(first.close).toBe(false);
    expect(first.storageWarned).toBe(true);
    expect(first.msg).toBe(STORAGE_BLOCKED_MSG);
    expect(used).toHaveLength(1);

    const second = await saveModelChoice({
      draft: { id: 'claude', key: 'anthropic', model: 'claude-sonnet-5-5', free: false },
      key: 'sk-ant-123', model: '', storedKey: '', persisted: false, storageWarned: true,
      saveKey: async () => false, saveModel() {}, onUse: (m) => used.push(m),
    });
    expect(second.close).toBe(true);

    // Working vault saves and closes immediately with no warning.
    const ok = await saveModelChoice({
      draft: { id: 'claude', key: 'anthropic', model: 'claude-sonnet-5-5', free: false },
      key: 'sk-ant-123', model: '', storedKey: '', persisted: true, storageWarned: false,
      saveKey: async () => true, saveModel() {}, onUse: (m) => used.push(m),
    });
    expect(ok).toEqual({ close: true, storageWarned: false, msg: '' });

    const pickersSrc = readFileSync(new URL('../web/src/Pickers.jsx', import.meta.url), 'utf8');
    expect(pickersSrc).toContain('saveModelChoice');
    expect(pickersSrc).toContain('modelKeyNotice');
    expect(pickersSrc).toContain('keyPersisted(draft.key)');
  });

  test('orFinishLogin reports whether the key persisted and App avoids false saved wording', async () => {
    const appSrc = readFileSync(new URL('../web/src/App.jsx', import.meta.url), 'utf8');
    expect(appSrc).toContain('r.saved');

    const origFetch = globalThis.fetch;
    const origLocation = globalThis.location;
    const origHistory = globalThis.history;
    const origSession = globalThis.sessionStorage;
    try {
      const ss = new Map([['chat_or_v', 'verifier'], ['chat_or_task', 'write haiku']]);
      globalThis.sessionStorage = {
        getItem: (k) => ss.get(k) ?? null,
        removeItem: (k) => ss.delete(k),
      };
      globalThis.location = { origin: 'https://chat.test', pathname: '/', search: '?code=abc' };
      globalThis.history = { replaceState() {} };
      globalThis.fetch = async () => Response.json({ key: 'sk-or-v1-OAUTH' });

      delete globalThis.indexedDB;
      const blockedApi = await loadApi('or-blocked');
      expect(await blockedApi.orFinishLogin()).toEqual({ task: 'write haiku', saved: false });
      expect(blockedApi.keyFor('openrouter')).toBe('sk-or-v1-OAUTH');

      ss.set('chat_or_v', 'verifier');
      ss.set('chat_or_task', 'write haiku');
      globalThis.indexedDB = makeFakeIdb();
      const okApi = await loadApi('or-ok');
      expect(await okApi.orFinishLogin()).toEqual({ task: 'write haiku', saved: true });
      expect(okApi.keyFor('openrouter')).toBe('sk-or-v1-OAUTH');
    } finally {
      globalThis.fetch = origFetch;
      globalThis.location = origLocation;
      globalThis.history = origHistory;
      globalThis.sessionStorage = origSession;
    }
  });
});
