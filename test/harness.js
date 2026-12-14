// Local harness: stubs the Apps Script services and drives doPost/doGet.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = process.argv[2] || path.join(__dirname, '..');
const sent = [];
const props = { TELEGRAM_BOT_TOKEN: 'dummy-test-token' };
const cache = new Map();
let tgQueue = [];          // updates Telegram would return from getUpdates
const apiCalls = [];       // { method, body } for every Telegram call
let webhookSet = true;
let lockBusy = false;
let lockHeld = 0;
let triggers = [];
let triggerSeq = 0;

const ctx = {
  console,
  Math,
  JSON,
  PropertiesService: { getScriptProperties: () => ({
    getProperty: k => (k in props ? props[k] : null),
    setProperty: (k, v) => { props[k] = String(v); },
    deleteProperty: k => { delete props[k]; }
  }) },
  LockService: { getScriptLock: () => ({
    tryLock: ms => { if (lockBusy) return false; lockHeld++; return true; },
    releaseLock: () => { lockHeld--; }
  }) },
  ScriptApp: {
    getProjectTriggers: () => triggers.slice(),
    deleteTrigger: t => { triggers = triggers.filter(x => x !== t); },
    newTrigger: handler => {
      const b = { timeBased: () => b, everyMinutes: m => { b.minutes = m; return b; },
        create: () => { const t = { id: ++triggerSeq, minutes: b.minutes, getHandlerFunction: () => handler, getUniqueId: () => String(triggerSeq) }; triggers.push(t); return t; } };
      return b;
    }
  },
  CacheService: { getScriptCache: () => ({
    get: k => (cache.has(k) ? cache.get(k) : null),
    put: (k, v) => cache.set(k, v)
  }) },
  ContentService: { createTextOutput: t => ({ text: t, getContent: () => t }) },
  UrlFetchApp: { fetch: (url, opts) => {
    const method = url.split('/').pop();
    const body = JSON.parse(opts.payload);
    apiCalls.push({ method, body });
    let data = { ok: true, result: {} };
    if (method === 'sendMessage') sent.push(body);
    if (method === 'deleteWebhook') webhookSet = false;
    if (method === 'setWebhook') webhookSet = true;
    if (method === 'getWebhookInfo') data = { ok: true, result: webhookSet ? { url: 'https://example/exec', pending_update_count: tgQueue.length } : { url: '', pending_update_count: tgQueue.length } };
    if (method === 'getUpdates') {
      if (webhookSet) data = { ok: false, error_code: 409, description: 'Conflict: can\'t use getUpdates method while webhook is active' };
      else {
        const off = body.offset || 0;
        tgQueue = tgQueue.filter(u => u.update_id >= off); // confirming drops older updates
        data = { ok: true, result: tgQueue.filter(u => u.update_id >= off).slice(0, body.limit || 100) };
      }
    }
    return { getContentText: () => JSON.stringify(data), getResponseCode: () => data.ok ? 200 : 409 };
  } }
};
vm.createContext(ctx);
for (const f of ['Config.gs', 'Telegram.gs', 'Hints.gs', 'Main.gs', 'Poll.gs']) {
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
post({ message_id: ++mid, from: user, chat: { id: A, type: 'private' }, sticker: { emoji: '🦜' } }, { s: props.WEBHOOK_SECRET });
check('sticker gets non-text reply', sent.length === before + 1 && sent[sent.length - 1].text.split('\n\n')[0] === '🦜 Squawk! I only repeat words.');
before = sent.length;
post(text(A, 'I am a bot', 'private', bot));
check('messages from bots ignored', sent.length === before);
before = sent.length;
post({ message_id: ++mid, from: user, chat: { id: G, type: 'supergroup' }, new_chat_members: [bot] }, { s: props.WEBHOOK_SECRET });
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


// 7b. Typing indicator: sendChatAction "typing" goes out before each reply
const T = 888;
function actionsSince(n) { return apiCalls.slice(n).filter(c => c.method === 'sendChatAction' || c.method === 'sendMessage').map(c => c.method + (c.method === 'sendChatAction' ? ':' + c.body.action + ':' + c.body.chat_id : '')); }
apiCalls.length = 0;
post(text(T, '/start'), { s: props.WEBHOOK_SECRET });
check('/start sends typing before the welcome', actionsSince(0).join('|') === 'sendChatAction:typing:' + T + '|sendMessage', actionsSince(0).join('|'));
apiCalls.length = 0;
post(text(T, 'typing please'), { s: props.WEBHOOK_SECRET });
check('text message sends typing before the echo', actionsSince(0).join('|') === 'sendChatAction:typing:' + T + '|sendMessage', actionsSince(0).join('|'));
apiCalls.length = 0;
post({ message_id: ++mid, from: user, chat: { id: T, type: 'private' }, sticker: { emoji: '🦜' } }, { s: props.WEBHOOK_SECRET });
check('non-text message sends typing before the reply', actionsSince(0).join('|') === 'sendChatAction:typing:' + T + '|sendMessage', actionsSince(0).join('|'));
apiCalls.length = 0;
post(text(T, 'bot talk', 'private', bot), { s: props.WEBHOOK_SECRET });
post({ message_id: ++mid, from: user, chat: { id: T, type: 'supergroup' }, new_chat_members: [bot] }, { s: props.WEBHOOK_SECRET });
post(undefined, { s: props.WEBHOOK_SECRET });
check('no typing for bot senders, service messages or non-message updates', !apiCalls.some(c => c.method === 'sendChatAction' || c.method === 'sendMessage'));
apiCalls.length = 0;
post(text(T, 'dup one'), { s: props.WEBHOOK_SECRET }, 434343);
apiCalls.length = 0;
post(text(T, 'dup one'), { s: props.WEBHOOK_SECRET }, 434343);
check('no typing for a duplicate update_id', apiCalls.length === 0 || !apiCalls.some(c => c.method === 'sendChatAction'), actionsSince(0).join('|'));

// 8. Polling mode
const P = 777;
const q = (id, t) => ({ update_id: id, message: text(P, t) });
webhookSet = true;

// installPolling: removes webhook, creates one 1-minute trigger, polls once
triggers.push({ id: 99, getHandlerFunction: () => 'pollUpdates' });
triggers.push({ id: 98, getHandlerFunction: () => 'somethingElse' });
tgQueue = [q(5001, '/start'), q(5002, 'waiting one'), q(5003, 'waiting two')];
before = sent.length;
apiCalls.length = 0;
const inst = ctx.installPolling();
const del = apiCalls.find(c => c.method === 'deleteWebhook');
check('installPolling deletes webhook with drop_pending_updates false', !!del && del.body.drop_pending_updates === false && !webhookSet);
const pollTrigs = triggers.filter(t => t.getHandlerFunction() === 'pollUpdates');
check('installPolling replaces old pollUpdates triggers with one 1-minute trigger', pollTrigs.length === 1 && pollTrigs[0].minutes === 1 && pollTrigs[0].id !== 99);
check('installPolling keeps other triggers', triggers.some(t => t.getHandlerFunction() === 'somethingElse'));
check('installPolling answers pending messages at once', inst.webhookRemoved && sent.length - before === 3, 'replies=' + (sent.length - before));
check('pending messages answered in order', sent.slice(-3).map(m => m.text.split('\n\n')[0]).join('|') === '🦜 Squawk! Welcome to Parrot Mode Chat. I repeat what you say.|🦜 waiting one|🦜 waiting two' || sent.slice(-2).map(m => m.text).every((t, i) => t.startsWith('🦜 waiting ' + ['one', 'two'][i])));
check('offset saved as last update_id + 1', props.TG_OFFSET === '5004', 'TG_OFFSET=' + props.TG_OFFSET);
const gu = apiCalls.find(c => c.method === 'getUpdates');
check('getUpdates uses timeout 0, limit 50, allowed_updates [message]', gu && gu.body.timeout === 0 && gu.body.limit === 50 && JSON.stringify(gu.body.allowed_updates) === '["message"]');
check('lock released after polling', lockHeld === 0);

// new messages after the first poll get answered on the next run
tgQueue.push(q(5004, 'after one'), q(5005, 'after two'));
before = sent.length;
apiCalls.length = 0;
ctx.pollUpdates();
check('next poll answers the newer messages', sent.length - before === 2 && sent[sent.length - 2].text.startsWith('🦜 after one') && sent[sent.length - 1].text.startsWith('🦜 after two'), 'replies=' + (sent.length - before));
check('next poll sends the stored offset', apiCalls.find(c => c.method === 'getUpdates').body.offset === 5004);
check('offset advances again', props.TG_OFFSET === '5006', 'TG_OFFSET=' + props.TG_OFFSET);
before = sent.length;
ctx.pollUpdates();
check('empty poll sends nothing', sent.length === before && props.TG_OFFSET === '5006');

// lock: busy run does nothing
tgQueue.push(q(5006, 'while busy'));
lockBusy = true;
before = sent.length;
apiCalls.length = 0;
ctx.pollUpdates();
check('pollUpdates returns when lock is busy', sent.length === before && !apiCalls.some(c => c.method === 'getUpdates') && props.TG_OFFSET === '5006');
lockBusy = false;
ctx.pollUpdates();
check('pollUpdates runs once the lock is free', sent.length - before === 1 && props.TG_OFFSET === '5007');

// dedupe: an update already handled via doPost is not answered again, but offset still advances
post(text(P, 'seen via webhook'), { s: props.WEBHOOK_SECRET }, 5007);
tgQueue.push(q(5007, 'seen via webhook'), q(5008, 'fresh'));
before = sent.length;
ctx.pollUpdates();
check('dedupe skips update already handled by doPost, answers the next', sent.length - before === 1 && sent[sent.length - 1].text.startsWith('🦜 fresh'), 'replies=' + (sent.length - before));
check('offset advances past deduped update', props.TG_OFFSET === '5009', 'TG_OFFSET=' + props.TG_OFFSET);

// per-update error: one failing update does not block later ones, and is not replayed
const realHandle = ctx.handleUpdate_;
ctx.handleUpdate_ = u => { if (u.update_id === 5009) throw new Error('boom'); return realHandle(u); };
tgQueue.push(q(5009, 'will fail'), q(5010, 'after failure'));
before = sent.length;
ctx.pollUpdates();
ctx.handleUpdate_ = realHandle;
check('error in one update is caught and later update still answered', sent.length - before === 1 && sent[sent.length - 1].text.startsWith('🦜 after failure'), 'replies=' + (sent.length - before));
check('offset advances past failed update', props.TG_OFFSET === '5011', 'TG_OFFSET=' + props.TG_OFFSET);
before = sent.length;
ctx.pollUpdates();
check('failed update is not replayed', sent.length === before);
check('lock released after error', lockHeld === 0);

// doPost still harmless after the switch
check('doPost still returns ok', post(text(P, 'legacy post')) === 'ok');

// uninstallPolling
const n = ctx.uninstallPolling();
check('uninstallPolling removes pollUpdates triggers only', n === 1 && !triggers.some(t => t.getHandlerFunction() === 'pollUpdates') && triggers.length === 1);

console.log('\n' + (failures ? failures + ' FAILED' : 'ALL PASSED'));
process.exit(failures ? 1 : 0);
