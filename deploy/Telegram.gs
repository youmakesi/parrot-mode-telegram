// Telegram.gs: thin Telegram Bot API client over UrlFetchApp.

function tgCall_(method, payload) {
  var token = getToken_();
  if (!token) {
    console.error('TELEGRAM_BOT_TOKEN script property is not set');
    return { ok: false };
  }
  var options = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload || {}),
    muteHttpExceptions: true
  };
  try {
    var res = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/' + method, options);
    var data = JSON.parse(res.getContentText() || '{}');
    if (!data.ok) console.error(method + ' failed: HTTP ' + res.getResponseCode() + ' ' + (data.description || ''));
    return data;
  } catch (err) {
    console.error(method + ' error: ' + err);
    return { ok: false };
  }
}

// Shows the "typing..." indicator in the chat while the reply is prepared.
function sendTyping_(chatId) {
  return tgCall_('sendChatAction', { chat_id: chatId, action: 'typing' });
}

function sendMessage_(chatId, text, replyToId) {
  var payload = {
    chat_id: chatId,
    text: text,
    link_preview_options: { is_disabled: true }
  };
  if (replyToId) {
    payload.reply_to_message_id = replyToId;
    payload.allow_sending_without_reply = true;
  }
  return tgCall_('sendMessage', payload);
}

// Polling helpers. getUpdates only works while no webhook is set.
function getUpdates_(payload) {
  return tgCall_('getUpdates', payload);
}

// Webhook mode (legacy): Apps Script answers Telegram's POST with a 302, so
// Telegram keeps retrying and later messages queue up. Use installPolling in Poll.gs instead.
// Run from the Apps Script editor.
// Reads WEB_APP_URL (the /exec URL) and optional WEBHOOK_SECRET from Script Properties.
function setWebhook() {
  var url = getProp_('WEB_APP_URL');
  if (!url) throw new Error('Set the WEB_APP_URL script property to the web app /exec URL first');
  var secret = getProp_('WEBHOOK_SECRET');
  if (secret && url.indexOf('s=') === -1) {
    url += (url.indexOf('?') === -1 ? '?' : '&') + 's=' + encodeURIComponent(secret);
  }
  var payload = {
    url: url,
    allowed_updates: ['message'],
    drop_pending_updates: false
  };
  if (secret) payload.secret_token = secret;
  var result = tgCall_('setWebhook', payload);
  console.log(JSON.stringify(result));
  return result;
}

function deleteWebhook_() {
  return tgCall_('deleteWebhook', { drop_pending_updates: false });
}

function deleteWebhook() {
  var result = deleteWebhook_();
  console.log(JSON.stringify(result));
  return result;
}

function getWebhookInfo() {
  var result = tgCall_('getWebhookInfo', {});
  console.log(JSON.stringify(result));
  return result;
}
