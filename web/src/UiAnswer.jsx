import {useEffect, useRef, useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Markdown} from '@astryxdesign/core/Markdown';
import {splitUi, uiToText} from '../../src/openui-text.js';
import {showBlock} from './openui-loader.js';
import {cleanState} from './chat-store.js';

// One program, drawn by the lazy bundle. Until it is there, or if it cannot be loaded, its words are shown.
function UiBlock({index, code, previous, streaming, state, tools, onSend, onState, onErrors}) {
  const host = useRef(null);
  const shown = useRef(null);
  const [status, setStatus] = useState('loading');
  const [attempt, setAttempt] = useState(0);
  const calls = useRef(null);
  calls.current = {index, onSend, onState, onErrors};
  // The same three functions for the life of the block, so a new callback from the page does not redraw the interface.
  const [fixed] = useState(() => ({
    onSend: (message) => calls.current.onSend?.(message),
    onState: (next) => calls.current.onState?.(calls.current.index, cleanState(next)),
    onErrors: (errors) => calls.current.onErrors?.(calls.current.index, errors),
  }));
  const props = {code, previous, streaming, state, tools, ...fixed};
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    setStatus('loading');
    shown.current = showBlock(host.current, latest.current, {onReady: () => setStatus('ready'), onFail: () => setStatus('failed')});
    return () => shown.current.destroy();
  }, [attempt]);
  useEffect(() => { shown.current?.update(latest.current); }, [code, previous, streaming, state, tools]);

  return (
    <div className="ui-block">
      <div ref={host} className="ui-host" dir="auto" />
      {status !== 'ready' && <div className="ui-words" dir="auto">{uiToText(code)}</div>}
      {status === 'failed' && <Button label="Show the interface" variant="secondary" size="sm" onClick={() => setAttempt((n) => n + 1)} />}
    </div>
  );
}

// An answer that carries an interface: prose as Markdown, each openui-lang block drawn in its place (docs/adr/0004).
// `previous` is the program a first block without `root` changes; a later block changes the one before it.
export default function UiAnswer({text, streaming = false, previous = '', state, tools = true, onSend, onState, onErrors}) {
  let block = 0, before = previous || '';
  return (
    <div className="ui-answer">
      {splitUi(text).map((p, i) => {
        if (p.type !== 'ui') return <Markdown key={'md' + i} density="compact">{p.text}</Markdown>;
        const index = block++;
        const base = before;
        before = p.code;
        return <UiBlock key={'ui' + index} index={index} code={p.code} previous={base} streaming={!!streaming} state={state?.[index] ?? null} tools={tools !== false}
          onSend={onSend} onState={onState} onErrors={onErrors} />;
      })}
    </div>
  );
}
