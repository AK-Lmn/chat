import { keyFor, keyPersisted, lsSet, saveSecret } from './api.js';

export const KEYNOTE = 'Your key is encrypted in this browser and sent only with your own requests. We never store it on our server.';
export const SESSION_KEYNOTE = 'This browser blocked storage, so your key is kept only for this tab and sent only with your own requests.';
export const STORAGE_BLOCKED_MSG = 'This browser cannot keep your key (storage is blocked). It works until you reload this tab.';

export function modelKeyNotice({ hasKey, savedInBrowser, keyValue, vaultHealthy, storageWarned }) {
  const sessionOnly = !vaultHealthy || storageWarned;
  return {
    savedLine: savedInBrowser && !keyValue ? 'Key saved in this browser' : '',
    sessionLine: hasKey && !savedInBrowser ? 'Kept for this tab only (not saved in this browser)' : '',
    footerText: sessionOnly ? SESSION_KEYNOTE : KEYNOTE,
    footerColor: sessionOnly ? 'warning' : 'secondary',
    submitLabel: storageWarned ? 'Use for this tab' : 'Save and use',
  };
}

export async function saveModelChoice({
  draft,
  key,
  model,
  storedKey = keyFor(draft.key),
  persisted = keyPersisted(draft.key),
  storageWarned = false,
  saveKey = (k, v) => saveSecret(k, v),
  saveModel = (k, v) => lsSet(k, v),
  onUse,
}) {
  if (draft.free || draft.runner) {
    onUse(draft);
    return { close: true, storageWarned, msg: '' };
  }
  const trimmed = key.trim();
  const k = trimmed || storedKey;
  if (!k) return { close: false, storageWarned, msg: 'Paste your API key first.' };
  const m = draft.model || model.trim();
  if (!m) {
    return {
      close: false,
      storageWarned,
      msg: draft.key === 'openrouter' ? 'Pick a model from the list, or type its name.' : 'Type the model name first.',
    };
  }
  if (!draft.model) saveModel('chat_model_' + draft.key, m);
  const saved = trimmed ? await saveKey('chat_key_' + draft.key, trimmed) : persisted;
  onUse({ ...draft, model: draft.model || m });
  if (!saved && !storageWarned) {
    return { close: false, storageWarned: true, msg: STORAGE_BLOCKED_MSG };
  }
  return { close: true, storageWarned, msg: '' };
}
