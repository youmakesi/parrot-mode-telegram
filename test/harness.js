// Local harness: stubs the Apps Script services and drives doPost/doGet.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = process.argv[2] || path.join(__dirname, '..');
const sent = [];
const props = { TELEGRAM_BOT_TOKEN: 'dummy-test-token' };
const cache = new Map();

const ctx = {
  console,
  Math,
  JSON,
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null) }) },
  CacheService: { getScriptCache: () => ({
    get: k => (cache.has(k) ? cache.get(k) : null),
    put: (k, v) => cache.set(k, v)
  }) },
  ContentService: { createTextOutput: t => ({ text: t, getContent: () => t }) },
  UrlFetchApp: { fetch: (url, opts) => {
    const method = url.split('/').pop();
    const body = JSON.parse(opts.payload);
    if (method === 'sendMessage') sent.push(body);
    return { getContentText: () => JSON.stringify({ ok: true, result: {} }), getResponseCode: () => 200 };
  } }
};
vm.createContext(ctx);
for (const f of ['Config.gs', 'Telegram.gs', 'Hints.gs', 'Main.gs']) {
  vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), ctx, { filename: f });
}
// Deterministic Math.random so the 3/4 gaps are reproducible and cover both values.
let seed = 7;
ctx.Math = Object.create(Math);
ctx.Math.random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

let failures = 0;
function check(name, cond, detail) {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? '  ' + detail : ''));
  if (!cond) failures++;
}

let uid = 1000;
function post(message, query, updateId) {
  const update = { update_id: updateId === undefined ? ++uid : updateId, message };
  const e = { postData: { contents: JSON.stringify(update) }, parameter: query || {} };
  return ctx.doPost(e).getContent();
}
const user = { id: 11, is_bot: false, first_name: 'Shane' };
const bot = { id: 12, is_bot: true, first_name: 'Other' };
let mid = 0;
const text = (chatId, t, type = 'private', from = user) => ({ message_id: ++mid, from, chat: { id: chatId, type }, text: t });

// 1. doGet
check('doGet returns alive', ctx.doGet({}).getContent() === 'Parrot Mode bot is alive');

// 2. Private chat: /start then 12 messages
const A = 555;
const out = post(text(A, '/start'));
check('doPost returns ok', out === 'ok');
const start = sent[sent.length - 1];
check('/start welcome', start.text.startsWith('🦜 Squawk! Welcome') && start.reply_to_message_id === mid && start.chat_id === A);

const aReplies = [];
for (let i = 1; i <= 12; i++) {
  const before = sent.length;
  const m = text(A, 'hello parrot ' + i);
  post(m);
  const r = sent[sent.length - 1];
  if (sent.length !== before + 1) { check('one reply for message ' + i, false); continue; }
  const hint = r.text.includes('\n\n');
  aReplies.push({ i, hint, echoOk: r.text.split('\n\n')[0] === '🦜 hello parrot ' + i, replyTo: r.reply_to_message_id === m.message_id, preview: r.link_preview_options && r.link_preview_options.is_disabled, text: r.text });
}
console.log('\nPrivate chat replies:');
for (const r of aReplies) console.log('  #' + r.i + (r.hint ? ' [HINT] ' : '        ') + JSON.stringify(r.text));
check('echo verbatim with 🦜 prefix and reply_to_message_id on all 12', aReplies.every(r => r.echoOk && r.replyTo));
check('link previews disabled', aReplies.every(r => r.preview));
const hintAt = aReplies.filter(r => r.hint).map(r => r.i);
const gaps = hintAt.map((v, k) => v - (k ? hintAt[k - 1] : 0));
console.log('  hints at replies', hintAt.join(', '), ' gaps', gaps.join(', '));
check('hints every 3 or 4 replies', gaps.length >= 3 && gaps.every(g => g === 3 || g === 4));
check('both gap sizes 3 and 4 occur', gaps.includes(3) && gaps.includes(4));
const hintTexts = aReplies.filter(r => r.hint).map(r => r.text.split('\n\n')[1]);
check('hints rotate through variants', new Set(hintTexts).size === hintTexts.length && hintTexts.length <= 4);
check('hints link Perchance and GitHub', hintTexts.every(h => h.includes('https://perchance.org/parrot-mode') && h.includes('https://youmakesi.github.io/parrot-mode/')));

// 3. Dedupe
let before = sent.length;
post(text(A, 'retry me'), {}, 424242);
post(text(A, 'retry me'), {}, 424242);
post(text(A, 'retry me'), {}, 424242);
check('duplicate update_id ignored (3 deliveries, 1 reply)', sent.length - before === 1, 'replies=' + (sent.length - before));

// 4. Group chat
const G = -1001234567;
const gReplies = [];
before = sent.length;
post(text(G, '/start@parrot_mode_bot', 'supergroup'));
check('group /start@parrot_mode_bot welcome', sent.length === before + 1 && sent[sent.length - 1].text.startsWith('🦜 Squawk! Welcome'));
for (let i = 1; i <= 8; i++) {
  const m = text(G, '@parrot_mode_bot polly ' + i, 'supergroup');
  post(m);
  const r = sent[sent.length - 1];
  gReplies.push({ i, hint: r.text.includes('\n\n'), ok: r.chat_id === G && r.text.split('\n\n')[0] === '🦜 @parrot_mode_bot polly ' + i && r.reply_to_message_id === m.message_id, text: r.text });
}
console.log('\nGroup replies:');
for (const r of gReplies) console.log('  #' + r.i + (r.hint ? ' [HINT] ' : '        ') + JSON.stringify(r.text));
check('group echoes go to the group chat with reply', gReplies.every(r => r.ok));
const gHints = gReplies.filter(r => r.hint).map(r => r.i);
const gGaps = gHints.map((v, k) => v - (k ? gHints[k - 1] : 0));
console.log('  hints at replies', gHints.join(', '), ' gaps', gGaps.join(', '));
check('group hints every 3 or 4 replies', gGaps.length >= 2 && gGaps.every(g => g === 3 || g === 4));

// 5. Non-text, bot sender, service message
before = sent.length;
post({ message_id: ++mid, from: user, chat: { id: A, type: 'private' }, sticker: { emoji: '🦜' } });
check('sticker gets non-text reply', sent.length === before + 1 && sent[sent.length - 1].text.split('\n\n')[0] === '🦜 Squawk! I only repeat words.');
before = sent.length;
post(text(A, 'I am a bot', 'private', bot));
check('messages from bots ignored', sent.length === before);
before = sent.length;
post({ message_id: ++mid, from: user, chat: { id: G, type: 'supergroup' }, new_chat_members: [bot] });
check('service message (bot joined) ignored', sent.length === before);
before = sent.length;
check('edited_message update ignored', post(undefined) === 'ok' && sent.length === before);

// 6. Secret check
props.WEBHOOK_SECRET = 'test-secret-value';
before = sent.length;
check('wrong ?s= returns ok', post(text(A, 'no secret'), { s: 'wrong' }) === 'ok');
post(text(A, 'missing secret'), {});
check('missing or wrong ?s= dropped when WEBHOOK_SECRET set', sent.length === before, 'replies=' + (sent.length - before));
post(text(A, 'right secret'), { s: 'test-secret-value' });
check('correct ?s= accepted', sent.length === before + 1 && sent[sent.length - 1].text.split('\n\n')[0] === '🦜 right secret');
delete props.WEBHOOK_SECRET;
before = sent.length;
post(text(A, 'no property'), {});
check('no check when WEBHOOK_SECRET unset', sent.length === before + 1);

// 7. setWebhook helper builds URL with ?s=
props.TELEGRAM_BOT_TOKEN = 'dummy';
props.WEB_APP_URL = 'https://script.google.com/macros/s/EXAMPLE/exec';
props.WEBHOOK_SECRET = 'abc123';
let hookCall = null;
const realFetch = ctx.UrlFetchApp.fetch;
ctx.UrlFetchApp.fetch = (url, opts) => { hookCall = { method: url.split('/').pop(), body: JSON.parse(opts.payload) }; return realFetch(url, opts); };
ctx.setWebhook();
check('setWebhook appends ?s=WEBHOOK_SECRET', hookCall.method === 'setWebhook' && hookCall.body.url === 'https://script.google.com/macros/s/EXAMPLE/exec?s=abc123');
ctx.deleteWebhook();
check('deleteWebhook calls deleteWebhook', hookCall.method === 'deleteWebhook');

console.log('\n' + (failures ? failures + ' FAILED' : 'ALL PASSED'));
process.exit(failures ? 1 : 0);
