// One interface block: the official Renderer inside the host's theme, rules and fallbacks (docs/adr/0004).
import './zod-jitless.js';
import {Component, useCallback, useState, useSyncExternalStore} from 'react';
import {BuiltinActionType, Renderer, mergeStatements} from '@openuidev/react-lang';
import {ThemeProvider} from '@openuidev/react-ui/ThemeProvider';
import {uiToText} from '../../../src/openui-text.js';
import {pickLibrary} from './library.jsx';
import {linkUrl} from './rules.js';
import {createTools} from './tools.js';

// One for the page, so the cache and the call limit cover every block.
const TOOLS = createTools();

export const merge = (previous, patch) => (previous ? mergeStatements(previous, patch) : patch);

// While a patch (no root of its own) streams, the previous program stays on screen.
export function shownProgram(code = '', previous = '', streaming = false) {
  if (!previous || /^[ \t]*root[ \t]*=/m.test(code)) return code;
  return streaming ? previous : merge(previous, code);
}

// A button's message and what goes with it, or the address an OpenUrl asks for.
export function readAction(event) {
  if (event.type === BuiltinActionType.OpenUrl) {
    const url = linkUrl(event.params?.url);
    return url ? {open: url} : null;
  }
  if (event.type !== BuiltinActionType.ContinueConversation || !event.humanFriendlyMessage) return null;
  const params = event.params || {};
  const context = {};
  const extra = params.context ?? (Object.keys(params).length ? params : undefined);
  if (extra !== undefined) context.context = extra;
  if (event.formState && Object.keys(event.formState).length) context.form = event.formState;
  return {send: {text: event.humanFriendlyMessage, context: Object.keys(context).length ? context : undefined}};
}

// What a model may be asked to correct. A failed fetch has the Retry button instead; an unknown tool is the program's fault.
export const programErrors = (errors) => errors.filter((e) => e.severity !== 'warning' && (e.code === 'tool-not-found' || (e.source !== 'query' && e.source !== 'mutation')));

const scheme = () => {
  const set = globalThis.document?.documentElement.dataset.scheme;
  if (set === 'light') return 'light';
  if (set === 'dark' || set === 'earth') return 'dark';
  return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
};
function watchScheme(changed) {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, {attributes: true, attributeFilter: ['data-scheme']});
  const media = matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', changed);
  return () => { observer.disconnect(); media.removeEventListener('change', changed); };
}

const Words = ({code}) => <div className="openui-host-text">{uiToText(code)}</div>;

class Boundary extends Component {
  state = {failed: false};
  static getDerivedStateFromError() { return {failed: true}; }
  componentDidUpdate(before) {
    if (this.state.failed && before.code !== this.props.code) this.setState({failed: false});
  }
  render() { return this.state.failed ? <Words code={this.props.code} /> : this.props.children; }
}

export function OpenRow({url, onClose}) {
  return (
    <div className="openui-host-link" role="group" aria-label="Open a link">
      <span dir="ltr">{url}</span>
      <a href={url} target="_blank" rel="noopener noreferrer" onClick={onClose}>Open</a>
      <button type="button" onClick={onClose}>Cancel</button>
    </div>
  );
}

function Program({code = '', previous = '', streaming = false, state, tools, onSend, onState, onErrors}) {
  // Read once: the Renderer's store owns the values afterwards, and a host's filtered copy must not overwrite them.
  const [initialState] = useState(() => state ?? undefined);
  const [address, setAddress] = useState('');
  const [empty, setEmpty] = useState(false);
  const program = shownProgram(code, previous, streaming);

  const action = (event) => {
    if (streaming) return;
    const result = readAction(event);
    if (result?.open) setAddress(result.open);
    else if (result?.send) onSend?.(result.send);
  };
  const parsed = useCallback((result) => setEmpty(!result?.root), []);

  return (
    <>
      <Renderer
        response={program}
        library={pickLibrary(program)}
        isStreaming={streaming}
        initialState={initialState}
        onStateUpdate={(next) => onState?.(next)}
        onError={(errors) => onErrors?.(programErrors(errors))}
        onAction={action}
        onParseResult={parsed}
        toolProvider={tools === false ? null : TOOLS}
        publishObservability={false}
      >
        <Renderer.DefaultContent />
        <Renderer.QueryError>
          <div className="openui-host-error" role="alert">
            Could not load the data. <Renderer.Retry>Try again</Renderer.Retry>
          </div>
        </Renderer.QueryError>
      </Renderer>
      {empty && !streaming && <Words code={program} />}
      {address && <OpenRow url={address} onClose={() => setAddress('')} />}
    </>
  );
}

export default function View(props) {
  const mode = useSyncExternalStore(watchScheme, scheme, scheme);
  return (
    <ThemeProvider mode={mode} cssSelector=".openui-scope">
      <div className="openui-scope" dir="auto">
        <Boundary code={props.code}>
          <Program {...props} />
        </Boundary>
      </div>
    </ThemeProvider>
  );
}
