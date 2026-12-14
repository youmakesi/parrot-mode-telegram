# Parrot Mode Telegram

The Telegram sister app of Parrot Mode, built for @parrot_mode_bot (Parrot Mode Chat).

Parrot Mode is an à la carte spin-off version of Sinfinite and Anime Gold SI. Try it at [perchance.org/parrot-mode](https://perchance.org/parrot-mode) or preview it on [GitHub Pages](https://youmakesi.github.io/parrot-mode/).

This repo is a Google Apps Script project. It runs in polling mode: a time trigger runs every minute, fetches new updates with getUpdates, echoes each text message back like a parrot, and every 3 or 4 replies adds a friendly hint to try the free AI features on Perchance or the GitHub preview.

## Files

    Config.gs         settings, welcome text, Script Property helper
    Telegram.gs       Telegram API client, sendMessage, setWebhook, deleteWebhook, getWebhookInfo
    Hints.gs          per-chat reply counter and rotating hints
    Main.gs           doGet, doPost (harmless fallback), secret check, dedupe, message handling
    Poll.gs           polling mode: pollUpdates, installPolling, uninstallPolling
    appsscript.json   project manifest (V8, America/New_York, web app as deploying user, anyone anonymous)
    test/harness.js   local Node test with stubbed Apps Script services
    deploy/           plain copies of the .gs files and appsscript.json for pasting, plus all-gs.txt

## Behavior

- Text messages get a parrot emoji and the same text back, as a reply to the original message (reply_to_message_id).
- Stickers, photos and other non-text messages get "🦜 Squawk! I only repeat words."
- /start (or /start@parrot_mode_bot in groups) gets a short welcome that mentions the free AI on Perchance. The welcome does not count toward hints.
- Before each reply (including /start and non-text replies) the bot sends sendChatAction "typing", so the chat shows "typing..." while the reply is prepared. Ignored messages and duplicate updates get no typing indicator.
- Messages from other bots and group service messages (joins, leaves, title changes) are ignored.
- Hints: each chat has its own counter, kept in CacheService for 6 hours. After a random 3 or 4 replies the reply gets a hint on a new paragraph, picked in rotation from 4 variants. Link previews are disabled.
- Polling is the active mode. Apps Script web apps answer Telegram's POST with a 302 redirect, so in webhook mode Telegram treated every delivery as failed, kept retrying the oldest update, and newer messages queued behind it. Polling avoids this.
- pollUpdates reads the offset from the Script Property TG_OFFSET, calls getUpdates (timeout 0, limit 50, allowed_updates ["message"]), answers each update, and saves offset = update_id + 1 after each one. A script lock stops overlapping runs.
- Duplicate update_id values are ignored as a second guard.
- If the Script Property WEBHOOK_SECRET is set, doPost only handles requests whose URL has ?s=<WEBHOOK_SECRET>. Apps Script cannot read request headers, so the header secret that Telegram sends cannot be checked directly.

## Groups

The bot works in groups, and each group has its own hint counter. @parrot_mode_bot has privacy mode on, so in groups it only sees commands, replies to its own messages and messages that @mention it. To let it hear every group message, turn privacy mode off in BotFather with /setprivacy, or make the bot a group admin. After changing privacy mode, remove and re-add the bot in the group.

## Deploy

1. Open https://script.google.com and create a new project named Parrot Mode Telegram.
2. Rename the default Code.gs to Config and paste in Config.gs. Add script files named Telegram, Hints, Main and Poll, and paste the matching file into each.
3. Open Project Settings, turn on "Show appsscript.json manifest file in editor", then replace the manifest with appsscript.json.
4. In Project Settings, under Script Properties, add TELEGRAM_BOT_TOKEN with the token from BotFather, and WEBHOOK_SECRET with a random url-safe string.
5. Click Deploy, then New deployment, choose Web app, set Execute as to Me and Who has access to Anyone, and deploy. Authorize when asked, then copy the Web app URL ending in /exec.
6. Add the Script Property WEB_APP_URL with that /exec URL.
7. In the editor, select installPolling and click Run, then authorize when asked (this adds permission to manage triggers). It removes the webhook without dropping pending messages, creates a 1 minute pollUpdates trigger, and polls once, so waiting messages get answered right away.
8. Send a few messages to @parrot_mode_bot. Replies can take up to about a minute. Opening the /exec URL in a browser should show "Parrot Mode bot is alive".

To stop the bot, run uninstallPolling. The old webhook functions setWebhook, deleteWebhook and getWebhookInfo are kept for reference; do not run setWebhook while polling, because getUpdates fails while a webhook is set. After changing the code, saving the files is enough for the trigger to pick it up.

The token and secret live only in Script Properties. Never commit them.

## Local test

    node test/harness.js
