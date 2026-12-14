// Main.gs: web app entry points and update handling.
// The bot runs in polling mode (Poll.gs). doPost is kept only as a harmless
// fallback and does nothing once the webhook has been removed.

function doGet(e) {
  return ContentService.createTextOutput('Parrot Mode bot is alive');
}

// Harmless fallback: always answers 'ok'. Telegram no longer posts here in polling mode.
function doPost(e) {
  try {
    if (secretOk_(e) && e && e.postData && e.postData.contents) {
      var update = JSON.parse(e.postData.contents);
      if (!isDuplicate_(update.update_id)) handleUpdate_(update);
    }
  } catch (err) {
    console.error('doPost error: ' + err);
  }
  return ContentService.createTextOutput('ok');
}

// Optional check: if WEBHOOK_SECRET is set, the webhook URL must carry ?s=<WEBHOOK_SECRET>.
function secretOk_(e) {
  var secret = getProp_('WEBHOOK_SECRET');
  if (!secret) return true;
  var given = e && e.parameter ? e.parameter.s : '';
  return given === secret;
}

// Skip update_ids that were already seen (webhook retries, or overlap between modes).
function isDuplicate_(updateId) {
  if (updateId === undefined || updateId === null) return false;
  var cache = CacheService.getScriptCache();
  var key = 'upd_' + updateId;
  if (cache.get(key)) return true;
  cache.put(key, '1', CONFIG.DEDUPE_SECONDS);
  return false;
}

function handleUpdate_(update) {
  var msg = update && update.message;
  if (!msg || !msg.chat) return;
  if (msg.from && msg.from.is_bot) return;

  var chatId = msg.chat.id;
  var text = typeof msg.text === 'string' ? msg.text : '';

  // Service messages get no reply, so no typing indicator either.
  if (!text && isServiceMessage_(msg)) return;
  sendTyping_(chatId);

  if (/^\/start(@\w+)?(\s|$)/.test(text)) {
    sendMessage_(chatId, CONFIG.WELCOME, msg.message_id);
    return;
  }

  var reply;
  if (text) {
    reply = CONFIG.PREFIX + text;
  } else {
    reply = CONFIG.NON_TEXT;
  }

  var hint = nextHint_(chatId);
  if (hint) reply += '\n\n' + hint;
  sendMessage_(chatId, reply, msg.message_id);
}

function isServiceMessage_(msg) {
  return !!(msg.new_chat_members || msg.left_chat_member || msg.group_chat_created ||
    msg.migrate_to_chat_id || msg.migrate_from_chat_id || msg.new_chat_title || msg.pinned_message);
}
