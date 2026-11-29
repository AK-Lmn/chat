// Every keyboard shortcut of the chat page in one place. The same string is registered with useHotkeys and shown with <Kbd>
// in tooltips and menus, so what is shown is always what works. `mod` is ⌘ on a Mac and Ctrl elsewhere.
export const KEYS = {
  fast: 'mod+1', ask: 'mod+2', long: 'mod+3',
  commands: 'mod+k',
  newChat: 'mod+shift+o',
  search: 'mod+shift+f',
  prevChat: 'alt+up', nextChat: 'alt+down',
  pin: 'mod+shift+p',
  rename: 'f2',
  del: 'mod+shift+backspace',
  copyLast: 'mod+shift+c',
  attach: 'mod+u',
  dictate: 'mod+shift+d',
  talk: 'mod+shift+j',
  model: 'mod+shift+m',
  computers: 'mod+shift+k',
  plugins: 'mod+shift+x',
  settings: 'mod+,',
  explain: 'mod+/',
  look: 'mod+shift+l',
  stop: 'escape',
};
