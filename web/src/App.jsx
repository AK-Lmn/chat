import { keepComposerFocused } from './autofocus.js';
import { Notice } from './Notice.jsx';
import { LANG_PAGES, LANG_SHORT, langHref } from './lang-pill.js';
import {useState, useEffect, useRef, useCallback} from 'react';
import {focusComposer, focusComposerEnd, AnswerBar, AnswerMenu, AskFirst, ShortcutHints, LongPill, PLACEHOLDER, frame, readSlash, useAnswerKeys, useHeldModifier} from './Modes.jsx';
import {Tip, ExplainContext} from './Tip.jsx';
import {ChatRow, useCompact} from './ChatRow.jsx';
import {AnswerActions} from './AnswerActions.jsx';
import {PendingCard} from './PendingCard.jsx';
import {TurnOutputs} from './TurnOutputs.jsx';
import {KEYS} from './keymap.js';
import {MAX_TOTAL_BYTES, mb, planAttach, attachNotice} from './attach.js';
import {useHotkeys} from '@astryxdesign/core/hooks';
import {Kbd} from '@astryxdesign/core/Kbd';
import {createStaticSource} from '@astryxdesign/core/Typeahead';
import {TextInput} from '@astryxdesign/core/TextInput';
import {chatLabel, groupChats, quoteText, withSaved, fitChats, cleanState, renameChat, togglePin, duplicateChat, restoreChat} from './chat-store.js';
import {useToast} from '@astryxdesign/core/Toast';
import {Brand} from './Brand.jsx';
import {Oracle} from './Oracle.jsx';
import {Demo} from './MenuDemos.jsx';
import {ModelDialog, ComputerDialog, brandOf} from './Pickers.jsx';
import {SettingsDialog, settingsSection} from './Settings.jsx';
import {runWithLogin, serverMsgs, loginGone, loginMessages, LOGIN_NO} from './ai-login.js';
import UiAnswer from './UiAnswer.jsx';
import {loadOpenUI} from './openui-loader.js';
import {hasUi, stripUi, plainAnswer, capAnswer} from '../../src/openui-text.js';
import {buttonTurn, buttonSend, previousProgram, mergeAnswer, programAt, replaceBlock, fixable, fixRequest, programFromReply, plainChat, restoreTurns, historyBefore, typedTask} from './openui-chat.js';
import {BOOT, runTask, podOk, getPod, runInBrowser, keyFor, modelFor, lsGet, orStartLogin, orFinishLogin, loadChats, saveChats, deleteChat, vaultReady, fixUi} from './api.js';
import {markEngaged} from './engaged.js';
import {Widget, WorkerCard, BrowserAnswer} from './Cards.jsx';
import {PagePanel} from './Panel.jsx';
import {StudioPanel, sendToStudio} from './Studio.jsx';
import {PLUGINS, PluginsDialog} from './Plugins.jsx';
import {countPlugins} from './plugin-status.js';
import {PlusHeader, PlusFooter, useUsage} from './PlusMenu.jsx';
import {FaviconsDialog} from './Favicons.jsx';
import {parseIconCommand} from './favicons.js';
import {HeicDialog} from './Heic.jsx';
import {ShopStoreDialog} from './ShopStore.jsx';
import {shopLinkOf, createShop, shopStateOf} from './shop-store.js';
import {parseHeicCommand, isConvertibleFile} from './heic.js';
import {SignPdfDialog} from './SignPdf.jsx';
import {parseSignPdfCommand} from './sign-pdf.js';
import {isEditor, parsePluginPhrase} from './plugin-phrases.js';
import {parseStudioCommand} from './studio-commands.js';
import {parseChatCommand} from './chat-commands.js';
import {parseHistorySearchCommand, searchChatHistory, matchesChat, formatHistorySummary} from './history-search.js';
import {parseOcrCommand} from 'flisk-connectors/client/ocr.js';
import {isPhotoFile} from '../../src/ocr.js';
import {isReadAloudCommand, resultText, createReader} from './read-aloud.js';
import {parseVoiceCommand} from './voice-commands.js';
import {parseConnectorCommand, connectorReply, connectorWorking, runLiveConnector} from './connector-commands.js';
import {newTurn, applyEv, nextSteps, chatTitle, shownText, liveText, pictures, wantsVoice, linkQuestion, resetText, holdEnter} from './events.js';
import {QuestionMarkCircleIcon} from '@heroicons/react/24/outline';
import {AppShell, useAppShellMobile} from '@astryxdesign/core/AppShell';
import {MoreMenu} from '@astryxdesign/core/MoreMenu';
import {MobileNav, MobileNavToggle} from '@astryxdesign/core/MobileNav';
import {SideNav, SideNavItem, SideNavSection, SideNavRenderContext} from '@astryxdesign/core/SideNav';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {Icon} from '@astryxdesign/core/Icon';
import {Card} from '@astryxdesign/core/Card';
import {Badge} from '@astryxdesign/core/Badge';
import {Token} from '@astryxdesign/core/Token';
import {Avatar} from '@astryxdesign/core/Avatar';
import {Markdown} from '@astryxdesign/core/Markdown';
import {DropdownMenu} from '@astryxdesign/core/DropdownMenu';
import {
  ChatComposer, ChatComposerDrawer, ChatComposerInput, ChatLayout, ChatMessage, ChatMessageBubble,
  ChatMessageList, ChatToolCalls,
} from '@astryxdesign/core/Chat';
import {
  PlusIcon, PencilSquareIcon, MicrophoneIcon, ArrowDownTrayIcon, GlobeAltIcon, ChatBubbleLeftIcon, ComputerDesktopIcon, ArrowTopRightOnSquareIcon, PaperClipIcon, FilmIcon, PhotoIcon,
  CloudIcon, ChartBarIcon, ServerStackIcon, LinkIcon, SpeakerWaveIcon, Cog6ToothIcon, MagnifyingGlassIcon, SunIcon, KeyIcon, TrashIcon,
} from '@heroicons/react/24/outline';

// Typing / in the box lists the three ways to answer; picking one writes /fast, /ask or /long, which readSlash already understands.
const SLASH = [{character: '/', menuLabel: 'Answer modes', emptySearchText: 'No such command', searchSource: createStaticSource([
  {id: 'fast', label: 'fast', description: 'Quick answer'}, {id: 'ask', label: 'ask', description: 'Ask me first'}, {id: 'long', label: 'long', description: 'Take your time'}], {keywords: (i) => [i.description]}),
  renderItem: (i) => <HStack gap={2}><Text weight="semibold">{'/' + i.label}</Text><Text color="secondary">{i.description}</Text></HStack>,
  onSelect: (i) => '/' + i.label + ' '}];
// The sites that frame /embed (see embedCsp in src/app-page.js) and may send it context or a question.
const EMBED_PARENTS = ['https://grow.flisk.si', 'https://founder.flisk.si'];

const touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
const MODES = {ask: ['chat', 'answer'], build: ['build', 'website'], search: ['search', 'answer'], video: ['create', 'video'], computer: ['computer', 'answer']};
const TEXTY = /\.(txt|md|json|csv|js|mjs|ts|tsx|jsx|py|html|css|yml|yaml|toml|xml|sh|sql|go|rs|java|c|h|cpp|rb|php|log|env)$/i;
const ICON = {Globe: GlobeAltIcon, Cloud: CloudIcon, Chart: ChartBarIcon, Film: FilmIcon, Server: ServerStackIcon};
const {ready: pluginReady} = countPlugins(PLUGINS);
const WOLF = {id: 'flisk-wolf-chat', name: 'The free AI', provider: 'flisk', providerName: 'Flisk', description: '', free: true, key: '', model: 'flisk-wolf-chat'};

// A shortcut in a menu row: its keycaps, then the small live scene when the row has one.
const kd = (k, demo) => <span style={{display: 'inline-flex', gap: 8, alignItems: 'center'}}><Kbd keys={k} />{demo}</span>;

// The visible user name: a guest or visitor without a login is called Guest, never an anon- id (#363).
export const userLabel = (boot = BOOT) => (!boot.login || boot.anon ? 'Guest' : '@' + boot.login);

// A past chat's messages are kept as {role, content}; a few of the last ones go back to the server with each task.
const lang = (task) => (/[іїєґ]/i.test(task) ? 'uk' : /[ыэъё]/i.test(task) ? 'ru' : '');

function readFile(f) {
  return new Promise((res) => {
    if (f.size > MAX_TOTAL_BYTES) {res({error: f.name + ' is bigger than ' + mb(MAX_TOTAL_BYTES)}); return;}
    const r = new FileReader();
    const text = TEXTY.test(f.name) || (f.type || '').startsWith('text/');
    r.onload = () => res({name: f.name, type: f.type, content: text ? String(r.result) : String(r.result).split(',')[1] || '', b64: !text});
    r.onerror = () => res({error: 'Could not read ' + f.name});
    text ? r.readAsText(f) : r.readAsDataURL(f);
  });
}

// Save a picture the chat drew, as /classic does: a file named flisk-picture.<ext>. A drawn (SVG) picture is saved as a
// PNG, which every app opens. If the picture cannot be fetched, it opens in a new tab instead (#354).
async function savePicture(src) {
  const give = (b, ext) => { const u = URL.createObjectURL(b); const a = document.createElement('a'); a.href = u; a.download = 'flisk-picture.' + ext; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 1000); };
  try {
    const b = await (await fetch(src)).blob();
    if (b.type.indexOf('svg') < 0) { give(b, (b.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')); return; }
    const u = URL.createObjectURL(b); const im = new Image();
    im.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 1024; c.getContext('2d').drawImage(im, 0, 0, 1024, 1024); URL.revokeObjectURL(u); c.toBlob((p) => (p ? give(p, 'png') : give(b, 'svg')), 'image/png'); };
    im.onerror = () => give(b, 'svg'); im.src = u;
  } catch (e) { window.open(src, '_blank', 'noopener'); }
}

const INTERRUPTED_CHAT = 'chat_interrupted_v1';

const copy = (u) => navigator.clipboard && navigator.clipboard.writeText(u).catch(() => {});

export function Answer({t, onAgain, onPick, onPreview, openUrl, onOpenChat, onQuote, onShopStore, onShopAsk, shopBusy, ui = {}}) {
  const owner = !!BOOT.login && !BOOT.anon;
  const text = shownText(t);
  const links = t.link ? [t.link] : [];
  const pics = pictures(text);
  return (
    <>
      {t.steps.length > 0 && (
        <ChatToolCalls defaultIsExpanded calls={t.steps.map((s) => ({name: s.name, target: s.target, status: s.status, duration: s.duration, node: s.node, errorMessage: s.errorMessage}))} />
      )}
      <TurnOutputs outputs={t.outs} />
      {text && <AnswerActions text={text} onAgain={onAgain} onQuote={onQuote}><ChatMessageBubble variant="ghost">{hasUi(text)
        ? <UiAnswer key={ui.id} text={text} streaming={!!ui.streaming} previous={ui.previous || ''} state={ui.state} tools={ui.tools !== false} onSend={ui.onSend} onState={ui.onState} onErrors={ui.onErrors} />
        : <Markdown density="compact">{ui.streaming ? stripUi(text) : text}</Markdown>}</ChatMessageBubble></AnswerActions>}
      {t.pending && <PendingCard pending={t.pending} />}
      {t.historyResults && t.historyResults.length > 0 && onOpenChat && (
        <HStack gap={2} wrap="wrap">
          {t.historyResults.slice(0, 6).map((r) => (
            <Button key={r.id} label={'Open: ' + (r.title || 'Untitled')} variant="secondary" size="sm" onClick={() => onOpenChat(r.chat)} />
          ))}
        </HStack>
      )}
      {pics.length > 0 && <HStack gap={2} wrap="wrap">{pics.map((src, i) => <Button key={src} label={pics.length > 1 ? 'Save picture ' + (i + 1) : 'Save picture'} variant="secondary" size="sm" icon={<Icon icon={ArrowDownTrayIcon} size="sm" />} onClick={() => savePicture(src)} />)}</HStack>}
      {t.shopAsk && (
        <Card><VStack gap={2}>
          <Text weight="semibold">{t.shopAsk.name}</Text>
          <HStack gap={2} wrap="wrap">
            {owner
              ? <Tip text="Use a public Thor store you already have. You type its ids, never a token."><Button label="Connect now" variant="primary" isDisabled={shopBusy} onClick={() => onShopAsk('connect')} /></Tip>
              : <Tip text="Connecting a store needs GitHub sign-in. A preview works without it."><Button label="Sign in to connect" variant="secondary" href="/connect/thor/start" /></Tip>}
            <Tip text={owner ? 'See the shop with sample products. No prices, checkout is off. You can connect a store later.' : 'See the shop with sample products. No prices, checkout is off.'}><Button label="Make a preview" variant={owner ? 'secondary' : 'primary'} isDisabled={shopBusy} onClick={() => onShopAsk('preview')} /></Tip>
          </HStack>
        </VStack></Card>
      )}
      {links.map((u) => {
        // A page this chat published (/s/<id>) is kept 7 days, so it can be downloaded to keep it, as on /classic (#354).
        // Compare the parsed address: a raw prefix check would accept /s/../ paths that leave /s/ once the browser normalizes them.
        const page = typeof location !== 'undefined' && (() => { try { const x = new URL(u, location.origin); return x.origin === location.origin && x.pathname.startsWith('/s/'); } catch { return false; } })();
        const shop = onShopStore && typeof location !== 'undefined' ? shopLinkOf(u, location.origin) : '';
        return (
          <Card key={u}><VStack gap={2}>
            <HStack gap={2} align="center"><Badge label={shop ? 'Shop' : 'Live'} variant={shop ? 'neutral' : 'success'} /><Text type="supporting" color="secondary">{shop ? (t.shopMade === 'thor' ? 'Saved with your Thor store ids. Products and prices come from Thor if the store is public. A protected store shows the preview; a wrong id shows an error instead of products.' : 'Sample products until a public Thor store is connected. Connecting works on your own shops only.') : page ? 'Kept 7 days. Download the page to keep it.' : t.kept && t.kept.days ? 'Kept ' + t.kept.days + ' days' : 'Real link'}</Text></HStack>
            <Text weight="semibold" style={{wordBreak: 'break-all'}}>{u}</Text>
            <HStack gap={2} wrap="wrap">
              {page && onPreview && <Button label={openUrl === u ? 'Preview open' : 'Preview'} variant="primary" onClick={() => onPreview(u)} />}
              <Tip text="Open the real thing in a new tab."><Button label="Open" variant="primary" href={u} target="_blank" icon={<Icon icon={ArrowTopRightOnSquareIcon} size="sm" />} /></Tip>
              <Button label="Copy link" variant="secondary" onClick={() => copy(u)} />
              {shop && <Tip text="Show products from a Thor store, if its project allows anonymous access."><Button label="Connect a store" variant="secondary" onClick={() => onShopStore(shop)} /></Tip>}
              {page && <Button label="Download" variant="secondary" href={u} download="index.html" icon={<Icon icon={ArrowDownTrayIcon} size="sm" />} />}
            </HStack>
          </VStack></Card>
        );
      })}
      {t.widgets.map((w, i) => <Widget key={'w' + i} w={w} />)}
      {t.workers.map((ev, i) => <WorkerCard key={'k' + i} ev={ev} />)}
      {t.browser && <BrowserAnswer info={t.browser} />}
      {t.video && <VStack gap={2}>
        <video src={t.video} controls playsInline preload="metadata" style={{maxWidth: '100%', borderRadius: 12}} />
        <HStack gap={2} wrap="wrap">
          <Button label="Download mp4" variant="primary" href={t.video} download="flisk-video.mp4" icon={<Icon icon={ArrowDownTrayIcon} size="sm" />} />
          <Button label="Copy link" variant="secondary" onClick={() => copy(t.video)} />
        </HStack>
      </VStack>}
      {t.sources.length > 0 && <HStack gap={2} wrap="wrap">{t.sources.slice(0, 8).map((s, i) => <Button key={s.url} label={'[' + (i + 1) + '] ' + s.title} size="sm" variant="secondary" href={s.url} target="_blank" />)}</HStack>}
      {t.interrupted && <Card role="status"><VStack gap={2}>
        <Text>The answer was interrupted.</Text>
        <Button label="Try again" variant="secondary" size="sm" onClick={() => onAgain()} />
      </VStack></Card>}
      {t.error && <ErrorCard t={t} onPick={onPick} />}
      {t.needPod && <Card><VStack gap={2}><Text>This task needs a computer, and this browser cannot start one. Connect your own.</Text>
        <HStack gap={2}><Button label="Connect my own" variant="primary" onClick={() => onPick('connect-computer')} /></HStack></VStack></Card>}
    </>
  );
}

function ErrorCard({t, onPick}) {
  const choices = nextSteps(t.error.kind, onPick.free);
  const label = {'setup-key': 'Add my API key', 'choose-model': 'Choose another model', wolf: 'Use the free AI', 'change-provider': 'Change the AI', 'connect-computer': 'Connect a computer', retry: 'Try again', openrouter: 'Log in with OpenRouter, free', discord: 'Ask on Discord', 'change-model': 'Change the AI'};
  return (
    <Card role="alert"><VStack gap={2}>
      <Text weight="semibold">{t.error.message}</Text>
      <HStack gap={2} wrap="wrap">{choices.map((c, i) => <Button key={c} label={label[c]} variant={i === 0 ? 'primary' : 'secondary'} size="sm" onClick={() => onPick(c)} />)}</HStack>
    </VStack></Card>
  );
}

// The one big sign-in button of the signed-out home page. The utm tag tells analytics which button brought the visit; /auth/start ignores it.
const HERO_SIGNIN = '/auth/start?utm_source=chat&utm_medium=cta&utm_campaign=free-key';

// Only what the limit card reads is kept from the server's answer.
const limitInfo = (body, task) => ({error: body?.error, limit: body?.limit, resetsIn: body?.resetsIn, task});

function LimitCard({info, task, onPick}) {
  const err = info.error ? (info.error.endsWith('.') ? info.error : info.error + '.') : 'You used all ' + (info.limit || '') + ' free tasks today.';
  const reset = resetText(info.resetsIn);
  return (
    <Card role="alert"><VStack gap={2}>
      <Heading level={4}>Daily limit reached</Heading>
      <Text color="secondary">{err} {reset ? 'It resets at midnight UTC, in ' + reset + '.' : ''} Use your own key for no limit, or wait.</Text>
      <HStack gap={2} wrap="wrap">
        {(!BOOT.login || BOOT.anon) && <VStack gap={1}><Button label="Start free with GitHub" variant="primary" size="sm" href={HERO_SIGNIN} /><Text type="supporting">No card. Free to start.</Text></VStack>}
        <Button label="Log in with OpenRouter, free" variant={BOOT.login && !BOOT.anon ? 'primary' : 'secondary'} size="sm" onClick={() => orStartLogin(task).catch(() => {})} />
        <Button label="Use my own key" variant="secondary" size="sm" onClick={() => onPick('setup-key')} />
        <Button label="Copy my task" variant="ghost" size="sm" onClick={() => navigator.clipboard && navigator.clipboard.writeText(task).catch(() => {})} />
        <Button label="Ask on Discord" variant="ghost" size="sm" href="https://discord.gg/flisk" target="_blank" />
      </HStack>
    </VStack></Card>
  );
}

const GUEST_STARTERS = [
  {label: 'A coffee shop website', prompt: 'A one-page website for my coffee shop'},
  {label: 'A wedding invite page', prompt: 'A wedding page with the date, the place and an RSVP form'},
  {label: 'A bakery menu page', prompt: 'A menu page for my bakery with prices and opening hours'},
];
const LOOKS = {earth: 'Earth', light: 'Light', dark: 'Dark', system: 'Same as your phone'};
const nextLook = (s) => (s === 'earth' ? 'light' : s === 'light' ? 'dark' : s === 'dark' ? 'system' : 'earth');

// The right end of the chat header. On a phone it is one row: Sign in stays in sight and Explain, the look and the AI model
// move into Astryx's MoreMenu, which opens as a bottom sheet on touch screens. Wider screens keep every button in the row.
// True while the screen is at most `px` wide. On a 320 px phone the menu, mode, Sign in and more buttons do not fit in one row.
function useNarrow(px) {
  const q = typeof matchMedia !== 'undefined' ? matchMedia('(max-width: ' + px + 'px)') : null;
  const [on, setOn] = useState(() => !!(q && q.matches));
  useEffect(() => {
    if (!q) return undefined;
    const ch = () => setOn(q.matches);
    q.addEventListener('change', ch);
    return () => q.removeEventListener('change', ch);
  }, [px]);
  return on;
}

// The language pill: a globe and the current language, no chevron. A real <details>, so the keyboard and screen readers work
// without script. Escape, a click outside or focus leaving closes it. A row is a link to the same page in that language (or the
// language's home page), and keeps the choice in chat_lang. The browser language never redirects.
function LangPill() {
  const ref = useRef(null);
  const cur = document.documentElement.lang || 'en';
  const short = LANG_SHORT[cur] || cur.toUpperCase();
  // The rows read the page and its #chat= hash when the pill opens, so they follow the chat that is open now.
  const [here, setHere] = useState(() => ({path: location.pathname, hash: location.hash}));
  useEffect(() => {
    const d = ref.current;
    if (!d) return undefined;
    const outside = (e) => { if (d.open && !d.contains(e.target)) d.open = false; };
    const onKey = (e) => {
      if (e.key !== 'Escape' || !d.open) return;
      d.open = false;
      d.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', onKey);
    };
  }, []);
  return (
    <details ref={ref} className="chat-lang" onToggle={(e) => {
      if (!e.currentTarget.open) return;
      setHere({path: location.pathname, hash: location.hash});
      // The header can wrap so the pill sits at the left edge; a menu pinned to its right edge would then open off screen.
      const r = e.currentTarget.getBoundingClientRect();
      e.currentTarget.dataset.edge = r.right < 220 ? 'start' : 'end';
    }}>
      <summary aria-label="Language"><Icon icon={GlobeAltIcon} size="sm" /><span>{short}</span></summary>
      <div className="chat-lang-menu">
        {LANG_PAGES.map(([code, name, path]) => {
          const current = code === cur;
          return (
            <a key={code} href={langHref(here.path, path, here.hash)} hrefLang={code} lang={code} className="chat-lang-row" aria-current={current ? 'true' : undefined}
              onClick={() => { try { localStorage.setItem('chat_lang', code); } catch { /* private mode: the link still switches */ } }}>
              <span>{name}</span>
              {current && <span className="chat-lang-check" aria-hidden="true">✓</span>}
            </a>
          );
        })}
      </div>
    </details>
  );
}

function HeaderEnd({explain, onExplain, scheme, onLook, onSettings}) {
  const {isMobile} = useAppShellMobile();
  const guest = BOOT.login && BOOT.anon;
  const signIn = !BOOT.login || BOOT.anon;
  // Up to 420 px the bar holds the menu, the language pill and More, so Sign in and the account badge move into the more menu.
  // Without that, the Sign in button (about 150 px) and the pill (about 60 to 75 px) push the mode control off a 360 to 420 px bar.
  const tiny = useNarrow(420);
  // Astryx cuts a string description to one line with an ellipsis; an element wraps, so a phone can read it all.
  const wraps = (text) => <span>{text}</span>;
  if (isMobile) {
    return (
      <HStack gap={1} align="center" className="chat-head-end">
        {signIn && !tiny && <Button label="Start free with GitHub" size="sm" variant="primary" href={HERO_SIGNIN} className={guest ? 'next-cta' : undefined} data-next-cta={guest ? '' : undefined} />}
        {BOOT.login && !BOOT.anon && !tiny && <Badge label={userLabel()} />}
        <LangPill />
        <MoreMenu label="More: explain, look, AI model" size="sm" presentation="adaptive" alignment="end" items={[
          ...(guest ? [{label: 'You are a guest', description: wraps('Sign in with GitHub to keep your chats and get more free tasks'), isDisabled: true}, {type: 'divider'}] : []),
          ...(signIn && tiny ? [{label: 'Start free with GitHub', description: wraps('No card. Keep your chats and get more free tasks'), icon: KeyIcon, onClick: () => { location.href = HERO_SIGNIN; }}] : []),
          {label: explain ? 'Leave explain mode' : 'Explain', description: wraps('Tap anything to read what it does, without running it'), icon: QuestionMarkCircleIcon, onClick: onExplain},
          {label: 'Look: ' + (LOOKS[scheme] || scheme), description: wraps('Tap to switch to ' + LOOKS[nextLook(scheme)]), icon: SunIcon, onClick: onLook},
          {type: 'divider'},
          {label: 'Settings and usage', description: wraps('Free tasks left today, your account, the AI model and keys'), icon: Cog6ToothIcon, onClick: onSettings},
        ]} />
      </HStack>
    );
  }
  return (
    <HStack gap={1}>
      <LangPill />
      {BOOT.login ? <Tip text="Free tasks run on the free AI. The count resets every day."><span><Badge label={userLabel()} /></span></Tip> : <Button label="Start free with GitHub" size="sm" variant="primary" href={HERO_SIGNIN} />}
      {BOOT.anon && <Tip text="No card. Sign in with GitHub to keep your chats and get more free tasks."><Button label="Start free with GitHub" size="sm" variant="primary" className="next-cta" data-next-cta="" href={HERO_SIGNIN} /></Tip>}
      <Tip passThrough keys={KEYS.explain} text="Explain mode: tap anything to read what it does, without running it. Needed on phones, which have no hover."><Button label={explain ? 'Leave explain mode' : 'Explain'} variant={explain ? 'primary' : 'ghost'} size="sm" icon={<Icon icon={QuestionMarkCircleIcon} size="sm" />} onClick={onExplain} /></Tip>
      <Tip title="Look of the page" keys={KEYS.look} text="Look: tap to switch between Earth, light, dark and the same as your phone."><Button label={'Look of the page: ' + scheme} variant="ghost" size="sm" isIconOnly icon={<Icon icon={SunIcon} size="sm" />} onClick={onLook} /></Tip>
      <Tip title="Settings and usage" scene="model" keys={KEYS.settings} text="See how many free tasks you have left today, and choose the AI or add your own keys."><Button label="Settings and usage" variant="ghost" size="sm" isIconOnly icon={<Icon icon={Cog6ToothIcon} size="sm" />} onClick={onSettings} /></Tip>
    </HStack>
  );
}

const RUNNER_DEPS = {loadChats, saveChats, vaultReady, runTask, runWithLogin, podOk, getPod, runInBrowser, markEngaged, loadOpenUI, fixUi};

const newId = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  const rnd = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 6);
  return 'u' + Date.now().toString(36) + rnd;
};
// The bundle is a help, never a gate: a load that fails or hangs leaves the answer as it came.
const soon = (p, ms = 15000) => new Promise((res) => { const t = setTimeout(res, ms, null); p.then((v) => { clearTimeout(t); res(v); }, () => { clearTimeout(t); res(null); }); });

export function createChatRunner(deps) {
  const {
    hist, memo, ctl, longCtl, runSeq, chatIdRef, readerRef, getState,
    setTurns, setChatId, setLimit, setBusy, setPanel, setNavOpen, setNotice, setChats,
    setFiles = () => {},
    setValue = () => {},
    setRunAt = () => {},
    loadChats = RUNNER_DEPS.loadChats,
    saveChats = RUNNER_DEPS.saveChats,
    vaultReady = RUNNER_DEPS.vaultReady,
    runTask = RUNNER_DEPS.runTask,
    runWithLogin = RUNNER_DEPS.runWithLogin,
    podOk = RUNNER_DEPS.podOk,
    getPod = RUNNER_DEPS.getPod,
    runInBrowser = RUNNER_DEPS.runInBrowser,
    markEngaged = RUNNER_DEPS.markEngaged,
    loadOpenUI = RUNNER_DEPS.loadOpenUI,
    fixUi = RUNNER_DEPS.fixUi,
  } = deps;
  const openui = () => soon(Promise.resolve().then(loadOpenUI));
  // When a stream ends, each block is merged onto the program before it, and that is what the turn and history keep.
  const settle = async (text, previous) => {
    if (!previous || !hasUi(text)) return text;
    const mod = await openui();
    return mod ? mergeAnswer(text, previous, mod.merge) : text;
  };
  let saveTimer = null;
  let fixCtl = null;
  let pendingTurn = null;
  const persist = (id, msgs = hist.current) => {
    if (!msgs.length || id !== chatIdRef.current) return false;
    const all = fitChats(withSaved(loadChats(), {id, at: Date.now(), title: chatTitle(msgs), msgs: msgs.slice(-40), memo: memo.current.text, memoN: memo.current.n}));
    saveChats(all); setChats(all.slice(0, 30));
    return true;
  };
  // Saved state changes with every key press, so it is written a moment later. A chat deleted meanwhile stays deleted.
  const flush = () => {
    if (!saveTimer) return;
    clearTimeout(saveTimer); saveTimer = null;
    if (loadChats().some((c) => c.id === chatIdRef.current)) persist(chatIdRef.current);
  };
  const saveOnLeave = () => {
    flush();
    const id = chatIdRef.current;
    if (pendingTurn?.id !== id || pendingTurn.controller !== ctl.current || pendingTurn.controller.signal.aborted) return null;
    return persist(id, [...hist.current, pendingTurn.message]) ? id : null;
  };
  const saveState = (uid, i, state) => {
    const clean = cleanState(state);
    const x = getState().turns.find((y) => y.uid === uid);
    const at = hist.current.findIndex((m) => m.uid === uid);
    const had = (at >= 0 ? hist.current[at].ui : x?.ui) || {};
    if (JSON.stringify(had[i]) === JSON.stringify(clean)) return;
    const ui = {...had, [i]: clean};
    setTurns((all) => all.map((y) => (y.uid === uid ? {...y, ui} : y)));
    if (at < 0) return;
    hist.current[at] = {...hist.current[at], ui};
    clearTimeout(saveTimer); saveTimer = setTimeout(flush, 400);
  };
  const newChat = () => { setNavOpen(false);
    flush();
    fixCtl?.abort();
    runSeq.current += 1;
    const nextId = 'c' + Date.now();
    chatIdRef.current = nextId;
    readerRef.current?.stop();
    ctl.current && ctl.current.abort();
    ctl.current = null;
    hist.current = [];
    memo.current = {text: '', n: 0, busy: false};
    setTurns([]);
    setFiles([]); // an unsent file never follows you into another chat (#911)
    longCtl.current.forEach((c) => c.abort());
    longCtl.current = [];
    setChatId(nextId);
    setLimit(null);
    setBusy(false);
    setPanel('');
    return nextId;
  };
  const run = async (task, opts = {}) => {
    const {busy, mode, turns, picked, sel, startLong, roll, aiBlock} = getState();
    // A message made with an AI login is not sent again to another AI.
    if (opts.reuse && !sel.runner && turns[Number.isInteger(opts.at) ? opts.at : turns.length - 1]?.own) { setNotice(LOGIN_NO.retry); return; }
    const seqAtCall = runSeq.current, chatAtCall = chatIdRef.current;
    if (busy) return;
    markEngaged();
    await vaultReady;
    if (seqAtCall !== runSeq.current || chatAtCall !== chatIdRef.current) return;
    const runId = ++runSeq.current;
    const runChatId = chatIdRef.current;
    readerRef.current?.stop();
    const [m, cat] = MODES[opts.mode || mode] || MODES.build;
    const sendFiles = opts.files || [];
    // Try again / Send again names the turn it was clicked on (opts.at); without one it means the newest turn.
    const idx = opts.reuse ? (Number.isInteger(opts.at) ? opts.at : turns.length - 1) : turns.length;
    const older = opts.reuse && idx < turns.length - 1;
    const dropTurn = (all) => all.filter((_, i) => i !== idx);
    // A message refused at the free limit goes back in the box with its files (#689), unless there is a newer draft or file: the two are never mixed.
    const refused = (body) => {
      setTurns(dropTurn); setLimit(limitInfo(body, fromUi ? '' : task));
      const now = getState();
      if (fromUi || now.value || now.files?.length) return;
      setValue(task);
      if (sendFiles.length) setFiles(sendFiles);
    };
    let t = newTurn(task);
    // A button turn stays one when it is sent again: its words are still model text.
    const prior = opts.reuse ? turns[idx] : null;
    const ctx = opts.ctx || prior?.ctx || '';
    const fromUi = !!(opts.fromUi || prior?.fromUi);
    const uid = newId();
    // A retry is asked with the chat as it was before that turn: the rejected answer is not the interface to change.
    const before = opts.reuse ? historyBefore(hist.current, turns, idx) : hist.current;
    const seen = serverMsgs(before);
    const previous = previousProgram(sel.runner ? before.slice(-20) : seen.slice(-6));
    const meta = {uid, previous, live: true, ...(fromUi ? {ctx, fromUi} : {})};
    const ac = new AbortController();
    // A stopped or failed answer is half written: it is never sent for correction.
    const halt = () => setTurns((all) => all.map((x) => (x.uid === uid ? {...x, live: false} : x)));
    ac.signal.addEventListener('abort', halt);
    const isStale = () => ac.signal.aborted || runId !== runSeq.current || runChatId !== chatIdRef.current;
    const finishCtl = () => { if (ctl.current === ac) { setBusy(false); ctl.current = null; } };
    const put = (nt) => {
      if (isStale()) return;
      t = nt;
      setTurns((all) => { const c = all.slice(); if (!c[idx] || c[idx].task !== task) return all; c[idx] = {...c[idx], task, files: sendFiles.map((f) => f.name), t}; return c; });
    };
    // A new message answers an open shop question by itself (typed 'preview', 'yes'): the old buttons go away.
    setTurns((all) => (opts.reuse ? all.map((x, i) => (i === idx && x.task === task ? {...x, ...meta, ...(sel.runner ? {own: true} : {}), ui: undefined, fixed: false} : x)) : [...all.map((x) => (x.t && x.t.shopAsk ? {...x, t: {...x.t, shopAsk: null}} : x)), {task, files: sendFiles.map((f) => f.name), t, ...meta, ...(sel.runner ? {own: true} : {})}]));
    setLimit(null); setRunAt(idx); setBusy(true);
    ctl.current = ac;
    pendingTurn = opts.reuse ? null : {
      id: runChatId, controller: ac,
      message: {role: 'user', content: task, interrupted: true, ...(ctx ? {ctx} : {}),
        ...(sendFiles.length > 0 || before.some((x) => x.hadFiles) ? {hadFiles: true} : {}), ...(sel.runner ? {own: true} : {})},
    };
    const payload = {genui: true, ...(fromUi ? {fromUi: true} : {}), mode: m, pod: !!opts.pod, cat, task: opts.send || (ctx ? buttonSend(task, ctx) : task), history: seen.slice(-6), askShop: true, shopState: shopStateOf(hist.current, location.origin), lang: task.length > 3 ? lang(task) : '', memo: memo.current.text, ui: window.__LANG === 'uk' ? 'uk' : '', providers: picked, files: sendFiles, ai: aiBlock(), ...(opts.plugin ? {plugin: opts.plugin} : {})};
    const rid = opts.long && !opts.reuse && !sel.runner ? crypto.randomUUID() : '';
    if (rid) startLong(idx, payload, rid);
    let res;
    const onEv = (ev) => put(applyEv(t, ev));
    // A model from an AI login answers in this page (docs/adr/0003): the message must never reach chat's server or another AI.
    const ask = async () => {
      if (!sel.runner) return runTask(rid ? {...payload, rid} : payload, onEv, ac.signal);
      if (sel.gone) { onEv({type: 'error', error: sel.gone, kind: 'other'}); return {status: 200}; }
      if (sendFiles.length) { onEv({type: 'error', error: sel.name + ' cannot read files here yet. Remove the file, or choose another AI.', kind: 'other'}); return {status: 200}; }
      const mod = await openui();
      let how = '';
      try { how = mod?.loginInstructions({task: payload.task, current: previous}) || ''; } catch (e) { /* the login answers in plain words */ }
      return runWithLogin(sel, loginMessages(before, payload.task, how), onEv, ac.signal);
    };
    try { res = await ask(); }
    catch (e) { res = {status: e.name === 'AbortError' ? 0 : -1}; if (res.status === -1 && !isStale()) put({...t, error: {message: 'Could not reach Chat. Check your connection and try again.', kind: 'busy'}}); }
    finishCtl();
    if (isStale()) return;
    if (res.status === -1 || t.error) halt();
    if (res.status === 401) {
      // Keep the task (and its files) so it runs on its own once the visitor is back from GitHub sign-in, as on /classic.
      // Plain text we read back into the composer: control characters are dropped first, so only text lands in storage.
      if (!fromUi) try { sessionStorage.setItem('chat_pending', String(task).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 8000)); if (sendFiles.length) sessionStorage.setItem('chat_pending_files', JSON.stringify(sendFiles)); } catch (e) { /* storage blocked or files too big */ }
      setTurns(dropTurn); setNotice('Sign in with GitHub to run tasks.'); return; }
    if (res.status === 429) { refused(res.body); return; }
    // No cloud computer connected: run the task on the small Linux in this tab, as /classic does. If the tab cannot start it,
    // the card to connect a computer is shown instead.
    // The model asked for a computer mid-answer (needcomputer): start it at once, with no button to press first.
    if ((res.status === 409 || (res.status === 200 && t.needPod)) && podOk()) {
      setBusy(true); ctl.current = ac;
      put({...t, needPod: false, status: 'Starting a computer in this tab'});
      const podReady = await getPod().then(() => true, () => false);
      if (isStale()) { finishCtl(); return; }
      if (podReady) {
        try { res = await runInBrowser(payload, (ev) => put(applyEv(t, ev)), ac.signal); }
        catch (e) { res = {status: e.name === 'AbortError' ? 0 : -1}; }
      }
      finishCtl();
      if (isStale()) return;
      if (res.status === -1 || t.error) halt();
      if (res.status === -1) { put({...t, error: {message: 'The computer in this tab stopped before the task finished. Try again.', kind: 'busy'}}); return; }
      if (res.status === 429) { refused(res.body); return; }
    }
    if (res.status === 409) { put({...t, needPod: true}); return; }
    if (res.status && res.status !== 200) { put({...t, error: {message: (res.body && res.body.error) || 'Something went wrong.', kind: 'other'}}); return; }
    if (sel.runner && t.error) return; // refused or failed: not part of the conversation
    if (previous && hasUi(shownText(t))) {
      setBusy(true); ctl.current = ac;
      const merged = await settle(shownText(t), previous);
      if (merged !== shownText(t)) put({...t, answer: merged});
      finishCtl();
      if (isStale()) return;
    }
    const own = sel.runner ? {own: true} : {};
    // The history is a conversation in order: a retried older turn already has its place in it, so nothing is appended.
    if (!older) {
      const reply = shownText(t);
      // A retried newest turn replaces its old answer, so a reopened chat does not bring the rejected one back. A retry
      // that gave nothing keeps what was there.
      const kept = opts.reuse && before !== hist.current;
      if (kept && reply) hist.current = before.slice();
      const hadFiles = sendFiles.length > 0 || before.some((x) => x.hadFiles);
      if (!kept || reply) hist.current.push({role: 'user', content: task, ...(ctx ? {ctx} : {}), ...(hadFiles ? {hadFiles} : {}), ...own});
      if (reply) hist.current.push({role: 'assistant', content: capAnswer(reply), ...(hasUi(reply) ? {uid} : {}), ...own});
    }
    persist(runChatId); roll();
  };
  // A button inside an answer. The turn of a login keeps its words with a login.
  const press = (uid, action) => {
    const {busy, turns, sel} = getState();
    const x = turns.find((y) => y.uid === uid), b = buttonTurn(action);
    if (!x || !b || busy) return Promise.resolve();
    if (x.own && !sel.runner) { setNotice(LOGIN_NO.retry); return Promise.resolve(); }
    return run(b.task, b.opts);
  };

  // One automatic correction, for the latest turn made in this page. Errors [] means the interface recovered by itself.
  const recovered = new Set(), tried = new Set();
  const correct = async (uid, i, errors) => {
    const key = uid + ':' + i;
    if (!errors?.length) { recovered.add(key); return; }
    recovered.delete(key);
    const latest = () => {
      const {busy, turns} = getState();
      const x = turns[turns.length - 1];
      return !busy && x?.uid === uid && x.live ? x : null;
    };
    const x = latest(), list = fixable(errors);
    if (!x || x.fixed || tried.has(uid) || !list.length) return;
    const {sel, aiBlock} = getState();
    // A login turn is corrected by the login, any other by the server. Neither sees the other's.
    if (!!x.own !== !!sel.runner || sel.gone) return;
    const program = programAt(shownText(x.t), i);
    if (!program) return;
    tried.add(uid);
    setTurns((all) => all.map((y) => (y.uid === uid ? {...y, fixed: true} : y)));
    const chat = chatIdRef.current;
    const ac = new AbortController();
    fixCtl = ac;
    try {
      const mod = await openui();
      if (!mod || ac.signal.aborted) return;
      let patch = '';
      if (x.own) {
        let reply = '', failed = false;
        const how = mod.loginInstructions({task: x.task, current: program});
        await runWithLogin(sel, [{role: 'user', content: fixRequest(list) + how}], (ev) => { if (ev.type === 'delta') reply += ev.text; else if (ev.type === 'error') failed = true; }, ac.signal);
        if (!failed) patch = programFromReply(reply);
      } else patch = programFromReply((await fixUi({program, errors: list, ai: aiBlock(), lang: lang(x.task)}, ac.signal)) || '');
      const now = latest();
      if (!patch || !now || chat !== chatIdRef.current || recovered.has(key) || programAt(shownText(now.t), i) !== program) return;
      const answer = replaceBlock(shownText(now.t), i, mod.merge(program, patch));
      setTurns((all) => all.map((y) => (y.uid === uid ? {...y, t: {...y.t, answer}} : y)));
      const at = hist.current.findIndex((m) => m.uid === uid);
      if (at >= 0) { hist.current[at] = {...hist.current[at], content: capAnswer(answer)}; persist(chat); }
    } catch (e) { /* the correction is best-effort */ }
  };
  return {persist, newChat, run, settle, press, correct, saveState, flush, saveOnLeave};
}

export default function App({scheme = 'system', setScheme = () => {}}) {
  const [sel, setSel] = useState(() => {
    try {
      const v = sessionStorage.getItem('chat_model');
      const m = (BOOT.models || []).find((x) => x.id === v);
      if (m) return m;
      const gone = v && loginGone(v);
      if (gone) return gone;
      if (v && v.startsWith('or:')) return {id: v, name: v.slice(3).split('/').pop(), provider: 'openrouter', providerName: 'OpenRouter', free: false, key: 'openrouter', model: v.slice(3)};
    } catch (e) { /* storage blocked */ }
    return (BOOT.models || []).find((m) => m.free) || WOLF;
  });
  const [connected, setConnected] = useState(BOOT.connected || []);
  const [picked, setPicked] = useState([]);
  const [talk, setTalk] = useState(false);
  // A ?voice=1 link (also true or talk) opens voice talk. A browser lets the page use the speaker and microphone only after a
  // tap, so a note asks for one and the first tap anywhere opens it, as /classic does (#364). A tap on Voice talk opens it anyway.
  const [voiceNote, setVoiceNote] = useState(() => { try { return wantsVoice(location.search); } catch (e) { return false; } });
  useEffect(() => {
    if (!voiceNote) return undefined;
    const first = (e) => { setVoiceNote(false); if (e.target && e.target.closest && e.target.closest('[aria-label="Voice talk"], .earth-talk')) return; setTalk(true); };
    document.addEventListener('pointerdown', first, {once: true});
    return () => document.removeEventListener('pointerdown', first);
  }, []);
  const [mdlOpen, setMdlOpen] = useState(false);
  // The settings dialog opens from the header, the side list, or straight from /settings and /reviews.
  const [setOpen, setSetOpen] = useState(() => /^\/(settings|reviews)$/.test(location.pathname));
  const [setSec, setSetSec] = useState(() => { const q = new URLSearchParams(location.search), h = location.hash.slice(1); return location.pathname === '/reviews' && !q.get('ok') && !h ? 'github' : q.get('ok') ? 'ai' : settingsSection(h === 'account' ? 'profile' : h || q.get('section')); });
  const openSettings = (sec) => { if (sec) setSetSec(sec); setSetOpen(true); };
  const closeSettings = () => { setSetOpen(false); if (/^\/(settings|reviews)$/.test(location.pathname)) { try { history.replaceState(null, '', '/'); } catch (_) {} } };
  // The settings dialog (outside React) asks for the AI picker with this event.
  useEffect(() => { const open = () => setMdlOpen(true); window.addEventListener('flisk:model', open); return () => window.removeEventListener('flisk:model', open); }, []);
  const [pcOpen, setPcOpen] = useState(false);
  const [explain, setExplain] = useState(false);
  const [caption, setCaption] = useState('');
  // The composer has no mode picker: the Jev router decides from the words whether it is a question, a site, a picture or a video.
  const mode = 'ask';
  const [turns, setTurns] = useState([]); // [{task, files, t}]
  const turnsRef = useRef(turns); turnsRef.current = turns;
  const readerRef = useRef(null);
  const getReader = () => (readerRef.current ||= createReader());
  useEffect(() => () => readerRef.current?.stop(), []);
  useEffect(() => { document.documentElement.classList.toggle('chatting', turns.length > 0); }, [turns.length]);
  const [busy, setBusy] = useState(false);
  // The turn being written, which a retry can make an older one.
  const [runAt, setRunAt] = useState(-1);
  const [value, setValue] = useState('');
  const [files, setFiles] = useState([]);
  const filesRef = useRef(files); filesRef.current = files;
  const [limit, setLimit] = useState(null);
  const [notice, setNotice] = useState('');
  const [plugOpen, setPlugOpen] = useState(false);
  const [plugTab, setPlugTab] = useState('all');
  const [plusOpen, setPlusOpen] = useState(false);
  const plusUsage = useUsage(plusOpen);
  const [iconsOpen, setIconsOpen] = useState(false);
  const [iconsFile, setIconsFile] = useState(null);
  const [heicOpen, setHeicOpen] = useState(false);
  const [shopStore, setShopStore] = useState('');
  const [shopMake, setShopMake] = useState(null); // {turn, spec}: chat asked about a Thor store and the person chose Connect now
  const [shopBusy, setShopBusy] = useState(false);
  const [heicFiles, setHeicFiles] = useState([]);
  const [signPdfOpen, setSignPdfOpen] = useState(false);
  const [signPdfFile, setSignPdfFile] = useState(null);
  // How the person wants the answer: Quick (default), Ask me first, Take your time. docs/adr/0002.
  const [answer, setAnswerRaw] = useState(() => { try { const v = sessionStorage.getItem('chat_answer'); return ['fast', 'ask', 'long'].includes(v) ? v : 'fast'; } catch (e) { return 'fast'; } });
  const setAnswer = useCallback((v) => { setAnswerRaw(v); try { sessionStorage.setItem('chat_answer', v); } catch (e) { /* storage blocked */ } }, []);
  const [palette, setPalette] = useState(false);
  const closePalette = useCallback(() => setPalette(false), []);
  useEffect(() => { const sl = readSlash(value); if (sl && sl.answer !== answer) setAnswer(sl.answer); }, [value]);
  const [asking, setAsking] = useState(null); // {task, files} waiting for the three answers
  const held = useHeldModifier();
  useAnswerKeys(setAnswer, useCallback(() => setPalette((o) => !o), []));
  const [studio, setStudio] = useState(false), studioFrame = useRef(null); // the Studio plugin beside the chat: false, or the Studio view it shows
  const [panel, setPanel] = useState(''); // the published page open in the side panel (#438)
  const [chats, setChats] = useState(loadChats);
  const [chatId, setChatId] = useState(() => 'c' + Date.now());
  const chatIdRef = useRef(chatId);
  const runSeq = useRef(0);
  const [filter, setFilter] = useState('');
  const hist = useRef([]);
  const memo = useRef({text: '', n: 0, busy: false});
  // Embedded in grow.flisk.si or founder.flisk.si: the page sends what it shows (a plan, a business) and some things worth asking.
  // The context seeds the chat's memory, so every answer knows it; the suggestions rotate in the box as the placeholder.
  // 'chat:fill' puts a question in the box for the person to send (never sends it). Only these two sites may talk to the embed.
  const [hints, setHints] = useState([]);
  const [hintAt, setHintAt] = useState(0);
  useEffect(() => {
    if (!BOOT.embed) return undefined;
    const on = (e) => {
      if (!EMBED_PARENTS.includes(e.origin) || !e.data) return;
      if (e.data.type === 'chat:fill') { setValue(String(e.data.text || '').slice(0, 500)); return; }
      if (e.data.type !== 'grow:context' && e.data.type !== 'chat:context') return;
      const c = String(e.data.context || '').slice(0, 1500);
      if (c) memo.current = {...memo.current, text: c};
      if (Array.isArray(e.data.suggestions)) setHints(e.data.suggestions.map((x) => String(x).slice(0, 80)).filter(Boolean).slice(0, 8));
    };
    addEventListener('message', on);
    // The page that framed us is one of these; a message to the other origin is simply not delivered.
    if (parent !== window) for (const o of EMBED_PARENTS) parent.postMessage({type: 'chat:ready'}, o);
    return () => removeEventListener('message', on);
  }, []);
  useEffect(() => { if (hints.length < 2) return undefined; const t = setInterval(() => setHintAt((n) => n + 1), 4000); return () => clearInterval(t); }, [hints]);
  const ctl = useRef(null);
  const fileIn = useRef(null);
  // Ready to type on open. ChatComposerInput ignores autoFocus on its editor, so focus it through its handle.
  // Not on touch screens, where focus would pop the keyboard up over the page.
  const composerInput = useRef(null);
  useEffect(() => keepComposerFocused(() => composerInput.current, { touch }), []);
  const pendingSend = useRef(null);
  const [sendNow, setSendNow] = useState(0);
  useEffect(() => { if (sendNow && pendingSend.current) { const q = pendingSend.current; pendingSend.current = null; void submit(q); } }, [sendNow]);
  // A link with ?q= opens with the question in the box (see linkQuestion). The address is cleaned up after it is read.
  useEffect(() => {
    try {
      const { q, rest, found, submit: wantsSend } = linkQuestion(location.search);
      if (!found) return;
      history.replaceState(history.state, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
      if (q.trim()) setValue(q);
      // submit=1 sends it at once, but only when the server marked the visit trusted (a listed Flisk page or the Flisk browser's Ask row).
      // It is sent from an effect after the next render, not from here: a #chat=<id> link restores a saved chat in this same mount,
      // and this closure's submit still has the empty first chat.
      if (q.trim() && wantsSend && BOOT.autoSubmit) { pendingSend.current = q; setSendNow(1); }
    } catch (e) { /* no URL API: the box stays empty */ }
  }, []);
  const ctx = {on: explain, show: setCaption};
  useKeyboardViewport();
  // A task is running: ask before the tab is closed or reloaded, as /classic does (#352).
  useEffect(() => {
    if (!busy) return undefined;
    const stay = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', stay);
    return () => window.removeEventListener('beforeunload', stay);
  }, [busy]);

  const toast = useToast();
  // The phone chat drawer. Declared before the runner below, which takes setNavOpen at render time (TDZ otherwise: blank page).
  const [navOpen, setNavOpen] = useState(false);
  const runnerRef = useRef(null);
  const stateRef = useRef(null);
  const persist = useCallback((id) => runnerRef.current.persist(id), []);

  const aiBlock = () => {
    if (sel.runner) return {vision: false, ai: 'login', key: '', model: ''}; // no such AI on the server, so it refuses instead of using another
    const prov = sel.free ? 'wolf' : sel.key;
    const m = sel.free ? sel.model : sel.model || modelFor(sel.key);
    const vision = !sel.free && (sel.key !== 'openrouter' || sel.sees !== false);
    return {vision, ai: prov, key: sel.free ? '' : keyFor(sel.key), model: m};
  };

  const roll = async () => {
    const h = hist.current, upto = h.length - 6, m = memo.current;
    const msgs = serverMsgs(h.slice(m.n, Math.max(m.n, upto)));
    if (sel.runner || m.busy || upto - m.n < 6 || !msgs.length) return;
    m.busy = true;
    try {
      const r = await fetch('/api/memo', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({memo: m.text, msgs, ai: aiBlock()})});
      const b = await r.json().catch(() => ({}));
      if (r.ok && b.memo) {m.text = b.memo; m.n = upto;}
    } catch (e) { /* the summary is best-effort */ }
    m.busy = false;
  };

  // Take your time: the plain request answers first; this second request works longer and fills a pill under the answer.
  const longCtl = useRef([]);
  const startLong = useCallback((idx, payload, rid) => {
    const ac = new AbortController(); longCtl.current.push(ac);
    let lt = newTurn(payload.task);
    const putL = (nt, state, limit) => { if (ac.signal.aborted) return; lt = nt; setTurns((all) => { const c = all.slice(); if (c[idx]) c[idx] = {...c[idx], long: {t: lt, state, ...(limit ? {limit} : {})}}; return c; }); };
    putL(lt, 'cook');
    runTask({...payload, task: frame(payload.task, 'long'), ...(rid ? {longOf: rid} : {})}, (ev) => putL(applyEv(lt, ev), 'cook'), ac.signal)
      .then(async (res) => {
        const answer = await runnerRef.current.settle(shownText(lt), previousProgram(payload.history));
        if (answer !== shownText(lt)) lt = {...lt, answer};
        if (!ac.signal.aborted) putL(lt, res.status && res.status !== 200 ? 'error' : 'done', res.status === 429 ? limitInfo(res.body, payload.task) : undefined);
      })
      .catch(() => { if (!ac.signal.aborted) putL(lt, 'error'); });
  }, []);
  const switchLong = (i) => {
    setTurns((all) => { const c = all.slice(); const x = c[i]; if (x && x.long && x.long.state === 'done') c[i] = {...x, t: x.long.t, ui: undefined, long: {...x.long, switched: true}}; return c; });
    const x = turns[i], reply = x && x.long ? shownText(x.long.t) : '';
    if (reply && i === turns.length - 1 && hist.current.length && hist.current[hist.current.length - 1].role === 'assistant') {
      const {ui: _old, uid: _uid, ...last} = hist.current[hist.current.length - 1];
      hist.current[hist.current.length - 1] = {...last, content: capAnswer(reply), ...(hasUi(reply) && x.uid ? {uid: x.uid} : {})};
    }
  };
  stateRef.current = {busy, mode, turns, value, files, picked, sel, startLong, roll, aiBlock};
  runnerRef.current ||= createChatRunner({
    hist, memo, ctl, longCtl, runSeq, chatIdRef, readerRef,
    getState: () => stateRef.current,
    setTurns, setChatId, setLimit, setBusy, setRunAt, setPanel, setNavOpen, setNotice, setChats, setFiles, setValue,
  });
  const run = useCallback((task, opts = {}) => runnerRef.current.run(task, opts), []);

  // The answer to chat's question before a shop is built. The shop is made on the server from the spec chat showed (never from the
  // page's own words), already attached to a public store, or as a preview. The link goes into the chat history so chat does not ask again.
  const shopMade = (turn, r) => {
    setShopMake(null);
    setTurns((all) => all.map((x, i) => (i === turn ? {...x, t: {...x.t, shopAsk: null, answer: '', link: r.url, shopMade: r.source}} : x)));
    hist.current.push({role: 'assistant', content: 'Your shop: ' + r.url});
    persist(chatIdRef.current); void roll();
  };
  const shopAnswer = async (turn, spec, how) => {
    if (how === 'connect') { setShopMake({turn, spec}); return; }
    setShopBusy(true);
    const r = await createShop(spec, null);
    setShopBusy(false);
    if (r.ok) shopMade(turn, r); else setNotice(r.error);
  };

  const [dictating, setDictating] = useState(false);
  // Plugin studio.heic: "convert to jpeg" (spoken or typed, or picked in Plugins) opens the in-browser HEIC-to-JPEG converter.
  const openHeic = (fs = filesRef.current) => {
    const imgs = (fs || []).filter((f) => f && f.b64 && isConvertibleFile(f));
    setHeicFiles(imgs);
    setHeicOpen(true);
    return imgs;
  };
  const toHeic = (text, fs = filesRef.current) => {
    if (!parseHeicCommand(text)) return false;
    const imgs = openHeic(fs);
    if (imgs.length) { setFiles([]); setNotice('Convert HEIC to JPEG: ' + imgs.map((f) => f.name).join(', ')); }
    else if ((fs || []).length) setNotice('Attach a HEIC, HEIF, or image file to convert to JPEG.');
    return true;
  };
  const isPdfFile = (f) => !!(f && f.b64 && (f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '')));
  const openSignPdf = (fs = filesRef.current) => {
    const pdf = (fs || []).find(isPdfFile) || null;
    setSignPdfFile(pdf);
    setSignPdfOpen(true);
    return pdf;
  };
  // Spoken or typed "sign this" opens the Sign a PDF tool directly (with the attached PDF, if any).
  const toSignPdf = (text, fs = filesRef.current) => {
    if (!parseSignPdfCommand(text)) return false;
    const pdf = openSignPdf(fs);
    if (pdf) { setFiles([]); setNotice('Sign a PDF: ' + pdf.name); }
    else if ((fs || []).length) setNotice('Attach a PDF file to sign.');
    else setNotice('Sign a PDF');
    return true;
  };
  // With Studio open, "remove the background", "crop to square", "make it an instagram story" or "make a meme", spoken or typed, goes to the editor, not to the chat.
  const isImageFile = (f) => !!(f && f.b64 && (/^image\//.test(f.type || '') || /\.(png|jpe?g|webp|gif|svg|bmp|ico|avif)$/i.test(f.name || '')));
  const openIcons = (fs = filesRef.current) => {
    const img = (fs || []).find(isImageFile) || null;
    setIconsFile(img);
    setIconsOpen(true);
    return img;
  };
  // Spoken or typed "make icons from this" opens the Favicon and app icon set tool directly (with the attached image, if any).
  const toIcons = (text, fs = filesRef.current) => {
    if (!parseIconCommand(text)) return false;
    const img = openIcons(fs);
    if (img) { setFiles([]); setNotice('Favicon and app icon set: ' + img.name); }
    else if ((fs || []).length) setNotice('Attach a PNG, JPEG, WebP, or SVG image to make icons from.');
    return true;
  };
  const toStudio = (text) => {
    const c = isEditor(studio) && parseStudioCommand(text);
    if (!c || c.cmd === 'makeIcons' || c.cmd === 'ocr') return false;
    return sendToStudio(studioFrame.current, c);
  };
  const isPhoto = (f) => !!(f && f.b64 && /^image\//.test(f.type || ''));
  // Spoken or typed "describe this photo" calls the chat.alt-text plugin directly when a photo is attached.
  const toChatPlugin = (text, fs = filesRef.current, {fromVoice = false} = {}) => {
    const c = parseChatCommand(text);
    if (!c) return false;
    if (c.cmd === 'altText') {
      if (!fs.some(isPhoto)) {
        if (fromVoice) setValue(text);
        setNotice('Attach a photo first (+ -> Attach files), then send "' + text + '".');
        return true;
      }
      setValue(''); setFiles([]);
      run(text, {files: fs, plugin: 'chat.alt-text'}).catch(() => {});
      return true;
    }
    return false;
  };
  const onStudioReply = useCallback((r) => setNotice('Studio: ' + r.note), []);
  // Plugin chat.history-search: "find what I asked about pdfs" searches saved chats in this browser without hitting the API.
  const runHistorySearch = useCallback((query, originalText = '') => {
    const q = String(query || '').trim();
    if (!q) {
      setValue('find what I asked about ');
      setNotice('Type a topic to search your chat history, e.g. "find what I asked about pdfs".');
      return true;
    }
    const current = chats.find((c) => c.id === chatId);
    const pool = hist.current.length
      ? [{...current, id: chatId, at: Date.now(), title: current?.title || chatTitle(hist.current), msgs: hist.current.slice(-40), memo: memo.current.text, memoN: memo.current.n}, ...chats.filter((c) => c.id !== chatId)]
      : chats;
    const results = searchChatHistory(pool.map(plainChat), q).map((r) => ({...r, chat: pool.find((c) => c.id === r.id) || r.chat}));
    setFilter(results.length ? q : '');
    setNotice(results.length ? 'Found ' + results.length + (results.length === 1 ? ' matching chat.' : ' matching chats.') : 'No past chats matched "' + q + '".');
    setTurns((all) => [...all, {task: originalText || 'find what I asked about ' + q, files: [], t: {...newTurn(originalText || q), answer: formatHistorySummary(q, results), status: 'Done', historyResults: results}}]);
    return true;
  }, [chats, chatId]);
  // Connectors: a ready one (GitHub, Linear, web search, maps) is run by the server and its answer replaces the placeholder; a
  // coming-soon one (Slack, Drive, Notion) says it is not connected, instead of letting the model pretend it can.
  const toConnector = (text) => {
    const c = parseConnectorCommand(text);
    if (!c || sel.runner) return false; // with an AI login the words go to the login, not to a connector
    setValue('');
    const cid = 'c' + Date.now() + Math.random().toString(36).slice(2, 6);
    const show = (answer, pending) => setTurns((all) => all.map((x) => (x.cid === cid ? {...x, t: {...x.t, answer, pending: pending || null}} : x)));
    setTurns((all) => [...all, {cid, task: text, files: [], t: {...newTurn(text), answer: c.live ? connectorWorking(c) : connectorReply(c), status: 'Done'}}]);
    if (c.live) runLiveConnector(c).then((r) => { show(r.text, r.pending); if (r.needs === 'linear') setNotice('Add your Linear key in Settings, Connectors.'); }).catch(() => {});
    return true;
  };
  const toPluginPhrase = (text) => {
    const c = !sel.runner && parsePluginPhrase(text, {studio});
    if (!c) return false;
    setValue('');
    if (c.view) setStudio(c.view);
    setTurns((all) => [...all, {task: text, files: [], t: {...newTurn(text), answer: c.answer, status: 'Done'}}]);
    return true;
  };
  const toHistorySearch = (text) => {
    const c = parseHistorySearchCommand(text);
    return !!c && runHistorySearch(c.query, text);
  };
  // Plugin studio.ocr: when a photo or PDF is attached, "read the text" (typed or spoken) reads text from it directly.
  const toOcr = (text, fs = filesRef.current) => {
    if (!parseOcrCommand(text)) return false;
    const targets = fs.filter((f) => isPhotoFile(f) || isPdfFile(f));
    if (!targets.length) return false;
    setValue(''); setFiles([]);
    run(text, {files: fs, plugin: 'studio.ocr'}).catch(() => {});
    return true;
  };
  // Plugin voice.read-aloud: "read it to me" (spoken or typed) reads the latest result aloud instead of sending a task.
  const readResult = useCallback(() => {
    if (stateRef.current?.sel?.runner) { setNotice(LOGIN_NO.voice); return; }
    const words = resultText(turnsRef.current);
    if (!words) { setNotice('No result to read aloud yet.'); return; }
    setNotice('Reading result aloud…');
    getReader().speak(words, {onEnd: () => setNotice((n) => (n === 'Reading result aloud…' ? '' : n))});
  }, []);
  const toReadAloud = (text) => { if (!isReadAloudCommand(text)) return false; readResult(); return true; };
  // Plugin voice.commands: "hey flisk" (spoken or typed) opens Voice talk or runs a chat command.
  const runVoiceCommand = (c) => {
    switch (c.cmd) {
      case 'talk': setTalk(true); return true;
      case 'dictate': void dictate(); return true;
      case 'newChat': newChat(); setNotice('Started a new chat.'); return true;
      case 'plugins': setPlugOpen(true); return true;
      case 'studio': setStudio('editor'); return true;
      case 'closeStudio': setStudio(false); return true;
      case 'settings': openSettings('usage'); return true;
      case 'model': setMdlOpen(true); return true;
      case 'computers': setPcOpen(true); return true;
      case 'attach': fileIn.current && fileIn.current.click(); return true;
      case 'readAloud': readResult(); return true;
      case 'explain': setExplain((e) => !e); setCaption(''); return true;
      case 'scheme': setScheme(c.scheme); setNotice('Look: ' + (LOOKS[c.scheme] || c.scheme)); return true;
      case 'stop': readerRef.current?.stop(); ctl.current && ctl.current.abort(); dict.current?.stop(); setNotice('Stopped.'); return true;
      case 'task': run(c.task).catch(() => {}); return true;
      default: return false;
    }
  };
  const dict = useRef(null);
  // Voice typing: record, and when you tap again the words are written into the box (the same /api/transcribe as before).
  const dictate = async () => {
    const rdr = getReader();
    if (dict.current) { if (!rdr.isSpeaking()) rdr.unlock(); dict.current.stop(); return; }
    if (sel.runner) { setNotice(LOGIN_NO.voice); return; }
    if (!BOOT.login) { setNotice('Sign in with GitHub to use your voice.'); return; }
    if (!navigator.mediaDevices || !window.MediaRecorder) { setNotice('This browser cannot record. Try Chrome, Safari, Edge or Firefox.'); return; }
    if (!rdr.isSpeaking()) rdr.unlock();
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true}}); } catch (e) { setNotice('The microphone is blocked. Allow it for this site and try again.'); return; }
    const chunks = [];
    const r = new MediaRecorder(stream);
    const timer = setTimeout(() => { if (r.state !== 'inactive') r.stop(); }, 120000);
    r.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    r.onstop = async () => {
      clearTimeout(timer); stream.getTracks().forEach((t) => t.stop()); dict.current = null; setDictating(false);
      const blob = new Blob(chunks, {type: r.mimeType || 'audio/webm'});
      if (blob.size < 800) return;
      try {
        const audio = await new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(',')[1] || ''); f.onerror = () => no(f.error); f.readAsDataURL(blob); });
        const res = await fetch('/api/transcribe', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({audio, type: blob.type, part: true})});
        const b = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(b.error || 'Voice answered ' + res.status);
        const text = String(b.text || '').trim();
        const vc = text && parseVoiceCommand(text);
        if (text && toHeic(text, filesRef.current)) { /* openHeic opens the converter dialog */ }
        else if (text && toSignPdf(text, filesRef.current)) { /* openSignPdf opens the Sign a PDF dialog */ }
        else if (text && toIcons(text, filesRef.current)) { /* openIcons opens the icon set dialog */ }
        else if (text && toOcr(text, filesRef.current)) { /* toOcr reads the attached file */ }
        else if (text && toStudio(text)) setNotice('Studio: ' + text);
        else if (text && !filesRef.current.length && toConnector(text)) { /* connectorReply says it is not connected */ }
        else if (text && !filesRef.current.length && toPluginPhrase(text)) { /* answered by chat */ }
        else if (text && toHistorySearch(text)) { /* runHistorySearch sets notice */ }
        else if (text && toReadAloud(text)) { /* readResult sets notice */ }
        else if (text && toChatPlugin(text, filesRef.current, {fromVoice: true})) {}
        else if (vc) runVoiceCommand(vc);
        else if (text) setValue((v) => (v ? v + ' ' : '') + text);
        else setNotice('I did not catch that. Try again.');
      } catch (e) { setNotice(String(e.message || e).slice(0, 160)); }
    };
    dict.current = {stop: () => { if (r.state !== 'inactive') r.stop(); }};
    r.start(); setDictating(true);
  };

  const submit = async (text) => {
    let task = (text || '').trim();
    if (!task && !files.length) return;
    if (toHeic(task, files)) { setValue(''); return; }
    if (toSignPdf(task, files)) { setValue(''); return; }
    if (toIcons(task, files)) { setValue(''); return; }
    if (!files.length && toStudio(task)) { setValue(''); return; }
    if (toOcr(task, files)) return;
    if (toChatPlugin(task, files)) return;
    if (!files.length && toConnector(task)) return;
    if (!files.length && toPluginPhrase(task)) return;
    if (!files.length && toHistorySearch(task)) { setValue(''); return; }
    if (!files.length && toReadAloud(task)) { setValue(''); return; }
    if (!files.length) {
      const vc = parseVoiceCommand(task);
      if (vc && vc.cmd !== 'task') { runVoiceCommand(vc); setValue(''); return; }
      if (vc && vc.cmd === 'task') task = vc.task;
    }
    const slash = readSlash(task);
    const picked1 = slash ? slash.answer : answer;
    const words = slash ? slash.rest.trim() : task;
    if (slash) setAnswer(slash.answer);
    if (!words && !files.length) { setValue(''); return; }
    const fs = files; setValue(''); setFiles([]);
    if (picked1 === 'ask') { setAsking({task: words, files: fs}); return; }
    run(words, {files: fs, send: picked1 === 'long' ? undefined : frame(words, picked1), long: picked1 === 'long'}).catch(() => {});
  };
  const startAsked = (answers) => { const a = asking; setAsking(null); if (a) run(a.task, {files: a.files, send: frame(a.task, 'ask', answers)}).catch(() => {}); };
  const skipAsked = () => startAsked([]);

  const pick = (what) => {
    if (what === 'setup-key' || what === 'choose-model' || what === 'change-provider' || what === 'change-model') setMdlOpen(true);
    else if (what === 'connect-computer') setPcOpen(true);
    else if (what === 'wolf') { setSel((BOOT.models || []).find((m) => m.free) || WOLF); }
    else if (what === 'openrouter') orStartLogin(typedTask(turns[turns.length - 1])).catch(() => {});
    else if (what === 'discord') window.open('https://discord.gg/flisk', '_blank', 'noopener,noreferrer');
    else if (what === 'retry' && turns.length) run(turns[turns.length - 1].task, {reuse: true}).catch(() => {});
  };
  pick.free = sel.free;

  const newChat = () => runnerRef.current.newChat();
  // Delete one past chat from this browser (#355). Deleting the open chat starts a new one.
  // No confirm box: the chat goes at once and a toast offers Undo for a few seconds.
  const dropChat = (c) => {
    const before = loadChats();
    const at = before.findIndex((x) => x.id === c.id);
    setChats(deleteChat(c.id));
    if (c.id === chatId) newChat();
    toast({body: 'Deleted "' + chatLabel(c) + '"', autoHideDuration: 8000, uniqueID: 'del-' + c.id,
      endContent: <Button label="Undo" size="sm" variant="ghost" onClick={() => { const back = restoreChat(loadChats(), before[at] || c, at); saveChats(back); setChats(back.slice(0, 30)); }} />});
  };
  const storeEdit = (fn) => { const next = fn(loadChats()); saveChats(next); setChats(next.slice(0, 30)); };
  const renameOne = (c, name) => storeEdit((l) => renameChat(l, c.id, name));
  const pinOne = (c) => storeEdit((l) => togglePin(l, c.id));
  const dupOne = (c) => { storeEdit((l) => duplicateChat(l, c.id)); toast({body: 'Duplicated "' + chatLabel(c) + '"'}); };
  const chatUrl = (c) => location.origin + location.pathname + '#chat=' + encodeURIComponent(c.id);
  const linkOne = (c) => { void copy(chatUrl(c)); toast({body: 'Link copied. It opens this chat in this browser.'}); };
  const tabOne = (c) => { window.open(chatUrl(c), '_blank', 'noopener'); };
  const openChat = (c) => { newChat(); const back = restoreTurns(c.msgs, newTurn, newId); hist.current = back.msgs; memo.current = {text: c.memo || '', n: c.memoN || 0, busy: false}; chatIdRef.current = c.id; setChatId(c.id);
    setTurns(back.turns); };
  useEffect(() => {
    const out = () => {
      const id = runnerRef.current.saveOnLeave();
      if (id) try { sessionStorage.setItem(INTERRUPTED_CHAT, id); } catch { /* storage blocked */ }
    };
    addEventListener('pagehide', out);
    return () => removeEventListener('pagehide', out);
  }, []);
  useEffect(() => {
    let interrupted = null;
    try {
      interrupted = sessionStorage.getItem(INTERRUPTED_CHAT);
      sessionStorage.removeItem(INTERRUPTED_CHAT);
    } catch { /* storage blocked */ }
    const m = /^#chat=(.+)$/.exec(location.hash);
    const id = m ? decodeURIComponent(m[1]) : interrupted;
    if (!id) return;
    const c = loadChats().find((x) => x.id === id);
    if (c) openChat(c);
  }, []);

  // Back from OpenRouter login: the key is saved, so run the task the visitor had typed.
  useEffect(() => {
    orFinishLogin().then((r) => { if (!r) return; if (r.error) setNotice('OpenRouter login failed: ' + r.error); else { setNotice(r.saved ? 'OpenRouter connected. Your key is saved in this browser.' : 'OpenRouter connected for this tab only (browser storage is blocked). It works until you reload.'); if (r.task) setValue(r.task); } }, () => {});
    let p = '', pf = [];
    try {
      p = sessionStorage.getItem('chat_pending') || '';
      pf = JSON.parse(sessionStorage.getItem('chat_pending_files') || '[]');
      sessionStorage.removeItem('chat_pending'); sessionStorage.removeItem('chat_pending_files');
    } catch (e) { /* storage blocked */ }
    // Signed in now: run the task that was stopped by the sign-in, once. Signed out: put it back in the box.
    if (p && BOOT.login) run(p, {files: Array.isArray(pf) ? pf.slice(0, 3) : []}).catch(() => {});
    else if (p) setValue(p);
  }, []);
  useEffect(() => { if (talk && sel.runner) { setTalk(false); setNotice(LOGIN_NO.voice); } }, [talk, sel]);
  useEffect(() => { try { sessionStorage.setItem('chat_model', sel.id); } catch (e) { /* storage blocked */ } }, [sel]);

  const attach = async (list) => {
    // What fits is attached; each file turned away or left out is named with the reason, not dropped silently (#365).
    const {take, left, rejected} = planAttach(files, Array.from(list));
    const got = []; const unread = [];
    const at = chatIdRef.current;
    for (const f of take) {
      const r = await readFile(f); if (r.error) unread.push(r.error); else got.push({...r, size: f.size});
    }
    if (at !== chatIdRef.current) return; // the chat was switched while the files were being read
    const note = attachNotice({kept: got.map((x) => x.name), left, rejected: [...rejected, ...unread]});
    if (note) setNotice(note);
    if (got.length) setFiles((x) => [...x, ...got]);
  };
  // A guest (most visitors) sees what they get and three things to ask for, not six category names (the 74% bounce of 2026-11-22).
  const guestHome = !!BOOT.login && !!BOOT.anon;
  const starters = guestHome ? GUEST_STARTERS : (BOOT.cats || []).slice(0, 6);
  const used = connected.length ? connected.join(', ') : '';
  const pcLabel = picked.length ? picked.map((p) => (BOOT.providerNames || {})[p] || p).join(' + ') : 'Fleet auto';
  const shown = chats.filter((saved) => { const c = filter ? plainChat(saved) : saved; return !filter || matchesChat(c, filter); });
  const nameQuery = filter.trim().toLowerCase();
  const compact = useCompact();
  const groups = groupChats(shown);
  const flat = groups.flatMap((g) => g.chats);

  // Search is an inline box, not a browser prompt: it opens with the button or the key and closes with Esc.
  const [searching, setSearching] = useState(false);
  const searchOpen = searching || !!filter;
  useEffect(() => { if (searching) setTimeout(() => { const el = document.querySelector('.chat-search input'); if (el) el.focus(); }, 0); }, [searching]);
  const toggleSearch = () => { if (searchOpen) { setSearching(false); setFilter(''); } else setSearching(true); };
  const curChat = chats.find((c) => c.id === chatId);
  const goChat = (d) => {
    if (!flat.length) return;
    const at = flat.findIndex((c) => c.id === chatId);
    openChat(flat[Math.max(0, Math.min(flat.length - 1, (at < 0 ? (d > 0 ? -1 : flat.length) : at) + d))]);
  };
  const lastText = () => { const x = turns[turns.length - 1]; return x && x.t ? plainAnswer(shownText(x.t)) : ''; };
  // One place for every shortcut (keymap.js). ⌘ or Ctrl chords also work while typing in the box; plain Alt+arrows and
  // the delete chord do not, so they never eat text editing.
  useHotkeys([
    {keys: KEYS.newChat, allowInInputs: true, onPress: newChat},
    {keys: KEYS.search, allowInInputs: true, onPress: toggleSearch},
    {keys: KEYS.prevChat, onPress: () => goChat(-1)},
    {keys: KEYS.nextChat, onPress: () => goChat(1)},
    {keys: KEYS.pin, allowInInputs: true, isDisabled: !curChat, onPress: () => curChat && pinOne(curChat)},
    {keys: KEYS.del, isDisabled: !curChat, onPress: () => curChat && dropChat(curChat)},
    {keys: KEYS.copyLast, allowInInputs: true, onPress: () => { const t = lastText(); if (t && navigator.clipboard) navigator.clipboard.writeText(t).then(() => toast({body: 'Copied the last answer', autoHideDuration: 2000, uniqueID: 'copied'}), () => {}); }},
    {keys: KEYS.attach, allowInInputs: true, onPress: () => fileIn.current && fileIn.current.click()},
    {keys: KEYS.dictate, allowInInputs: true, onPress: dictate},
    {keys: KEYS.talk, allowInInputs: true, onPress: () => setTalk(true)},
    {keys: KEYS.model, allowInInputs: true, onPress: () => setMdlOpen(true)},
    {keys: KEYS.computers, allowInInputs: true, onPress: () => setPcOpen(true)},
    {keys: KEYS.plugins, allowInInputs: true, onPress: () => setPlugOpen(true)},
    {keys: KEYS.settings, allowInInputs: true, onPress: () => openSettings('usage')},
    {keys: KEYS.explain, allowInInputs: true, onPress: () => { setExplain((e) => !e); setCaption(''); }},
    {keys: KEYS.look, allowInInputs: true, onPress: () => setScheme(nextLook(scheme))},
    {keys: KEYS.stop, allowInInputs: true, isDisabled: !busy, onPress: () => ctl.current && ctl.current.abort()},
  ]);

  useEffect(() => {
    if (!notice || busy) return;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        readerRef.current?.stop();
        setNotice('');
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [notice, busy]);

  const side = (
        <SideNav collapsible
          header={<HStack gap={2} align="center"><Brand name="wolf" size={28} /><Text type="emphasized">Flisk Chat</Text></HStack>}
          topContent={<VStack gap={2}><Tip title="New chat" scene="model" keys={KEYS.newChat} text="Start a fresh chat. Your old chats stay in the list."><Button label="New chat" variant="secondary" icon={<Icon icon={PlusIcon} size="sm" />} isFullWidth endContent={compact ? undefined : <Kbd keys={KEYS.newChat} />} onClick={newChat} /></Tip>
            <Tip text="Find an older chat by a word you remember." keys={KEYS.search}><Button label={searchOpen ? 'Close search' : 'Search your chats'} variant="ghost" icon={<Icon icon={MagnifyingGlassIcon} size="sm" />} isFullWidth endContent={searchOpen || compact ? undefined : <Kbd keys={KEYS.search} />} onClick={toggleSearch} /></Tip>
            {searchOpen && <div className="chat-search" onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); toggleSearch(); } }}><TextInput label="Search your chats" isLabelHidden size="sm" autoFocus value={filter} onChange={setFilter} placeholder="Type a word. Esc closes." /></div>}</VStack>}
          footer={
            <HStack gap={2} align="center" justify="space-between" style={{width: '100%'}}>
              <HStack gap={2} align="center">
                <Avatar name={userLabel()} size="sm" tooltip={false} aria-hidden="true" />
                <Text type="supporting">{userLabel()}</Text>
              </HStack>
              {(!BOOT.login || BOOT.anon) && <Button label="Sign in with GitHub" variant="ghost" size="sm" href="/auth/start" />}
            </HStack>
          }>
          {groups.map((g) => (
            <SideNavSection key={g.id} title={g.title}>
              {g.chats.map((c) => <ChatRow key={c.id} chat={c} selected={c.id === chatId} nameMatch={!!nameQuery && String(c.name || '').toLowerCase().includes(nameQuery)} onOpen={openChat} onRename={renameOne} onPin={pinOne} onDuplicate={dupOne} onDelete={dropChat} onCopyLink={linkOne} onNewTab={tabOne} />)}
            </SideNavSection>
          ))}
          <SideNavSection title={shown.length ? undefined : 'Your chats'}>
            {!!BOOT.login && !BOOT.anon && <SideNavItem label="Reviews of your pull requests" href="/reviews" onClick={(e) => { e?.preventDefault?.(); openSettings('github'); }} />}
            {!shown.length && <Text type="supporting" color="secondary" style={{padding: 8}}>{filter ? 'No chat has that word.' : 'Nothing here yet. Your chats stay in this browser.'}</Text>}
          </SideNavSection>
        </SideNav>
  );
  // On phones the chats open in a drawer from the menu button in the top bar.
  const drawer = <MobileNav header="Your chats"><SideNavRenderContext value="drawer-content">{side}</SideNavRenderContext></MobileNav>;

  return (
    <ExplainContext.Provider value={ctx}>
    <div className="vv-root">
    {explain && <div className="caption" role="status">{caption || 'Explain mode: tap any dashed control to read what it does. Nothing will run.'}</div>}
    {notice && <Notice key={notice} onClose={() => { readerRef.current?.stop(); setNotice(''); }}>{notice}</Notice>}
    {voiceNote && <div className="caption voice-note" role="status">Tap anywhere to start talking</div>}
    <div className="sr-only" aria-live="polite" aria-atomic="true" data-testid="turn-status">{liveText(turns, busy)}</div>
    {turns.length > 0 && <h1 className="sr-only">{'Flisk Chat: ' + String(turns[0].task || 'files').slice(0, 80)}</h1>  /* the greeting h1 is gone once a chat has turns (#357) */}
    <input ref={fileIn} type="file" multiple hidden onChange={(e) => { void attach(e.target.files); e.target.value = ''; }} />
    {/* A custom top bar gets no automatic menu button, so it is placed here: without it phones cannot reach New chat or the chat list. */}
    <AppShell height="fill" mobileNav={{hasToggle: false, isOpen: navOpen, onOpenChange: setNavOpen, content: drawer}}
      topNav={BOOT.embed ? undefined : 
      <HStack gap={2} align="center" justify="space-between" wrap="wrap" className="chat-head" style={{padding: 'var(--spacing-2) var(--spacing-3)'}}>
        <HStack gap={1} align="center"><MobileNavToggle /></HStack>
        <HeaderEnd explain={explain} onExplain={() => { setExplain((e) => !e); setCaption(''); }} scheme={scheme} onLook={() => setScheme(nextLook(scheme))} onSettings={() => openSettings('usage')} />
      </HStack>
      }
      sideNav={BOOT.embed ? undefined : side}>
      <div className="chat-split">
      <div className={'earth-content' + (turns.length || limit ? '' : ' empty')} style={{display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, flex: 1, minWidth: 0}}>
      <ChatLayout style={{flex: 1, minHeight: 0}} density="spacious"
        composer={<>
          <ChatComposer className="one-row" drawer={asking ? <ChatComposerDrawer label="Questions"><AskFirst task={asking.task} onDone={startAsked} onSkip={skipAsked} /></ChatComposerDrawer>
              : palette ? <ChatComposerDrawer label="Commands"><AnswerMenu onClose={closePalette} onPick={setAnswer} actions={[
            {id: 'new', label: 'New chat', run: newChat},
            {id: 'plugins', label: 'Plugins', run: () => setPlugOpen(true)},
            {id: 'model', label: 'Choose AI model', run: () => setMdlOpen(true)},
            {id: 'computers', label: 'Choose computers', run: () => setPcOpen(true)},
            {id: 'attach', label: 'Attach files', run: () => fileIn.current && fileIn.current.click()},
            {id: 'dictate', label: 'Dictate', run: dictate},
            {id: 'talk', label: 'Voice talk', run: () => setTalk(true)},
            {id: 'settings', label: 'Settings and usage', run: () => openSettings('usage')},
          ]} /></ChatComposerDrawer>
              : held ? <ChatComposerDrawer label="Shortcuts"><ShortcutHints /></ChatComposerDrawer> : undefined} value={value} onChange={setValue} onSubmit={submit} onStop={() => ctl.current && ctl.current.abort()} isStopShown={busy} isDisabled={false}
            placeholder={PLACEHOLDER[answer] || 'Ask or build…'} {...(BOOT.embed && hints.length ? {placeholder: hints[hintAt % hints.length]} : {})}
            input={<ChatComposerInput handleRef={composerInput} triggers={SLASH} enterKeyHint={touch ? 'enter' : 'send'} onKeyDown={(e) => {
              if (touch && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); document.execCommand('insertLineBreak'); }
              else if (holdEnter(e, {busy, value})) { e.preventDefault(); setNotice('Wait for the answer or press Stop first. Your message is still in the box.'); }
            }} />}
            headerActions={
              <HStack gap={1} wrap="wrap" align="center">
                <Tip title="The + menu" text="Everything extra lives here. The AI works out whether you want an answer, a website, a video or a picture, so there is no mode to pick." scenes={[
                  {kind: 'dictate', label: 'Dictate', text: 'Speak your task, it turns into text.'},
                  {kind: 'talk', label: 'Voice talk', text: 'Talk out loud with the Flisk Oracle.'},
                  {kind: 'attach', label: 'Attach files', text: 'Drop up to 3 files, 5 MB in all.'},
                  {kind: 'computers', label: 'Choose computers', text: 'Pick which of your computers may run it.'},
                  {kind: 'model', label: 'Choose AI model', text: 'Use the free AI, or use your own key.'}]}><span><DropdownMenu
                  button={{label: 'More: model, computers, voice, attach', variant: 'ghost', size: 'sm', isIconOnly: true, icon: <Icon icon={PlusIcon} size="sm" />}}
                  isMenuOpen={plusOpen} onOpenChange={setPlusOpen} menuWidth={380} menuMaxHeight={640} presentation="adaptive"
                  header={<PlusHeader usage={plusUsage} named={!!BOOT.login && !BOOT.anon} onAsk={(t) => { setPlusOpen(false); setValue(t); focusComposerEnd(); }} onPick={(t) => { setPlusOpen(false); if (t.id === 'talk') setTalk(true); else if (t.id === 'computer') setPcOpen(true); else { setValue(t.ask); setTimeout(focusComposer, 0); } }} />}
                  footer={<PlusFooter free={brandOf(sel.provider) === 'wolf'} onDictate={() => { setPlusOpen(false); dictate().catch(() => {}); }} onComputers={() => { setPlusOpen(false); setPcOpen(true); }} onModel={() => { setPlusOpen(false); setMdlOpen(true); }} />}
                  items={[
                    {label: 'Attach files', description: <span>Up to 3 files, 5 MB in all</span>, icon: PaperClipIcon, endContent: kd(KEYS.attach, <Demo kind="attach" />), onClick: () => fileIn.current && fileIn.current.click()},
                    {label: 'Plugins', description: <span>{`Edit photos and PDFs, and more: ${PLUGINS.length} plugins, ${pluginReady} ready`}</span>, icon: PhotoIcon, endContent: kd(KEYS.plugins), onClick: () => { setPlugTab('all'); setPlugOpen(true); }},
                    {label: 'Connectors', description: <span>GitHub, Linear, web search, maps and more</span>, icon: LinkIcon, onClick: () => { setPlugTab('connect'); setPlugOpen(true); }},
                  ]} /></span></Tip>
                {files.map((f, i) => <Tip key={f.name + i} title="Attached file" scene="attach" text={'Sent with your message: ' + f.name + '.'}><span><Token label={f.name} onRemove={() => { setFiles(files.filter((_, j) => j !== i)); setTimeout(focusComposer, 0); }} /></span></Tip>)}
                {dictating && <Tip title="Listening" scene="dictate" text="Stops listening and writes what you said into the box."><span><Button label="Stop and write what I said" variant="primary" size="sm" icon={<Icon icon={MicrophoneIcon} size="sm" />} onClick={dictate} /></span></Tip>}
              </HStack>
            }
            footerActions={
              <HStack gap={1} align="center" wrap="wrap">
                <AnswerBar value={answer} onChange={setAnswer} />
                {brandOf(sel.provider) !== 'wolf' && <Tip brand={brandOf(sel.provider)} keys={KEYS.model} title="Which AI answers" scene="model" text={sel.runner ? 'Which AI answers: your own ' + sel.providerName + ' account.' : 'Which AI answers. The free AI costs nothing; your own key is sent per request and never stored.'} more="Tap to switch, paste your key, or pick a model. Claude and OpenAI use your own key, so you pay them directly."><span><Button label={sel.name} variant="ghost" size="sm" icon={<Brand name={brandOf(sel.provider)} />} onClick={() => setMdlOpen(true)} /></span></Tip>}
                {picked.length > 0 && <Tip brand="fleet" title="Where your app runs" scene="computers" text="Where your app runs. Fleet picks the cheapest of your connected computers." more="Tap to connect Daytona, Upstash, E2B or Isorun with a key."><span><Button label={pcLabel} variant="ghost" size="sm" icon={<Brand name={picked[0] || 'fleet'} />} onClick={() => setPcOpen(true)} /></span></Tip>}
              </HStack>
            }
          />
        </>}>
        <ChatMessageList>
          {!turns.length && (
            <ChatMessage sender="assistant" avatar={<Brand name="wolf" size={32} />}>
              <ChatMessageBubble variant="ghost"><VStack gap={1}>
                <Heading level={1} className="greet">{BOOT.embed ? 'Ask about what you see here' : !BOOT.login ? 'Make real websites and apps from a sentence' : guestHome ? 'Describe a website or app. Get a live link.' : 'What shall we make today?'}</Heading>
                <Markdown density="compact">{BOOT.embed ? (hints.length ? 'Pick a question or type your own.' : 'Type a question.') : BOOT.login ? (guestHome ? 'Free, no sign-up. Pick an example or type your own.' : 'Ask a question, or describe a website or app.') : 'Flisk Chat makes them on a computer that is yours. You can look around first.'}</Markdown>
              </VStack></ChatMessageBubble>
              {!BOOT.login && <ChatMessageBubble variant="ghost"><VStack gap={1}><Button label="Start free with GitHub" variant="primary" className="next-cta" data-next-cta="" href={HERO_SIGNIN} /><Text type="supporting">No card. Free to start.</Text></VStack></ChatMessageBubble>}
              {/* An embed shows what the host page suggests, never the general starters (Website, Small app, Video...). */}
              {(BOOT.embed ? hints.length > 0 : true) && <ChatMessageBubble variant="ghost"><HStack className="chips" gap={2} wrap="wrap">
                {BOOT.embed
                  ? hints.map((h) => <Button key={h} label={h} variant="secondary" size="sm" onClick={() => setValue(h)} />)
                  : starters.map((c) => <Tip key={c.label || c.id} title={c.label} brand="flisk" text={'Tap to try: ' + (c.prompt || c.label)} more="Flisk does the work and shows you the result in this chat."><Button label={c.label} variant="secondary" size="sm" onClick={() => setValue(c.prompt || c.label)} /></Tip>)}
              </HStack></ChatMessageBubble>}
            </ChatMessage>
          )}
          {turns.map((x, i) => (
            <div key={i}>
              <ChatMessage sender="user"><AnswerActions raw text={x.task} quoteLabel="Edit and resend" QuoteIcon={PencilSquareIcon} againLabel="Send again" onQuote={(txt) => { setValue(txt); setTimeout(focusComposer, 0); }} onAgain={(pod) => run(x.task, {pod: !!pod, reuse: true, at: i}).catch(() => {})}><ChatMessageBubble>{x.task}{x.files && x.files.length ? '\n📎 ' + x.files.join(', ') : ''}</ChatMessageBubble></AnswerActions></ChatMessage>
              <ChatMessage sender="assistant" avatar={<Brand name="wolf" size={32} />}>
                {busy && i === runAt && <Text type="supporting" color="secondary">{x.t.status}…</Text>}
                <Answer t={x.t} openUrl={panel} onPreview={setPanel} onOpenChat={openChat} onShopStore={setShopStore} onShopAsk={(how) => { if (x.t.shopAsk) shopAnswer(i, x.t.shopAsk, how).catch(() => {}); }} shopBusy={shopBusy} onQuote={(txt) => { setValue((v) => quoteText(txt) + v); setTimeout(focusComposer, 0); }} onAgain={(pod) => run(x.task, {pod: !!pod, reuse: true, at: i}).catch(() => {})} onPick={pick}
                  ui={{id: x.uid || chatId + ':' + i, streaming: busy && i === runAt, previous: x.previous, state: x.ui, tools: !x.own,
                    onSend: (a) => { runnerRef.current.press(x.uid, a).catch(() => {}); },
                    onState: (n, state) => runnerRef.current.saveState(x.uid, n, state),
                    onErrors: (n, errors) => { void runnerRef.current.correct(x.uid, n, errors); }}} />
                {x.long && <LongPill long={x.long} onSwitch={() => switchLong(i)} isLast={i === turns.length - 1} />}
              </ChatMessage>
            </div>
          ))}
          {limit && <ChatMessage sender="assistant" avatar={<Brand name="wolf" size={32} />}><LimitCard info={limit} task={limit.task} onPick={pick} /></ChatMessage>}
        </ChatMessageList>
      </ChatLayout>
      </div>
      {studio && <StudioPanel scheme={scheme} view={studio} frameRef={studioFrame} onClose={() => setStudio(false)} onReply={onStudioReply} />}
      {panel && <PagePanel url={panel} onClose={() => setPanel('')} onCopy={copy} />}
      </div>
    </AppShell>
    </div>
      <SettingsDialog open={setOpen} onClose={closeSettings} section={setSec} onSection={setSetSec} scheme={scheme} setScheme={setScheme} explain={explain} onExplain={() => { setExplain((e) => !e); setCaption(''); }} onModel={() => setMdlOpen(true)} />
      <PluginsDialog open={plugOpen} startTab={plugTab} onClose={() => setPlugOpen(false)} onStudio={setStudio} onSay={(t) => { setValue(t); focusComposerEnd(); }} onAltText={(p) => { if (files.some(isPhoto)) toChatPlugin(p.voice[0], files); else { setValue(p.voice[0]); setNotice('Attach a photo first (+ -> Attach files), then send.'); fileIn.current && fileIn.current.click(); } }} onHistorySearch={() => { if (value.trim()) { const q = value.trim(); setValue(''); runHistorySearch(q); } else runHistorySearch(''); }} onReadAloud={readResult} onVoiceCommands={() => setTalk(true)} onSignPdf={() => openSignPdf(files)} onIcons={() => openIcons(files)} onHeic={() => openHeic(files)} onOcr={(p) => { if (!toOcr(p.voice[0], files)) { setValue(p.voice[0]); setNotice('Attach a photo or PDF first (+ -> Attach files), then send.'); fileIn.current && fileIn.current.click(); } }} />
      <SignPdfDialog open={signPdfOpen} onClose={() => { setSignPdfOpen(false); setSignPdfFile(null); }} initialFile={signPdfFile} />
      <ShopStoreDialog key={shopMake ? 'ask' + shopMake.turn : 'ask-closed'} open={!!shopMake} spec={shopMake ? shopMake.spec : null} onCreated={(r) => shopMake && shopMade(shopMake.turn, r)} onClose={() => setShopMake(null)} />
      <ShopStoreDialog key={shopStore} open={!!shopStore} shop={shopStore} onClose={() => setShopStore('')} />
      <HeicDialog open={heicOpen} onClose={() => { setHeicOpen(false); setHeicFiles([]); }} initialFiles={heicFiles} />
      <FaviconsDialog open={iconsOpen} onClose={() => { setIconsOpen(false); setIconsFile(null); }} initialFile={iconsFile} />
      <ModelDialog open={mdlOpen} onClose={() => setMdlOpen(false)} models={BOOT.models || []} value={sel} onUse={setSel} />
      <Oracle open={talk && !sel.runner} onClose={() => setTalk(false)} aiBlock={aiBlock}
        onBuild={(t) => { run(t).catch(() => {}); }}
        onKeep={(ts) => {
          const pairs = [];
          for (let k = 0; k + 1 < ts.length; k += 2) pairs.push({old: true, task: ts[k].content, files: [], t: {...newTurn(ts[k].content), answer: ts[k + 1].content, status: 'Done'}});
          setTurns((all) => [...all, ...pairs]);
          ts.forEach((m) => hist.current.push(m)); persist(chatIdRef.current); void roll();
        }} />
      <ComputerDialog open={pcOpen} onClose={() => setPcOpen(false)} connected={connected} onConnected={(id) => setConnected((c) => [...new Set([...c, id])])} picked={picked} setPicked={setPicked} />
    </ExplainContext.Provider>
  );
}

// iPhone Safari: position:fixed follows the *layout* viewport, so when the keyboard opens the composer
// hides behind it. Pin the app to the *visual* viewport instead and keep the page from scrolling.
function useKeyboardViewport() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    const apply = () => {
      root.style.setProperty('--vv-h', vv.height + 'px');
      root.style.setProperty('--vv-top', vv.offsetTop + 'px');
      root.dataset.keyboard = window.innerHeight - vv.height > 120 ? 'open' : 'closed';
      if (vv.offsetTop) window.scrollTo(0, 0);
    };
    apply();
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    return () => { vv.removeEventListener('resize', apply); vv.removeEventListener('scroll', apply); };
  }, []);
}
