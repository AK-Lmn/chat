// The browser script for Japanese and Chinese. English stays the source text in the templates; the script swaps every exact English
// string it knows (text, placeholder, title, aria-label) and keeps doing so as the page changes. `forced` is a page that is in this
// language on purpose (/ja/, /zh/); otherwise the page was picked from the browser language and a saved "English" choice turns it off.

// Which of our languages a visit asks for: the first language tag the browser lists that we have (an English tag listed first
// means English). The visitor's country decides only when the browser lists nothing we know (Japan, China, Egypt → Arabic,
// Türkiye → Turkish). Returns a language code or ''.
export function wantsAsian(geo, acceptLanguage) {
  const tags = String(acceptLanguage || '').split(',').map((t) => t.split(';')[0].trim().toLowerCase()).filter(Boolean);
  for (const t of tags) {
    if (/^(en|uk)\b/.test(t)) return '';
    if (/^ja\b/.test(t)) return 'ja';
    if (/^zh\b/.test(t)) return 'zh';
    if (/^hi\b/.test(t)) return 'hi';
    if (/^de\b/.test(t)) return 'de';
    if (/^ar\b/.test(t)) return 'ar';
    if (/^tr\b/.test(t)) return 'tr';
  }
  if (tags.some((t) => /^uk\b/.test(t))) return '';
  return geo === 'JP' ? 'ja' : ['CN', 'TW', 'HK', 'MO', 'SG'].includes(geo) ? 'zh' : geo === 'EG' ? 'ar' : geo === 'TR' ? 'tr' : '';
}

export const langScript = (code, dict, patterns, forced, helpers = {}) => {
  const escapeForInlineScript = (str) =>
    str.replace(/[<>\/\u2028\u2029]/g, (ch) => ({ '<': '\\u003c', '>': '\\u003e', '/': '\\u002f', '\u2028': '\\u2028', '\u2029': '\\u2029' }[ch]));
  const safeJson = (value) => escapeForInlineScript(JSON.stringify(value));
  const helperJs = Object.entries(helpers).map(([k, f]) => `,${k}=${f.toString()}`).join('');
  const pats = patterns.map(([re, fn]) => `[${re.toString()},${fn.toString()}]`).join(',');
  return `(function(){var D=${safeJson(dict)},P=[${pats}]${helperJs},L=${safeJson(code)},F=${forced ? 'true' : 'false'};
var ls='';try{ls=localStorage.getItem('chat_lang')||'';}catch(e){}
var on=F||ls!=='en';
window.__LANG=on?L:'en';
var SKIP=['SCRIPT','STYLE','TEXTAREA','INPUT','CODE','PRE','SVG'],busy=false,ATTRS=['placeholder','title','aria-label'];
function tr(s){var k=s.trim();if(!k)return s;var v=D[k];if(v===undefined){for(var i=0;i<P.length;i++){var m=P[i][0].exec(k);if(m){v=P[i][1](m);break;}}}
  return v===undefined?s:s.replace(k,v);}
function skip(n,at){for(var e=n.nodeType===1?n:n.parentNode;e&&e.nodeType===1;e=e.parentNode){if(!at&&SKIP.indexOf(e.tagName.toUpperCase())>=0)return true;
  if(e.id==='talk'||e.id==='oyou'||e.id==='osay'||(e.classList&&(e.classList.contains('u')||e.classList.contains('a')||e.classList.contains('turn')))||(' '+(e.getAttribute&&e.getAttribute('class')||'')).indexOf(' openui-')>=0)return true;}return false;}
window.__t=function(s){if(!on||typeof s!=='string'||!s)return s;var r=tr(s);if(r!==s)return r;
  var i=s.indexOf(': ');if(i>0){var h=tr(s.slice(0,i));if(h!==s.slice(0,i))return h+': '+tr(s.slice(i+2));}
  var j=s.indexOf('. ');if(j>0){var a=tr(s.slice(0,j+1));if(a!==s.slice(0,j+1))return a+' '+tr(s.slice(j+2));}return s;};
function fix(root){if(!on||busy)return;busy=true;try{
  if(root.nodeType===3){if(!skip(root)){var t=tr(root.nodeValue);if(t!==root.nodeValue)root.nodeValue=t;}return;}
  if(root.nodeType!==1)return;
  var w=document.createTreeWalker(root,5),n=w.currentNode;
  while(n){if(n.nodeType===3){if(!skip(n)){var t2=tr(n.nodeValue);if(t2!==n.nodeValue)n.nodeValue=t2;}}
    else if(n.nodeType===1&&!skip(n,1)){for(var i=0;i<3;i++){var a=n.getAttribute(ATTRS[i]);if(a){var t3=tr(a);if(t3!==a)n.setAttribute(ATTRS[i],t3);}}}
    n=w.nextNode();}
}finally{busy=false;}}
function start(){document.documentElement.lang=on?L:'en';if(on&&L==='ar')document.documentElement.dir='rtl';
  if(on){fix(document.body);new MutationObserver(function(ms){ms.forEach(function(m){if(m.type==='characterData')fix(m.target);else if(m.type==='attributes')fix(m.target);else m.addedNodes.forEach(fix);});})
    .observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:ATTRS});}
  var a=document.createElement('a');a.id='langsw';a.href=F?'/':'#';a.lang=on?'en':L;a.textContent=on?'English':${safeJson(({ ja: '日本語', zh: '中文', hi: 'हिन्दी', de: 'Deutsch', uk: 'Українська', nl: 'Nederlands', ar: 'العربية', fr: 'Français', es: 'Español', da: 'Dansk', tr: 'Türkçe' })[code])};
  a.style.cssText='position:fixed;right:10px;bottom:6px;z-index:5;font:12px/1 system-ui,sans-serif;color:#fff;background:rgba(0,0,0,.6);padding:5px 9px;opacity:.9;text-decoration:none';
  a.onclick=function(e){try{localStorage.setItem('chat_lang',on?'en':L);}catch(x){}if(!F){e.preventDefault();location.reload();}};document.body.appendChild(a);}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();})();`;
};
