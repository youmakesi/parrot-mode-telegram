// Hints.gs: per-chat reply counter and rotating hints.

var HINTS = [
  '✨ Want me to actually talk back? Try free AI chat, voices and images at https://perchance.org/parrot-mode or preview it on GitHub: https://youmakesi.github.io/parrot-mode/',
  '🦜 Psst, want a more interactive experience? The free AI features are waiting at https://perchance.org/parrot-mode (preview on GitHub: https://youmakesi.github.io/parrot-mode/)',
  '🎙️ I can only repeat you here, but AI chat, voices and images are free at https://perchance.org/parrot-mode or on the GitHub preview: https://youmakesi.github.io/parrot-mode/',
  '🎨 Ready for more than an echo? Try the free AI experience at https://perchance.org/parrot-mode or preview it on GitHub: https://youmakesi.github.io/parrot-mode/'
];

// State per chat_id: { c: replies since last hint, t: replies until next hint (3 or 4), i: next hint index }.
// CacheService keeps it for 6 hours; if it expires the chat just starts a fresh cycle.

function pickGap_() {
  return Math.random() < 0.5 ? 3 : 4;
}

function loadHintState_(chatId) {
  var raw = CacheService.getScriptCache().get('hint_' + chatId);
  if (raw) {
    try { return JSON.parse(raw); } catch (err) {}
  }
  return { c: 0, t: pickGap_(), i: 0 };
}

function saveHintState_(chatId, state) {
  CacheService.getScriptCache().put('hint_' + chatId, JSON.stringify(state), CONFIG.COUNTER_SECONDS);
}

// Counts one reply for the chat and returns a hint string when it is due, otherwise ''.
function nextHint_(chatId) {
  var state = loadHintState_(chatId);
  state.c += 1;
  var hint = '';
  if (state.c >= state.t) {
    hint = HINTS[state.i % HINTS.length];
    state.i = (state.i + 1) % HINTS.length;
    state.c = 0;
    state.t = pickGap_();
  }
  saveHintState_(chatId, state);
  return hint;
}
