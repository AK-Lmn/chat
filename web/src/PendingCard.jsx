import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Text} from '@astryxdesign/core/Text';
import {approvePending} from './connector-commands.js';

// A write or spend a connector held until the person says yes. Shows what it will do; only the Approve button runs it.
export function PendingCard({pending}) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  if (!pending || typeof pending.id !== 'string') return null;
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
      {done ? <Text>{done.text}</Text> : <Button onClick={approve} disabled={busy}>{busy ? 'Approving…' : 'Approve'}</Button>}
    </div>
  );
}
