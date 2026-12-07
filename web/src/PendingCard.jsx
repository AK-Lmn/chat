import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Text} from '@astryxdesign/core/Text';
import {approvePending} from './connector-commands.js';

// Longest value the card shows; a longer one is cut with an ellipsis so the card stays readable.
const VALUE_MAX = 200;
const shown = (v) => {
  const s = String(v);
  return s.length > VALUE_MAX ? `${s.slice(0, VALUE_MAX - 1)}…` : s;
};

// A write or spend a connector held until the person says yes. Shows what it will do and the arguments it will run with;
// only the Approve button runs it. Values are rendered as text, never as HTML.
export function PendingCard({pending}) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  if (!pending || typeof pending.id !== 'string') return null;
  const args = pending.args && typeof pending.args === 'object' && !Array.isArray(pending.args) ? Object.entries(pending.args) : [];
  const approve = async () => {
    if (busy || done) return;
    setBusy(true);
    const r = await approvePending(pending.id);
    setBusy(false);
    setDone(r);
  };
  return (
    <div role="group" aria-label="Waiting for your approval" style={{border: '1px solid var(--color-border, #8883)', borderRadius: 12, padding: 12, display: 'grid', gap: 8}}>
      <Text>Waiting for your approval: {pending.summary}</Text>
      {args.length > 0 && (
        <dl style={{display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 12px', margin: 0}}>
          {args.map(([k, v]) => (
            <div key={k} style={{display: 'contents'}}>
              <dt><Text>{k}</Text></dt>
              <dd style={{margin: 0, overflowWrap: 'anywhere'}}><Text>{shown(v)}</Text></dd>
            </div>
          ))}
        </dl>
      )}
      {done ? <Text>{done.text}{done.url && <> <a href={done.url} target="_blank" rel="noopener noreferrer">{done.label}</a></>}</Text> : <Button onClick={approve} disabled={busy}>{busy ? 'Approving…' : 'Approve'}</Button>}
    </div>
  );
}
