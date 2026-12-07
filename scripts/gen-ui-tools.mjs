// Writes src/ui-tools.generated.js (committed) from the connector manifests of flisk-connectors: every operation with access
// "read" becomes an interface tool, or is listed with the reason it cannot be one (docs/adr/0004).
// Run by `cd web && bun run build`.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../node_modules/flisk-connectors/', import.meta.url);
const dir = new URL('connectors/', root);
const adapterDir = new URL('worker/src/adapters/', root);
if (!existsSync(adapterDir)) throw new Error('flisk-connectors has no worker/src/adapters: cannot tell which operations the gateway runs');
const adapters = new Set(readdirSync(adapterDir).filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -3)));

// Platform connectors run on Flisk's own key. Only these act for the one signed-in person (x-on-behalf-of), so only these
// are ever offered. A new platform connector stays out until it is added here.
const PER_PERSON_PLATFORM = new Set(['fleet-computers']);

// Why a platform connector is out, where "runs on Flisk's own key" is not the whole story.
const PLATFORM_REASON = {
  'github-app': 'runs on the review bot\'s GitHub App and takes any installation id, so one person could read another\'s private repository',
  voice: 'answers an mp3, which no interface component can play',
};

const LABEL = { 'github': 'GitHub', 'google-drive': 'Google Drive', 'thor': 'Thor', 'commerce': 'Thor store', 'thor-storefront': 'Thor storefront', 'fleet-computers': 'Fleet computers', 'web-search': 'Web search', citable: 'Citable' };

// What each answer looks like, for the model. A manifest says nothing about it; one without an entry is offered as "object".
const PRODUCT = '{id,name,description,priceText,variants:{id,name,priceText,available}[]}';
const PAGE = '{title,url,text}';
const RETURNS = {
  'thor-storefront.products_list': `{products:${PRODUCT}[], pageInfo:{hasNext,endCursor}}`,
  'thor-storefront.product_get': `{product:${PRODUCT}}`,
  'thor-storefront.product_price': `{product:${PRODUCT}}`,
  'thor-storefront.collections': '{items:{name,slug,blurb,categoryId}[]}',
  'commerce.products_list': `{products:${PRODUCT}[], pageInfo:{hasNext,endCursor}}`,
  'commerce.product_get': `{product:${PRODUCT}}`,
  'commerce.product_price': `{product:${PRODUCT}}`,
  'studio.open_editor': '{url}',
  'studio.open_pdf_tools': '{url}',
  'citable.check': '{score,grade,checks:{title,status,summary}[]}',
  'weather.find_place': '{name,country,latitude,longitude,population}',
  'weather.forecast': '{units, now:{temp,feelsLike,sky,windKmh}, days:{date,min,max,rainPct,sky}[]}',
  'web-search.search': '{results:{title,url,snippet,source}[]}',
  'web-search.lookup': `{items:${PAGE}[]}`,
  'web-search.mentions': `{items:${PAGE}[]}`,
  'web-search.read': '{url,host,items:{title,link}[],text}',
  'maps.find_place': '{places:{name,address,kind,mapUrl}[]}',
  'maps.directions': '{summary, steps:{text,meters}[], mapUrl}',
  'maps.day_out': '{near,date,weather,places:{name,kind,km,town,web,mapUrl}[]}',
  'google-drive.search_files': '{files:{id,name,mimeType,url,modifiedTime}[]}',
  'google-drive.open_file': '{url}',
  'google-drive.open_drive': '{url}',
  'github.my_pull_requests': '{login, authored:{repo,number,title,url,draft,state,updatedAt}[], reviewRequested: same[]}',
  'github.get_pull_request': '{repo,number,title,url,state,draft,author,base,head,labels:string[],additions,deletions,changedFiles,comments,body,checks:{passing,failing,running}}',
  'github.get_issue': '{repo,number,title,url,state,author,labels:string[],comments,updatedAt,body,isPullRequest}',
  'github.find_item_repo': '{number, repos:string[]}',
  'linear.list_my_issues': '{issues:{identifier,title,url,priority,state}[]}',
  'linear.get_issue': '{identifier,title,url,description,priority,state,assignee,team,labels:string[]}',
  'notion.search': '{results:{id,type,title,url,lastEditedTime}[]}',
  'slack.search_messages': '{messages:{text,user,channel,ts,url}[]}',
  'slack.list_channels': '{channels:{id,name}[]}',
  'fleet-computers.providers': '{size, prices:{provider}[]}',
  'fleet-computers.connections': 'object of {connected} by provider name',
};

// How the gateway would run it (worker/src/gateway.js transportOf). Null: it answers 501.
const transport = (name, m, cap) => (adapters.has(name) ? 'adapter'
  : m.kind === 'oauth' && cap.mcpTool ? 'mcp'
    : m.kind === 'none' && /^GET https:\/\/\S+$/.test(cap.http || '') ? 'http' : null);

const takesUrl = (key, hint) => /url|uri|href|link|webhook|endpoint/i.test(key) || /https?\b|web address/i.test(hint);

function argsOf(input = {}) {
  const args = [], fixed = {};
  for (const [key, raw] of Object.entries(input)) {
    const hint = String(raw);
    // "operation": "MyIssues" is a constant of the call, not something to ask for.
    if (key === 'operation' && /^[A-Z][A-Za-z]+$/.test(hint)) fixed[key] = hint;
    else args.push({ name: key, hint, ...(/optional|default/i.test(hint) ? {} : { required: true }), ...(takesUrl(key, hint) ? { url: true } : {}) });
  }
  return { args, fixed };
}

const tools = {}, unwired = {};
for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
  const connector = file.slice(0, -5);
  const m = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
  for (const cap of m.capabilities || []) {
    if (cap.access !== 'read') continue;
    const id = `${connector}.${cap.id}`;
    const why = cap.returnsSecret ? 'answers a secret'
      : m.kind === 'platform' && !PER_PERSON_PLATFORM.has(connector) && PLATFORM_REASON[connector] ? PLATFORM_REASON[connector]
        : !transport(connector, m, cap) ? 'the connectors gateway cannot run it yet (it answers 501)'
          : m.kind === 'platform' && !PER_PERSON_PLATFORM.has(connector) ? 'runs on Flisk\'s own key, not on a connection of the person'
            : Object.values(cap.input || {}).some((h) => /base64/i.test(String(h))) ? 'needs a file, which an interface cannot give'
              : '';
    if (why) { unwired[id] = why; continue; }
    const name = `${connector}_${cap.id}`.replace(/-/g, '_');
    if (tools[name]) throw new Error(`two operations are named ${name}`);
    tools[name] = {
      connector, action: cap.id, kind: m.kind, private: m.kind !== 'none',
      label: LABEL[connector] || connector[0].toUpperCase() + connector.slice(1),
      title: String(cap.title || cap.id),
      ...argsOf(cap.input),
      returns: RETURNS[id] || 'object',
    };
  }
}

writeFileSync(new URL('../src/ui-tools.generated.js', import.meta.url),
  '// GENERATED by scripts/gen-ui-tools.mjs from the flisk-connectors manifests. Do not edit by hand.\n'
  + `export const CONNECTOR_TOOLS = ${JSON.stringify(tools, null, 1)};\n`
  + `export const UNWIRED_TOOLS = ${JSON.stringify(unwired, null, 1)};\n`);
