// Config.gs: shared settings and Script Property helpers.

var CONFIG = {
  PERCHANCE_URL: 'https://perchance.org/parrot-mode',
  GITHUB_URL: 'https://youmakesi.github.io/parrot-mode/',
  PREFIX: '🦜 ',
  WELCOME: '🦜 Squawk! Welcome to Parrot Mode Chat. I repeat what you say.\n✨ Want more? Try the free AI chat, voices and images at https://perchance.org/parrot-mode or preview it on GitHub: https://youmakesi.github.io/parrot-mode/',
  NON_TEXT: '🦜 Squawk! I only repeat words.',
  DEDUPE_SECONDS: 21600,
  COUNTER_SECONDS: 21600
};

function getProp_(name) {
  return PropertiesService.getScriptProperties().getProperty(name) || '';
}

function getToken_() {
  return getProp_('TELEGRAM_BOT_TOKEN');
}
