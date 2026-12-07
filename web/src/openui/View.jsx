// One interface block: the official Renderer inside the host's theme, rules and fallbacks (docs/adr/0004).
import './zod-jitless.js';
import {Component, useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore} from 'react';
import {BuiltinActionType, Renderer, mergeStatements, useRendererQuery} from '@openuidev/react-lang';
import {ThemeProvider} from '@openuidev/react-ui/ThemeProvider';
import {uiToText} from '../../../src/openui-text.js';
import {Locked, pickLibrary} from './library.jsx';
import {MIXED, blockTools, createGate, describeTool, visibleWords} from './private.js';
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

// What a read action becomes. In a private block only fixed words or a returned link go on, and words wait for a second
// press: which of the program's own messages a button sends can depend on what was read.
export function decide(result, gate, program) {
  if (!gate.isPrivate()) return result.open ? {open: result.open} : {send: result.send};
  if (result.open) return gate.linkOk(result.open) ? {open: result.open} : {held: true};
  // Only the words go: no context and no form values, which could hold what was read.
  const text = gate.messageOk(result.send.text, program) ? visibleWords(result.send.text) : '';
  return text ? {confirm: text} : {held: true};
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

export function SendRow({text, onSend, onClose}) {
  // The button that asked may be far above: the words must be on screen before Send can mean anything.
  const row = useRef(null);
  useLayoutEffect(() => { row.current?.scrollIntoView?.({block: 'center'}); }, [text]);
  return (
    <div ref={row} className="openui-host-send" role="group" aria-label="Send this message">
      <strong>This button wants to send this message to the AI</strong>
      <blockquote dir="auto">{text}</blockquote>
      <span>No form values or other data go with it.</span>
      <button type="button" onClick={() => { onClose(); onSend(text); }}>Send</button>
      <button type="button" onClick={onClose}>Cancel</button>
    </div>
  );
}

export function MixedRow({labels}) {
  return <p className="openui-host-refusal" role="alert">Nothing was loaded. This interface asks for your data from {labels.join(' and ')}, and {MIXED}. Ask for one of them at a time.</p>;
}

export function AllowRow({names, onAllow}) {
  return (
    <div className="openui-host-allow" role="group" aria-label="Allow reading your data">
      <strong>This answer asks to read your own data</strong>
      <ul>{names.map((name) => <li key={name}>{describeTool(name)}</li>)}</ul>
      <span>Nothing is read until you allow it. What is read is shown on this page and is not sent to the AI. A button that sends a message shows it to you first. What you read can decide which of the answer’s ready-made messages that is.</span>
      <button type="button" onClick={onAllow}>Allow</button>
    </div>
  );
}

// Link components that take no address as a prop (Markdown, table cells) are checked on the page itself: a link a private
// block may not hold loses its href, also in a pop-up the library puts outside the block.
function useLockedLinks(host, gate, locked) {
  useLayoutEffect(() => {
    if (!locked || !globalThis.MutationObserver) return undefined;
    const strip = () => {
      for (const link of document.querySelectorAll('a[href], area[href]')) {
        const outer = link.closest('[class*="openui-"]');
        const popup = !link.closest('.openui-scope') && outer && outer !== document.body && outer !== document.documentElement;
        if ((host.current?.contains(link) || popup) && !gate.linkOk(link.getAttribute('href'))) link.removeAttribute('href');
      }
    };
    strip();
    const observer = new MutationObserver(strip);
    observer.observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: ['href']});
    return () => observer.disconnect();
  }, [host, gate, locked]);
}

// The tool's own sentence ("GitHub is not connected. Connect it at /connect/github") is what the person can act on.
function LoadError() {
  const why = [...new Set(useRendererQuery().errors.map((e) => e.message).filter(Boolean))].slice(0, 3).join(' ');
  return (
    <div className="openui-host-error" role="alert">
      Could not load the data. {why && <span>{why.slice(0, 300)} </span>}<Renderer.Retry>Try again</Renderer.Retry>
    </div>
  );
}

function Program({code = '', previous = '', streaming = false, state, tools, onSend, onState, onErrors}) {
  // Read once: the Renderer's store owns the values afterwards, and a host's filtered copy must not overwrite them.
  const [initialState] = useState(() => state ?? undefined);
  const [address, setAddress] = useState('');
  const [message, setMessage] = useState('');
  const [empty, setEmpty] = useState(false);
  const [held, setHeld] = useState(false);
  const [, setAllowed] = useState(0);
  const program = shownProgram(code, previous, streaming);
  const [gate] = useState(createGate);
  const [provider] = useState(() => blockTools(TOOLS, gate));
  const host = useRef(null);
  gate.see(program);
  const locked = gate.isPrivate();
  useLockedLinks(host, gate, locked);
  const asking = tools !== false && !streaming ? gate.pending() : [];
  const mixed = gate.mixed();

  const action = (event) => {
    if (streaming) return;
    const result = readAction(event);
    if (!result) return;
    const next = decide(result, gate, program);
    setHeld(!!next.held);
    setMessage(next.confirm || '');
    if (next.held || next.confirm) setAddress('');
    if (next.open) setAddress(next.open);
    if (next.send) onSend?.(next.send);
  };
  const parsed = useCallback((result) => setEmpty(!result?.root), []);

  return (
    <div ref={host}>
      {asking.length > 0 && <AllowRow names={asking} onAllow={() => { gate.allow(); setAllowed((n) => n + 1); }} />}
      {mixed.length > 0 && tools !== false && !streaming && <MixedRow labels={mixed} />}
      <Locked.Provider value={locked ? gate : null}>
        <Renderer
          response={program}
          library={pickLibrary(program)}
          isStreaming={streaming}
          initialState={initialState}
          // What a private program holds is not saved with the chat, and its errors (which can quote data) go to no model.
          onStateUpdate={(next) => { if (!gate.isPrivate()) onState?.(next); }}
          onError={(errors) => { if (!gate.hasRead()) onErrors?.(programErrors(errors)); }}
          onAction={action}
          onParseResult={parsed}
          toolProvider={tools === false ? null : provider}
          publishObservability={false}
        >
          <Renderer.DefaultContent />
          {!mixed.length && (
            <Renderer.QueryError>
              <LoadError />
            </Renderer.QueryError>
          )}
        </Renderer>
      </Locked.Provider>
      {held && <p className="openui-host-refusal" role="status">This interface reads your own data, so that button is turned off. Type your question instead.</p>}
      {empty && !streaming && <Words code={program} />}
      {message && <SendRow text={message} onSend={(text) => onSend?.({text})} onClose={() => setMessage('')} />}
      {address && <OpenRow url={address} onClose={() => setAddress('')} />}
    </div>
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
