// Poll.gs: polling mode (the active mode). Apps Script web apps answer Telegram's
// POST with a 302, so Telegram treats webhook deliveries as failed and keeps
// retrying the oldest update. Polling avoids that: a 1 minute trigger calls
// getUpdates. Telegram and getUpdates cannot both be active, so installPolling
// removes the webhook first.

// Runs every minute from the trigger. Fetches new updates and answers them.
function pollUpdates() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(0)) return;
  try {
    var props = PropertiesService.getScriptProperties();
    var offset = Number(props.getProperty('TG_OFFSET') || 0);
    var payload = { timeout: 0, limit: 50, allowed_updates: ['message'] };
    if (offset > 0) payload.offset = offset;

    var res = getUpdates_(payload);
    if (!res || !res.ok || !Array.isArray(res.result)) return;

    var handled = 0;
    for (var i = 0; i < res.result.length; i++) {
      var update = res.result[i];
      try {
        if (!isDuplicate_(update.update_id)) handleUpdate_(update);
        handled++;
      } catch (err) {
        console.error('pollUpdates update ' + update.update_id + ' error: ' + err);
      }
      // Advance past this update even if handling failed, so one bad update
      // cannot block the queue, and a later crash does not replay it.
      props.setProperty('TG_OFFSET', String(update.update_id + 1));
    }
    if (handled) console.log('pollUpdates handled ' + handled + ' update(s)');
  } finally {
    lock.releaseLock();
  }
}

// Run once from the Apps Script editor to switch the bot to polling.
// Removes the webhook (keeps pending messages), replaces any old pollUpdates
// trigger with a new 1 minute trigger, then polls once right away.
function installPolling() {
  var removed = deleteWebhook_({ drop_pending_updates: false });
  console.log('deleteWebhook: ' + JSON.stringify(removed));
  var old = removePollTriggers_();
  ScriptApp.newTrigger('pollUpdates').timeBased().everyMinutes(1).create();
  console.log('pollUpdates trigger created (removed ' + old + ' old trigger(s))');
  pollUpdates();
  var info = getWebhookInfo();
  console.log('getWebhookInfo url set: ' + !!(info && info.result && info.result.url) +
    ', pending: ' + (info && info.result ? info.result.pending_update_count : '?'));
  return { webhookRemoved: !!(removed && removed.ok) };
}

// Run from the Apps Script editor to stop polling.
function uninstallPolling() {
  var n = removePollTriggers_();
  console.log('uninstallPolling removed ' + n + ' trigger(s)');
  return n;
}

function removePollTriggers_() {
  var triggers = ScriptApp.getProjectTriggers();
  var n = 0;
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'pollUpdates') {
      ScriptApp.deleteTrigger(triggers[i]);
      n++;
    }
  }
  return n;
}
