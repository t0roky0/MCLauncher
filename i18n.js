// Two languages. The page is written in Russian; English replaces it when
// the visitor's browser isn't Russian-speaking and their clock isn't in a
// CIS time zone (a static site can't see the country, the time zone is the
// region it does know). A choice made with the RU/EN button wins and is kept.
(function () {
  'use strict';

  var EN = {
    navFeatures: "Features",
    navInstall: "Install",
    navFaq: "Questions",
    installTitle: "Installation",
    s1t: "Download the installer",
    s1: "MCLauncher-Setup.exe, always the latest version.",
    s2t: "Run it",
    s2: "If SmartScreen appears, press “More info”, then “Run anyway”: the installer has no paid signature yet.",
    s3t: "Start playing",
    s3: "Sign in with Xbox or play offline, pick a version and press “Launch”.",
    q3: "Is this an official launcher?",
    a3: "No. It is an independent open-source project, not associated with Mojang Studios or Microsoft.",
    pageTitle: "MC Launcher — Minecraft launcher for Windows",
    pageDesc: "A free Minecraft launcher for Windows: Java and Bedrock, mods, an in-game overlay and crash diagnostics.",
    toTop: "MC Launcher — back to top",
    langSwitch: "Переключить на русский",
    langOther: "RU",
    download: "Download",
    downloadWin: "Download for Windows",
    lead: "A Minecraft launcher for Windows. Java and Bedrock, mods and updates in one window.",
    meta: "Free. Windows 10 and 11, 64-bit.",
    aboutTitle: "Features",
    f1t: "Java and Bedrock",
    f1: "Both editions in one list. Saved servers with ping and icons.",
    f2t: "Mods and versions",
    f2: "Fabric, Forge, NeoForge and Quilt. The launcher downloads the right Java itself.",
    f3t: "In-game overlay",
    f3: "Press F7: chat, screenshots, video recording and instant replay.",
    f4t: "Crash diagnostics",
    f4: "Finds the mod that crashes the game and turns it off in one click.",
    f5t: "Lobby and voice",
    f5: "Up to five players, a shared launch and voice chat with noise suppression.",
    f6t: "Auto-update",
    f6: "New versions download in the background and install after you close the launcher.",
    faqTitle: "Questions",
    q1: "Do I need a Minecraft licence?",
    a1: "With a licence every server is open to you. On an Xbox account without Java the game runs offline: singleplayer, LAN and offline-mode servers.",
    source: "Source code",
    disclaimer: "An unofficial launcher. Not a Minecraft product and not associated with Mojang Studios or Microsoft.",
  };
  var RU_EXTRA = {
    pageTitle: 'MC Launcher — лаунчер Minecraft для Windows',
    langSwitch: 'Switch to English',
    langOther: 'EN',
    version: 'Версия {v}',
    mb: '{n} МБ',
    codeBad: 'Код выглядит так: MCL-XXXX-XXXX-XXXX.',
    codeOpening: 'Открываем MC Launcher… Нажми там «Активировать». Ничего не открылось? Сначала установи лаунчер:',
  };

  var RU_LANG = /^(ru|uk|be|kk)\b/i;
  var CIS_ZONE = /^(Europe\/(Moscow|Kaliningrad|Samara|Volgograd|Saratov|Ulyanovsk|Astrakhan|Kirov|Minsk|Kiev|Kyiv|Simferopol|Chisinau)|Asia\/(Yekaterinburg|Omsk|Novosibirsk|Barnaul|Tomsk|Novokuznetsk|Krasnoyarsk|Irkutsk|Chita|Yakutsk|Khandyga|Vladivostok|Ust-Nera|Magadan|Sakhalin|Srednekolymsk|Kamchatka|Anadyr|Almaty|Qostanay|Aqtobe|Aqtau|Atyrau|Oral|Qyzylorda|Bishkek|Tashkent|Samarkand|Dushanbe|Ashgabat|Baku|Yerevan))$/;

  function saved() {
    try {
      var v = localStorage.getItem('mcl-lang');
      return v === 'ru' || v === 'en' ? v : '';
    } catch (e) {
      return '';
    }
  }

  function detect() {
    var langs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || '']);
    if (RU_LANG.test(langs[0] || '')) return 'ru';
    var zone = '';
    try {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch (e) { /* no Intl */ }
    return CIS_ZONE.test(zone) ? 'ru' : 'en';
  }

  var ru = {}; // the page's own Russian, read once from the HTML
  var listeners = [];
  var lang = saved() || detect();
  document.documentElement.lang = lang;
  if (lang === 'en') document.documentElement.classList.add('i18n-pending');

  function t(key, vars) {
    var s = (lang === 'en' ? EN[key] : RU_EXTRA[key] || ru[key]) || '';
    for (var k in vars || {}) s = s.replace('{' + k + '}', vars[k]);
    return s;
  }

  function each(attr, fn) {
    var list = document.querySelectorAll('[' + attr + ']');
    for (var i = 0; i < list.length; i++) fn(list[i], list[i].getAttribute(attr));
  }

  function remember() {
    each('data-t', function (el, k) { if (!(k in ru)) ru[k] = el.innerHTML; });
    each('data-t-alt', function (el, k) { if (!(k + ':alt' in ru)) ru[k + ':alt'] = el.getAttribute('alt'); });
    each('data-t-aria', function (el, k) { if (!(k + ':aria' in ru)) ru[k + ':aria'] = el.getAttribute('aria-label'); });
    var desc = document.querySelector('meta[name="description"]');
    ru.pageDesc = desc ? desc.content : '';
  }

  function apply() {
    var en = lang === 'en';
    each('data-t', function (el, k) { el.innerHTML = en ? EN[k] || ru[k] : ru[k]; });
    each('data-t-alt', function (el, k) { el.setAttribute('alt', en ? EN[k] || ru[k + ':alt'] : ru[k + ':alt']); });
    each('data-t-aria', function (el, k) { el.setAttribute('aria-label', en ? EN[k] || ru[k + ':aria'] : RU_EXTRA[k] || ru[k + ':aria']); });
    document.title = t('pageTitle');
    var desc = document.querySelector('meta[name="description"]');
    if (desc) desc.content = en ? EN.pageDesc : ru.pageDesc;
    document.documentElement.lang = lang;
    document.documentElement.classList.remove('i18n-pending');
    for (var i = 0; i < listeners.length; i++) listeners[i](lang);
  }

  function set(next) {
    lang = next === 'en' ? 'en' : 'ru';
    try {
      localStorage.setItem('mcl-lang', lang);
    } catch (e) { /* not kept, fine */ }
    apply();
  }

  document.addEventListener('DOMContentLoaded', function () {
    remember();
    apply();
    var btn = document.querySelector('.lang');
    if (btn) btn.addEventListener('click', function () { set(lang === 'en' ? 'ru' : 'en'); });
  });

  window.MCL_I18N = {
    t: t,
    lang: function () { return lang; },
    onChange: function (fn) { listeners.push(fn); },
  };
})();
