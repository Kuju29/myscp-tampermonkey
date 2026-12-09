// ==UserScript==
// @name         YouTube Auto Play Short
// @version      26.12.09
// @description  Automatically pick and play short, high‑view videos (with optional language matching) when a video ends, falling back to endscreen if sidebar fails.
// @match        *://www.youtube.com/*
// @icon         https://www.youtube.com/favicon.ico
// @updateURL    https://github.com/Kuju29/myscp-tampermonkey/raw/refs/heads/main/YouTube%20Auto%20Play%20Short/YouTube%20Auto%20Play%20Short.user.js
// @downloadURL  https://github.com/Kuju29/myscp-tampermonkey/raw/refs/heads/main/YouTube%20Auto%20Play%20Short/YouTube%20Auto%20Play%20Short.user.js
// @grant        GM_registerMenuCommand
// @run-at       document-start
// ==/UserScript==

(function() {
    'use strict';

    const settingsKey = "youtubeAutoPlaySettings";
    const defaultSettings = {
        maxDuration: 600,
        minViews: 1_000_000,
        maxAgeYears: 99,
        neverwatched: true,
        detectLanguage: true,
        removeWhenReload: false,
        removewhanreload: false,
        debugDrops: false
    };

    const UNWATCHED_WEIGHT = 10;

    const STORAGE_KEYS = { playedIds: "playedVideoIds", history: "youtubeAutoPlayHistory" };

    const PICK = {
        historyLimit: 400,
        channelMemory: 12,
        cooldownMs: 3 * 24 * 60 * 60 * 1000,
        minHistoryFactor: 0.03,
        channelPenalty: 2,
        rankSpread: 0.5,
        currentRememberMs: 12 * 60 * 60 * 1000
    };

    const selectorList = (...items) => items.filter(Boolean).join(', ');

    const SELECTORS = {
        settingsPanel: '#settings-panel',

        currentVideoTitleCandidates: [
            'ytd-watch-metadata #title h1 yt-formatted-string[title]',
            'ytd-watch-metadata #title h1 yt-formatted-string',
            'ytd-watch-metadata h1 yt-formatted-string[title]',
            'ytd-watch-metadata h1 yt-formatted-string',
            '#above-the-fold #title h1 yt-formatted-string[title]',
            '#above-the-fold #title h1 yt-formatted-string',
            'ytd-watch-metadata h1',
            'yt-video-title-header-view-model h2',
            '[class*="VideoTitleHeaderViewModelTitle"]',
            '[class*="video-title-header-view-model__title"]',
            'meta[property="og:title"]',
            'meta[name="title"]'
        ],

        currentChannel: selectorList(
            'ytd-watch-metadata ytd-channel-name a',
            'ytd-watch-metadata #channel-name a',
            '#owner ytd-channel-name a',
            'ytd-video-owner-renderer ytd-channel-name a',
            'ytd-watch-metadata ytd-channel-name',
            'span[itemprop="author"] link[itemprop="name"]'
        ),
        currentChannelScope: 'ytd-watch-metadata, #above-the-fold, #owner',

        sidebarRoots: 'ytd-watch-next-secondary-results-renderer, #related, #secondary',

        sidebarItems: selectorList(
            'ytd-watch-next-secondary-results-renderer yt-lockup-view-model',
            '#secondary yt-lockup-view-model',
            '#related yt-lockup-view-model',
            'ytd-watch-next-secondary-results-renderer ytd-compact-video-renderer',
            '#secondary ytd-compact-video-renderer',
            '#related ytd-compact-video-renderer',
            'ytd-watch-next-secondary-results-renderer ytd-compact-playlist-renderer',
            '#secondary ytd-compact-playlist-renderer',
            '#related ytd-compact-playlist-renderer'
        ),

        fallbackItems: selectorList(
            'yt-lockup-view-model',
            'ytd-compact-video-renderer',
            'ytd-compact-playlist-renderer'
        ),

        modern: {
            titleLink: selectorList(
                'a.ytLockupMetadataViewModelTitle[href*="/watch"]',
                'a.yt-lockup-metadata-view-model__title[href*="/watch"]',
                'a.yt-lockup-metadata-view-model-wiz__title[href*="/watch"]',
                'a[class*="LockupMetadata"][class*="Title"][href*="/watch"]',
                'a[class*="lockup-metadata"][class*="title"][href*="/watch"]',
                'a#video-title-link[href*="/watch"]',
                'a#video-title[href*="/watch"]',
                'h3 a[href*="/watch?v="]',
                'a[aria-label][href*="/watch?v="]'
            ),

            contentImageLink: selectorList(
                'a.ytLockupViewModelContentImage[href*="/watch"]',
                'a.yt-lockup-view-model__content-image[href*="/watch"]',
                'a.yt-lockup-view-model-wiz__content-image[href*="/watch"]',
                'a[class*="LockupViewModelContentImage"][href*="/watch"]',
                'a[class*="content-image"][href*="/watch"]',
                'a#thumbnail[href*="/watch"]',
                'a[href*="/watch?v="]'
            ),

            titleSpan: selectorList(
                '.ytLockupMetadataViewModelTitle [role="text"]',
                '.ytLockupMetadataViewModelTitle span',
                '.yt-lockup-metadata-view-model__title span.yt-core-attributed-string',
                '.yt-lockup-metadata-view-model-wiz__title span.yt-core-attributed-string',
                '.yt-lockup-metadata-view-model__heading-reset [role="text"]',
                '[class*="LockupMetadata"][class*="Title"] [role="text"]',
                '[class*="LockupMetadata"][class*="Title"] span',
                '[class*="lockup-metadata"][class*="title"] [role="text"]',
                '#video-title'
            ),

            heading: selectorList(
                '.ytLockupMetadataViewModelHeadingReset',
                '.yt-lockup-metadata-view-model__heading-reset',
                '[class*="LockupMetadata"][class*="HeadingReset"]',
                'h3[title]',
                'h3'
            ),

            metadataContainer: selectorList(
                '.ytLockupMetadataViewModelMetadata',
                '.ytLockupViewModelMetadata',
                '.yt-lockup-view-model-wiz__metadata',
                '.yt-lockup-metadata-view-model__metadata',
                '.yt-lockup-metadata-view-model-wiz__metadata',
                '.yt-lockup-view-model__metadata',
                'ytd-video-meta-block',
                '[class*="LockupMetadata"][class*="Metadata"]',
                '[class*="metadata"]'
            ),

            metadataRow: selectorList(
                '.ytContentMetadataViewModelMetadataRow',
                '.yt-content-metadata-view-model__metadata-row',
                '.yt-content-metadata-view-model-wiz__metadata-row',
                '[class*="ContentMetadata"][class*="MetadataRow"]',
                '[class*="metadata-row"]',
                '#metadata-line'
            ),

            metadataText: selectorList(
                '.ytContentMetadataViewModelMetadataText',
                '[class*="ContentMetadata"][class*="MetadataText"]',
                '[class*="metadata-text"]',
                'span[role="text"]',
                'span'
            ),

            badgeDuration: selectorList(
                '.ytBadgeShapeText',
                '.yt-badge-shape__text',
                '.badge-shape__text',
                '.badge-shape-wiz__text',
                '.yt-thumbnail-bottom-overlay-view-model .badge-shape-wiz__text',
                'ytd-thumbnail-overlay-time-status-renderer #text',
                '[class*="BadgeShapeText"]',
                '[class*="badge"][class*="text"]',
                '[class*="Badge"][class*="Text"]'
            ),

            badgeHost: selectorList(
                'badge-shape[aria-label]',
                '[class*="BadgeShapeHost"][aria-label]',
                '[class*="badge-shape"][aria-label]',
                'ytd-thumbnail-overlay-time-status-renderer [aria-label]'
            ),

            watchedBar: selectorList(
                '.ytThumbnailOverlayProgressBarHostWatchedProgressBarHostWatchedProgressBarSegment',
                '.ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment',
                '[class*="ProgressBar"][class*="Watched"]',
                '[class*="progress"][class*="watched"]',
                'ytd-thumbnail-overlay-resume-playback-renderer #progress'
            )
        },

        autoplayToggle: '.ytp-autonav-toggle-button-container .ytp-autonav-toggle-button, .ytp-autonav-toggle-button',
        nextButton: '.ytp-next-button[aria-disabled="false"]',
        player: '#movie_player, .html5-video-player',

        endscreenItem: '.html5-endscreen .ytp-videowall-still, .html5-endscreen .ytp-modern-videowall-still',
        endscreenTitle: '.ytp-videowall-still-info-title, .ytp-modern-videowall-still-info-title',
        endscreenAuthor: '.ytp-videowall-still-info-author, .ytp-modern-videowall-still-info-author',
        endscreenDuration: '.ytp-videowall-still-info-duration, .ytp-modern-videowall-still-info-duration, .ytp-videowall-still-info-length, .ytp-modern-videowall-still-info-length',
        endscreenViewsDate: '.ytp-modern-videowall-still-view-count-and-date-info, .ytp-videowall-still-view-count, .ytp-modern-videowall-still-view-count'
    };

    const FUZZY = {
        sidebarRoot: [['watch', 'next', 'secondary', 'results'], ['secondary', 'results']],
        card: [['lockup', 'view', 'model'], ['compact', 'video', 'renderer'], ['compact', 'playlist', 'renderer'], ['compact', 'radio', 'renderer']],
        titleLink: [['lockup', 'metadata', 'title'], ['video', 'title', 'link'], ['video', 'title']],
        contentImageLink: [['lockup', 'content', 'image'], ['content', 'image'], ['thumbnail']],
        titleSpan: [['lockup', 'metadata', 'title'], ['video', 'title']],
        heading: [['lockup', 'metadata', 'heading'], ['heading', 'reset']],
        metadataContainer: [['lockup', 'metadata', 'metadata'], ['video', 'meta', 'block'], ['lockup', 'metadata']],
        metadataRow: [['content', 'metadata', 'row'], ['metadata', 'row'], ['metadata', 'line']],
        metadataText: [['content', 'metadata', 'text'], ['metadata', 'text']],
        badgeDuration: [['badge', 'shape', 'text'], ['badge', 'text'], ['time', 'status']],
        badgeHost: [['badge', 'shape'], ['time', 'status']],
        watchedBar: [['progress', 'watched'], ['progress', 'segment'], ['resume', 'playback']],
        autoplayToggle: [['autonav', 'toggle', 'button'], ['autonav', 'toggle']],
        nextButton: [['next', 'button']],
        endscreenRoot: [['html5', 'endscreen'], ['videowall', 'endscreen'], ['endscreen', 'content']],
        endscreenItem: [['videowall', 'still'], ['endscreen', 'still'], ['endscreen', 'item']],
        endscreenTitle: [['still', 'info', 'title'], ['still', 'title']],
        endscreenAuthor: [['still', 'info', 'author'], ['still', 'author']],
        endscreenDuration: [['still', 'info', 'duration'], ['still', 'info', 'length'], ['still', 'duration']],
        endscreenViewsDate: [['view', 'count', 'date'], ['view', 'count']],
        channelName: [['channel', 'name']]
    };

    const EVENTS_TO_BLOCK = [
        "visibilitychange","webkitvisibilitychange","blur","hasFocus",
        "mouseleave","mouseout","mozvisibilitychange","msvisibilitychange"
    ];

    const BLUR_WHITELIST = [HTMLInputElement, HTMLAnchorElement, HTMLSpanElement, HTMLParagraphElement];
    const HOVER_BLACKLIST = [HTMLIFrameElement, HTMLHtmlElement, HTMLBodyElement, HTMLHeadElement, HTMLFrameSetElement, HTMLFrameElement];

    const REGEX = {
        videoId: /[?&]v=([^&#]+)/,
        viewsSuffix: /(views?|การดู)/i,
        viewWords: /(การดู|ครั้ง|views?\b|vues?\b|visualizaci[oó]n(?:es)?|visualiza[cç](?:ão|ões)|visualizzazioni|aufrufe|weergaven|wyświetle[nń]|zhlédnutí|megtekintés|vizionări|visningar|visninger|näyttökertaa|görüntüleme|просмотр\w*|переглядів|προβολές|צפיות|مشاهدة|مشاهدات|بازدید|बार देखा गया|ভিউ|பார்வைகள்|lượt xem|x ditonton|tayangan|kali ditonton|回視聴|次观看|次觀看|觀看次數|조회수)/iu,
        durationSplit: /:/,
        ageYear: /(\d+)\s*(ปี|year|years)/i,
        ageMonth: /(\d+)\s*(เดือน|month|months)/i,
        ageWeek: /(\d+)\s*(สัปดาห์|week|weeks)/i,
        ageDay: /(\d+)\s*(วัน|day|days)/i,
        ageHour: /(\d+)\s*(ชั่วโมง|hour|hours)/i,
        ageMinute: /(\d+)\s*(นาที|minute|minutes)/i
    };

    const LANG_PATTERNS = {
        thai: /[฀-๿]/g,
        lao: /[຀-໿]/g,
        korean: /[가-힯]/g,
        japanese: /[぀-ヿ]/g,
        cjk: /[一-鿿]/g
    };

    const SCRIPT_LANGS = [
        ['arabic', /\p{Script=Arabic}/gu],
        ['hebrew', /\p{Script=Hebrew}/gu],
        ['cyrillic', /\p{Script=Cyrillic}/gu],
        ['greek', /\p{Script=Greek}/gu],
        ['devanagari', /\p{Script=Devanagari}/gu],
        ['bengali', /\p{Script=Bengali}/gu],
        ['gurmukhi', /\p{Script=Gurmukhi}/gu],
        ['gujarati', /\p{Script=Gujarati}/gu],
        ['oriya', /\p{Script=Oriya}/gu],
        ['tamil', /\p{Script=Tamil}/gu],
        ['telugu', /\p{Script=Telugu}/gu],
        ['kannada', /\p{Script=Kannada}/gu],
        ['malayalam', /\p{Script=Malayalam}/gu],
        ['sinhala', /\p{Script=Sinhala}/gu],
        ['myanmar', /\p{Script=Myanmar}/gu],
        ['khmer', /\p{Script=Khmer}/gu],
        ['tibetan', /\p{Script=Tibetan}/gu],
        ['georgian', /\p{Script=Georgian}/gu],
        ['armenian', /\p{Script=Armenian}/gu],
        ['ethiopic', /\p{Script=Ethiopic}/gu],
        ['mongolian', /\p{Script=Mongolian}/gu]
    ];

    const DIGIT_ZEROS = [0x0660, 0x06F0, 0x07C0, 0x0966, 0x09E6, 0x0A66, 0x0AE6, 0x0B66, 0x0BE6, 0x0C66, 0x0CE6, 0x0D66, 0x0DE6, 0x0E50, 0x0ED0, 0x0F20, 0x1040, 0x1090, 0x17E0, 0x1810, 0xFF10];

    const BASE_VIEW_UNITS = [
        ['พันล้าน', 1e9], ['ล้าน', 1e6], ['แสน', 1e5], ['หมื่น', 1e4], ['พัน', 1e3],
        ['k', 1e3], ['m', 1e6], ['b', 1e9]
    ];

    const TIME_UNITS = ['year', 'month', 'week', 'day', 'hour', 'minute', 'second'];


    function loadSettings() {
        const saved = localStorage.getItem(settingsKey);
        if (!saved) return;
        try {
            const parsed = JSON.parse(saved);
            Object.assign(defaultSettings, parsed);
            if (parsed.removewhanreload && !parsed.removeWhenReload) {
                defaultSettings.removeWhenReload = true;
            }
        } catch(e){ console.error("Failed to parse settings:", e); }
    }

    function saveSettingsFromUI() {
        defaultSettings.maxDuration = parseInt(document.getElementById('setting-maxDuration').value, 10);
        defaultSettings.minViews = parseInt(document.getElementById('setting-minViews').value, 10);
        defaultSettings.maxAgeYears = parseInt(document.getElementById('setting-maxAgeYears').value, 10);
        defaultSettings.neverwatched = document.getElementById('setting-neverwatched').checked;
        defaultSettings.detectLanguage= document.getElementById('setting-detectLanguage').checked;
        defaultSettings.removeWhenReload = document.getElementById('setting-removeWhenReload').checked;
        defaultSettings.debugDrops = document.getElementById('setting-debugDrops').checked;
        localStorage.setItem(settingsKey, JSON.stringify(defaultSettings));
        console.log("Settings saved:", defaultSettings);
    }

    function createSettingsUI() {
        if (document.querySelector(SELECTORS.settingsPanel)) return;

        const div = (style={}) => { const d=document.createElement('div'); Object.assign(d.style, style); return d; };
        const label = (text) => { const l=document.createElement('label'); l.appendChild(document.createTextNode(text)); return l; };

        const container = document.createElement('div');
        container.id = 'settings-panel';
        Object.assign(container.style, {
            position:'fixed', top:'0', right:'0', width:'300px',
            background:'linear-gradient(135deg, rgb(24 24 25) 0%, rgb(84 27 141) 100%)',
            color:'#fff', borderRadius:'8px 0 0 8px', boxShadow:'0 2px 10px rgba(0,0,0,0.3)',
            padding:'20px', fontFamily:'sans-serif', fontSize:'14px', opacity:'0.95', zIndex:9999
        });

        const header = div({ textAlign:'right' });
        const closeBtn = document.createElement('button');
        closeBtn.id = 'close-settings';
        closeBtn.type = 'button';
        closeBtn.textContent = 'X';
        header.appendChild(closeBtn);
        container.appendChild(header);

        const title = document.createElement('h3');
        title.style.margin = '0 0 10px 0';
        title.textContent = 'Auto Short Play Settings';
        container.appendChild(title);

        const numField = (text, id, value) => {
            const wrap = div({ marginBottom:'5px' });
            const lab = label(text);
            const input = document.createElement('input');
            input.type = 'number';
            input.id = id;
            input.value = String(value);
            input.style.width = '100%';
            wrap.append(lab, input);
            return wrap;
        };

        const checkboxField = (text, id, checked) => {
            const wrap = div({ marginBottom:'5px' });
            const lab = document.createElement('label');
            const input = document.createElement('input');
            input.type = 'checkbox';
            input.id = id;
            input.checked = !!checked;
            lab.append(input, document.createTextNode(' ' + text));
            wrap.appendChild(lab);
            return wrap;
        };

        container.appendChild(numField('Max Duration (sec)', 'setting-maxDuration', defaultSettings.maxDuration));
        container.appendChild(numField('Min Views', 'setting-minViews', defaultSettings.minViews));
        container.appendChild(numField('Max Age (years)', 'setting-maxAgeYears', defaultSettings.maxAgeYears));
        container.appendChild(checkboxField('Prioritize Unwatched', 'setting-neverwatched', defaultSettings.neverwatched));
        container.appendChild(checkboxField('Language Match', 'setting-detectLanguage', defaultSettings.detectLanguage));
        container.appendChild(checkboxField('Reset Played on Reload', 'setting-removeWhenReload', defaultSettings.removeWhenReload));
        container.appendChild(checkboxField('Debug Dropped Items', 'setting-debugDrops', defaultSettings.debugDrops));

        const actions = div({ textAlign:'right', marginTop:'10px' });
        const saveBtn = document.createElement('button');
        saveBtn.id = 'save-settings';
        saveBtn.type = 'button';
        saveBtn.textContent = 'Save';
        actions.appendChild(saveBtn);
        container.appendChild(actions);

        document.body.appendChild(container);

        closeBtn.addEventListener('click', () => { container.style.display = 'none'; });
        saveBtn.addEventListener('click', () => { saveSettingsFromUI(); container.style.display = 'none'; });
    }
    function showSettingsUI(){ loadSettings(); if(!document.querySelector(SELECTORS.settingsPanel)) createSettingsUI(); else document.querySelector(SELECTORS.settingsPanel).style.display='block'; }
    if (typeof GM_registerMenuCommand!=='undefined') GM_registerMenuCommand("Short Play Settings", showSettingsUI);


    function classTokens(el) {
        const out = new Set();
        const add = (s) => String(s || '')
            .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
            .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
            .toLowerCase()
            .split(/[^a-z0-9]+/)
            .forEach(t => { if (t) out.add(t); });
        add(el.tagName);
        const cls = typeof el.className === 'string' ? el.className : el.getAttribute?.('class');
        if (cls) cls.split(/\s+/).forEach(add);
        if (el.id) add(el.id);
        return out;
    }

    function hasTokens(el, set) {
        const t = classTokens(el);
        return set.every(x => t.has(x));
    }

    function fuzzyAll(root, sets, filter) {
        if (!root || !sets) return [];
        const nodes = Array.from(root.querySelectorAll('*'));
        for (const set of sets) {
            const hits = nodes.filter(el => hasTokens(el, set) && (!filter || filter(el)));
            if (hits.length) return hits;
        }
        return [];
    }

    function fuzzyFirst(root, sets, filter) {
        if (!root || !sets) return null;
        const nodes = Array.from(root.querySelectorAll('*'));
        for (const set of sets) {
            const hit = nodes.find(el => hasTokens(el, set) && (!filter || filter(el)));
            if (hit) return hit;
        }
        return null;
    }

    function safeQueryAll(root, css) {
        if (!root || !css) return [];
        try { return Array.from(root.querySelectorAll(css)); } catch(e) { return []; }
    }

    function queryFirst(root, css, fuzzyKey, filter) {
        const hit = safeQueryAll(root, css).find(el => !filter || filter(el));
        if (hit) return hit;
        return fuzzyFirst(root, FUZZY[fuzzyKey], filter);
    }

    function queryAll(root, css, fuzzyKey, filter) {
        const hits = safeQueryAll(root, css).filter(el => !filter || filter(el));
        const extra = fuzzyAll(root, FUZZY[fuzzyKey], filter).filter(el => !hits.includes(el));
        if (!extra.length) return hits;
        return hits.concat(extra).sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1);
    }

    function outermost(list) {
        const set = new Set(list);
        return list.filter(el => {
            for (let p = el.parentElement; p; p = p.parentElement) if (set.has(p)) return false;
            return true;
        });
    }

    const isAnchorWithVideo = (el) => el.tagName === 'A' && !!getVideoIdFromUrl(el.getAttribute('href'));


    const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    function normalizeDigits(text) {
        return String(text || '').replace(/\u066B/g, '.').replace(/\u066C/g, ',').replace(/\p{Nd}/gu, (d) => {
            const cp = d.codePointAt(0);
            if (cp < 0x80) return d;
            for (const zero of DIGIT_ZEROS) if (cp >= zero && cp <= zero + 9) return String(cp - zero);
            return d;
        });
    }

    function getPageLang() {
        return document.documentElement?.getAttribute('lang') || navigator.language || 'en';
    }

    function safeLocales(list) {
        const out = [];
        for (const l of list) {
            try { if (Intl.NumberFormat.supportedLocalesOf([l]).length) out.push(l); } catch(e) {}
        }
        return [...new Set(out)];
    }

    const localeCache = new Map();

    function getLocaleData() {
        const lang = getPageLang();
        if (!localeCache.has(lang)) localeCache.set(lang, buildLocaleData(lang));
        return localeCache.get(lang);
    }

    function buildLocaleData(lang) {
        const locales = safeLocales([lang, 'en', 'th']);
        const primary = locales[0] || 'en';

        let decimal = '.';
        try {
            decimal = normalizeDigits(new Intl.NumberFormat(primary).formatToParts(1.5).find(p => p.type === 'decimal')?.value || '.');
        } catch(e) {}

        const unitMap = new Map();
        const addUnit = (word, factor) => {
            const key = String(word || '').trim().toLowerCase();
            if (key && factor > 1 && !unitMap.has(key)) unitMap.set(key, factor);
        };
        for (const loc of locales) {
            for (const display of ['short', 'long']) {
                let fmt;
                try { fmt = new Intl.NumberFormat(loc, { notation: 'compact', compactDisplay: display }); } catch(e) { continue; }
                for (let k = 3; k <= 12; k++) {
                    for (const m of [1, 2, 5]) {
                        const value = m * 10 ** k;
                        const parts = fmt.formatToParts(value);
                        const word = parts.filter(p => p.type === 'compact').map(p => p.value).join('');
                        const shown = parseFloat(normalizeDigits(parts.filter(p => ['integer', 'decimal', 'fraction'].includes(p.type))
                            .map(p => p.type === 'decimal' ? '.' : p.value).join('')));
                        if (word && shown > 0) addUnit(word, Math.round(value / shown));
                    }
                }
            }
            if (loc === primary) BASE_VIEW_UNITS.forEach(([w, f]) => addUnit(w, f));
        }
        BASE_VIEW_UNITS.forEach(([w, f]) => addUnit(w, f));

        const units = Array.from(unitMap.entries()).sort((a, b) => b[0].length - a[0].length);
        const unitRegex = new RegExp(
            '(\\d+(?:[.,\\u00a0\\u202f\' ]\\d{3})*(?:[.,]\\d+)?)\\s*(' + units.map(([w]) => escapeRegex(w).replace(/\\?\s+/g, '\\s*')).join('|') + ')',
            'giu'
        );

        const timeWords = {};
        TIME_UNITS.forEach(u => { timeWords[u] = new Set(); });
        for (const loc of locales) {
            for (const unitDisplay of ['long', 'short']) {
                for (const u of TIME_UNITS) {
                    let fmt;
                    try { fmt = new Intl.NumberFormat(loc, { style: 'unit', unit: u, unitDisplay }); } catch(e) { continue; }
                    for (const n of [1, 2, 3, 5, 11, 21, 22, 100]) {
                        const word = fmt.formatToParts(n).filter(p => p.type === 'unit').map(p => p.value).join('').trim();
                        if (word && /\p{L}/u.test(word)) timeWords[u].add(word.toLowerCase());
                    }
                }
            }
        }
        const timeRegex = {};
        for (const u of TIME_UNITS) {
            const words = Array.from(timeWords[u]).sort((a, b) => b.length - a.length)
                .map(w => escapeRegex(w) + (w.length <= 2 ? '(?![\\p{L}])' : ''));
            timeRegex[u] = words.length ? new RegExp('(\\d+)\\s*(?:' + words.join('|') + ')', 'iu') : null;
        }

        const agoPatterns = [];
        for (const loc of safeLocales([primary, 'en'])) {
            for (const style of ['long', 'short']) {
                let rtf;
                try { rtf = new Intl.RelativeTimeFormat(loc, { numeric: 'always', style }); } catch(e) { continue; }
                for (const u of TIME_UNITS) {
                    for (const n of [1, 2, 3, 5, 11, 21, 22, 100]) {
                        const parts = rtf.formatToParts(-n, u);
                        const hasNumber = parts.some(p => p.type === 'integer');
                        const source = parts.map(p => p.type === 'integer' ? '(\\d+)' : escapeRegex(p.value).replace(/\s+/g, '\\s*')).join('');
                        if (!source.trim()) continue;
                        try { agoPatterns.push({ re: new RegExp(source, 'iu'), unit: u, n: hasNumber ? null : n }); } catch(e) {}
                    }
                }
            }
        }

        return { lang: primary, decimal, units, unitMap, unitRegex, timeRegex, agoPatterns };
    }

    function isSpacedScriptChar(ch) {
        return /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Armenian}\p{Script=Georgian}.]/u.test(ch || '');
    }

    function parseLocaleNumber(str, decimal) {
        let s = String(str || '').replace(/[\s  ']/g, '');
        if (decimal === ',') s = s.replace(/\./g, '').replace(/,/g, '.');
        else s = s.replace(/,/g, '');
        return parseFloat(s);
    }

    function findViewUnitMatch(text) {
        const loc = getLocaleData();
        const t = normalizeDigits(text).replace(/ | /g, ' ');
        loc.unitRegex.lastIndex = 0;
        for (const m of t.matchAll(loc.unitRegex)) {
            const unit = m[2];
            const next = t.charAt(m.index + m[0].length);
            if (isSpacedScriptChar(unit.slice(-1)) && /[\p{L}\p{M}]/u.test(next)) continue;
            const factor = loc.unitMap.get(unit.toLowerCase().replace(/\s+/g, ' ')) ||
                loc.unitMap.get(unit.toLowerCase()) ||
                Array.from(loc.unitMap.entries()).find(([w]) => w.replace(/\s+/g, '') === unit.toLowerCase().replace(/\s+/g, ''))?.[1];
            if (!factor) continue;
            const num = parseLocaleNumber(m[1], loc.decimal);
            if (isFinite(num)) return { value: Math.round(num * factor), index: m.index };
        }
        return null;
    }

    function matchAgo(text) {
        const t = normalizeDigits(text);
        const loc = getLocaleData();
        for (const p of loc.agoPatterns) {
            const m = t.match(p.re);
            if (m) return { unit: p.unit, n: p.n != null ? p.n : +m[1] };
        }
        return null;
    }

    function matchTimeUnit(text, units = TIME_UNITS) {
        const t = normalizeDigits(text);
        const loc = getLocaleData();
        for (const u of units) {
            const re = loc.timeRegex[u];
            const m = re && t.match(re);
            if (m) return { unit: u, n: +m[1] };
        }
        return null;
    }

    function unitToYears(unit, n) {
        if (unit === 'year') return n;
        if (unit === 'month') return Math.floor(n / 12);
        if (unit === 'week') return Math.floor(n / 52);
        if (unit === 'day') return Math.floor(n / 365);
        return 0;
    }


    const safeDefine=(o,k,d)=>{try{Object.defineProperty(o,k,d);}catch(e){}};

    function getVideoIdFromUrl(url){
        if (!url) return null;
        try {
            const u = new URL(url, location.origin);
            const fromQuery = u.searchParams.get('v');
            if (fromQuery) return fromQuery;
            const shorts = u.pathname.match(/\/shorts\/([^/?#]+)/);
            if (shorts) return shorts[1];
            const embed = u.pathname.match(/\/embed\/([^/?#]+)/);
            if (embed) return embed[1];
        } catch(e) {
            const m = String(url).match(REGEX.videoId);
            if (m) return m[1];
        }
        return null;
    }

    function parseDuration(str){
        if(!str) return 0;
        return normalizeDigits(str).trim().split(':').reverse().map(Number)
            .reduce((acc,v,i)=>acc+ (Number.isFinite(v)?v:0)*60**i,0);
    }

    function parseDurationText(raw){
        const aria = normalizeDigits(raw).replace(/\b(LIVE|Premiering|ชมสด)\b/gi,'').trim();
        if(!aria) return 0;

        const hms = (h=0,m=0,s=0) => (h*3600 + m*60 + s);

        let m = aria.match(/(\d+)\s*:\s*(\d{1,2})\s*:\s*(\d{1,2})/);
        if(m) return hms(+m[1], +m[2], +m[3]);

        m = aria.match(/(?<!\d)(\d{1,3})\s*:\s*(\d{2})(?!\d)/);
        if(m) return hms(0, +m[1], +m[2]);

        const h = matchTimeUnit(aria, ['hour']);
        const mi = matchTimeUnit(aria, ['minute']);
        const s = matchTimeUnit(aria, ['second']);
        if (h || mi || s) return hms(h ? h.n : 0, mi ? mi.n : 0, s ? s.n : 0);

        m = aria.match(/(\d+)\s*h(?:ours?)?(?:[,\s]+(\d+)\s*m(?:in(?:utes?)?)?)?(?:[,\s]+(\d+)\s*s(?:ec(?:onds?)?)?)?/i);
        if(m) return hms(+m[1], m[2]?+m[2]:0, m[3]?+m[3]:0);
        m = aria.match(/(\d+)\s*minutes?(?:[,\s]+(\d+)\s*seconds?)?/i);
        if(m) return hms(0, +m[1], m[2]?+m[2]:0);
        m = aria.match(/(\d+)\s*seconds?/i);
        if(m) return hms(0, 0, +m[1]);

        m = aria.match(/(\d+)\s*ชั่วโมง(?:\s*(?:และ\s*)?(\d+)\s*นาที)?(?:\s*(?:และ\s*)?(\d+)\s*วินาที)?/);
        if(m) return hms(+m[1], m[2]?+m[2]:0, m[3]?+m[3]:0);
        m = aria.match(/(\d+)\s*นาที(?:\s*(?:และ\s*)?(\d+)\s*วินาที)?/);
        if(m) return hms(0, +m[1], m[2]?+m[2]:0);
        m = aria.match(/(\d+)\s*วินาที/);
        if(m) return hms(0, 0, +m[1]);

        m = aria.match(/(\d+)\s*時間(?:\s*(\d+)\s*分)?(?:\s*(\d+)\s*秒)?/);
        if(m) return hms(+m[1], m[2]?+m[2]:0, m[3]?+m[3]:0);
        m = aria.match(/(\d+)\s*시간(?:\s*(\d+)\s*분)?(?:\s*(\d+)\s*초)?/);
        if(m) return hms(+m[1], m[2]?+m[2]:0, m[3]?+m[3]:0);
        m = aria.match(/(\d+)\s*小时(?:\s*(\d+)\s*分钟)?(?:\s*(\d+)\s*秒)?/);
        if(m) return hms(+m[1], m[2]?+m[2]:0, m[3]?+m[3]:0);

        m = aria.match(/(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/i);
        if(m && (m[1]||m[2]||m[3])) return hms(m[1]?+m[1]:0, m[2]?+m[2]:0, m[3]?+m[3]:0);

        return 0;
    }

    function extractDurationFallbackFromAria(linkEl){
        if(!linkEl) return 0;
        return parseDurationText((linkEl.getAttribute('aria-label') || '').trim());
    }

    function shuffleArray(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(secureRandom()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}

    function secureRandom(){
        const c = globalThis.crypto;
        if (c && typeof c.getRandomValues === 'function') {
            const a = new Uint32Array(1);
            c.getRandomValues(a);
            return a[0] / 4294967296;
        }
        return Math.random();
    }

    function pickRandom(a){ if(!a.length) return null; return a[Math.floor(secureRandom()*a.length)]; }

    function cleanVideoTitle(text) {
        return String(text || '')
            .replace(/\s+-\s+YouTube$/i, '')
            .replace(/【[^】]*】/g, ' ')
            .replace(/\[[^\]]*\]/g, ' ')
            .replace(/\([^)]*\b(?:official|audio|video|mv|lyrics?|ver\.?|version)\b[^)]*\)/ig, ' ')
            .replace(/\b(?:official|music|video|official music video|mv|lyrics?|audio|sub(?:title)?s?)\b/ig, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function getReadableText(el) {
        if (!el) return '';
        return (
            el.getAttribute?.('title') ||
            el.getAttribute?.('aria-label') ||
            el.getAttribute?.('content') ||
            el.textContent ||
            ''
        ).trim();
    }

    function findFirstNonEmptyText(selectors, root = document) {
        for (const sel of selectors) {
            const nodes = safeQueryAll(root, sel);
            for (const node of nodes) {
                const text = getReadableText(node);
                if (text) return { node, text };
            }
        }
        return null;
    }

    function detectLanguage(text) {
        if (!defaultSettings.detectLanguage) return 'unknown';

        const t = cleanVideoTitle(text);
        if (!t) return 'unknown';

        const count = (re) => (t.match(re) || []).length;
        const thai = count(LANG_PATTERNS.thai);
        const lao = count(LANG_PATTERNS.lao);
        const korean = count(LANG_PATTERNS.korean);
        const japaneseKana = count(LANG_PATTERNS.japanese);
        const cjk = count(LANG_PATTERNS.cjk);

        if (thai || lao) return thai >= lao ? 'thai' : 'lao';
        if (korean) return 'korean';
        if (japaneseKana) return 'japanese';
        if (cjk) return 'cjk';

        let best = null;
        let bestCount = 0;
        for (const [name, re] of SCRIPT_LANGS) {
            const n = count(re);
            if (n > bestCount) { best = name; bestCount = n; }
        }
        if (best) return best;

        if (/\p{Script=Latin}/u.test(t)) return 'latin';

        return 'unknown';
    }

    function getCurrentVideoTitle() {
        const found = findFirstNonEmptyText(SELECTORS.currentVideoTitleCandidates);
        let title = found?.text || '';

        if (!title) title = document.title || '';

        title = cleanVideoTitle(title);

        if (defaultSettings.debugDrops) {
            console.debug('[AutoShort] Current title:', title || '(empty)', found?.node || '(fallback document.title)');
        }

        return title;
    }

    function getCurrentVideoLanguage() {
        const title = getCurrentVideoTitle();
        const lang = detectLanguage(title);
        if (defaultSettings.debugDrops) console.debug('[AutoShort] Current language:', lang, title);
        return lang;
    }

    function getCurrentChannel() {
        const el = queryFirst(document, SELECTORS.currentChannel, null) ||
            Array.from(document.querySelectorAll(SELECTORS.currentChannelScope))
                .map(scope => fuzzyFirst(scope, FUZZY.channelName, n => !!n.textContent.trim()))
                .find(Boolean);
        return (el?.getAttribute('content') || el?.textContent || '').trim();
    }


    function parseViews(text){
        if(!text) return 0;
        const t = normalizeDigits(String(text))
            .replace(/ /g, ' ')
            .replace(/การดู/g, '')
            .replace(/ครั้ง/g, '')
            .replace(/views?/ig, '')
            .trim();

        const unitMatch = findViewUnitMatch(t);
        if (unitMatch) return unitMatch.value;

        const m = t.match(/(\d+(?:[.,  ' ]\d{3})*(?:[.,]\d+)?)/);
        if (!m) return 0;
        const num = parseLocaleNumber(m[1], getLocaleData().decimal);
        if(!isFinite(num)) return 0;
        return Math.round(num);
    }

    function isAgeText(text){
        const t = String(text || '');
        if (/(ปี|เดือน|สัปดาห์|สัปดา|วัน|ชั่วโมง|ชม\.?|นาที|วิ(?:นาที)?|ที่แล้ว|วันนี้|ใหม่\b|year|month|week|day|hour|hr\b|minute|min\b|second|sec\b|ago|streamed)/i.test(t)) return true;
        if (!/\p{Nd}/u.test(t)) return false;
        return !!(matchAgo(t) || matchTimeUnit(t));
    }

    function isDurationText(text){
        return /^\s*\d{1,3}:\d{2}(?::\d{2})?\s*$/.test(normalizeDigits(text));
    }

    function isLikelyViewsText(text){
        const t = normalizeDigits(String(text || '')).trim();
        if (!/\d/.test(t)) return false;
        if (isDurationText(t) || isAgeText(t)) return false;
        return REGEX.viewWords.test(t) || !!findViewUnitMatch(t) || /^\d+(?:[.,  ' ]\d+)*$/.test(t);
    }

    function isViewLabel(text){
        const t = normalizeDigits(String(text || '')).trim();
        if (!/\d/.test(t) || isDurationText(t)) return false;
        if (REGEX.viewWords.test(t)) return true;
        if (matchAgo(t) || matchTimeUnit(t)) return false;
        return !!findViewUnitMatch(t);
    }

    function getTextParts(root, selector='span'){
        return safeQueryAll(root, selector)
            .map(el => el.textContent?.trim())
            .filter(Boolean);
    }

    function findDurationText(root){
        let parts = getTextParts(root, SELECTORS.modern.badgeDuration)
            .concat(getTextParts(root, '[aria-label]'));
        let found = parts.find(isDurationText);
        if (found) return found;
        parts = fuzzyAll(root, FUZZY.badgeDuration).map(el => el.textContent?.trim()).filter(Boolean);
        found = parts.find(isDurationText);
        if (found) return found;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
            if (isDurationText(node.textContent)) return node.textContent.trim();
        }
        return '';
    }

    function findDurationFromBadgeLabels(root){
        const badges = queryAll(root, SELECTORS.modern.badgeHost, 'badgeHost', el => el.hasAttribute('aria-label'));
        for (const b of badges) {
            const s = parseDurationText(b.getAttribute('aria-label'));
            if (s) return s;
        }
        return 0;
    }

    function findBestWatchLink(item){
        const valid = a => getVideoIdFromUrl(a.getAttribute('href') || a.href);
        const selectors = [
            SELECTORS.modern.titleLink,
            SELECTORS.modern.contentImageLink,
            'a[aria-label][href*="/watch"]',
            'a[href*="/watch?v="]',
            'a[href*="/shorts/"]'
        ];

        for (const sel of selectors) {
            const link = safeQueryAll(item, sel).find(valid);
            if (link) return link;
        }
        return fuzzyFirst(item, FUZZY.titleLink, isAnchorWithVideo) ||
            fuzzyFirst(item, FUZZY.contentImageLink, isAnchorWithVideo) ||
            Array.from(item.querySelectorAll('a[href]')).find(valid) ||
            null;
    }

    function parseUploadAge(text){
        if(!text) return 0;
        const t = normalizeDigits(String(text)).toLowerCase().trim();
        if (/(อัปเดตแล้ววันนี้|วันนี้|ใหม่\b|just now|moments ago)/i.test(t)) return 0;

        let m = t.match(/(\d+)\s*(ปี|years?|yr\b)/i); if(m) return +m[1];
        m = t.match(/(\d+)\s*(เดือน|months?|mo\b)/i); if(m) return Math.floor(+m[1] / 12);
        m = t.match(/(\d+)\s*(สัปดาห์|สัปดา|weeks?|wk\b)/i); if(m) return Math.floor(+m[1] / 52);
        m = t.match(/(\d+)\s*(วัน|days?)/i); if(m) return Math.floor(+m[1] / 365);
        m = t.match(/(\d+)\s*(ชั่วโมง|ชม\.?|hours?|hrs?|hr\b)/i); if(m) return 0;
        m = t.match(/(\d+)\s*(นาที|minutes?|mins?|min\b)/i); if(m) return 0;
        m = t.match(/(\d+)\s*(วินาที|seconds?|secs?|sec\b)/i); if(m) return 0;

        const ago = matchAgo(t) || matchTimeUnit(t);
        if (ago) return unitToYears(ago.unit, ago.n);
        return 0;
    }

    function getMetadataRows(item){
        const rows = queryAll(item, SELECTORS.modern.metadataRow, 'metadataRow');
        if (rows.length) return rows;
        return queryAll(item, SELECTORS.modern.metadataContainer, 'metadataContainer');
    }

    function findViewsFromLabels(rows){
        for (const row of rows) {
            const labeled = [row, ...row.querySelectorAll('[aria-label]')]
                .filter(el => el.hasAttribute?.('aria-label') && el.tagName !== 'A' && el.tagName !== 'BUTTON');
            for (const el of labeled) {
                const text = el.getAttribute('aria-label');
                if (isViewLabel(text)) return parseViews(text);
            }
        }
        return 0;
    }

    function findChannel(rows, title){
        for (const row of rows) {
            let parts = getTextParts(row, SELECTORS.modern.metadataText);
            if (!parts.length) parts = fuzzyAll(row, FUZZY.metadataText).map(el => el.textContent?.trim()).filter(Boolean);
            for (const p of parts) {
                if (!p || p === title) continue;
                if (isDurationText(p) || isAgeText(p) || isLikelyViewsText(p)) continue;
                if (/\p{L}/u.test(p)) return p.split(/[•·]/)[0].trim();
            }
        }
        return '';
    }

    function getVideoInfo(item){
        const titleLink = findBestWatchLink(item);
        const titleSpan = queryFirst(item, SELECTORS.modern.titleSpan, 'titleSpan', el => !!el.textContent?.trim() && !isDurationText(el.textContent));
        const heading = queryFirst(item, SELECTORS.modern.heading, 'heading');

        const title =
              titleSpan?.textContent?.trim() ||
              heading?.getAttribute?.('title') ||
              heading?.textContent?.trim() ||
              titleLink?.getAttribute?.('title') ||
              titleLink?.getAttribute?.('aria-label') ||
              titleLink?.textContent?.trim() ||
              '';

        const metadataNodes = getMetadataRows(item);

        let views = findViewsFromLabels(metadataNodes);
        let age = 0;

        for (const row of metadataNodes) {
            let parts = getTextParts(row, SELECTORS.modern.metadataText);
            if (!parts.length) parts = fuzzyAll(row, FUZZY.metadataText).map(el => el.textContent?.trim()).filter(Boolean);
            const rowText = row.textContent?.trim() || '';
            if (!parts.length && rowText) parts.push(rowText);

            const ageIndex = parts.findIndex(txt => isAgeText(txt) && /\p{Nd}/u.test(txt) && !isLikelyViewsText(txt));
            const anyAgeIndex = ageIndex >= 0 ? ageIndex : parts.findIndex(txt => isAgeText(txt));
            if (!age && ageIndex >= 0) age = parseUploadAge(parts[ageIndex]);

            if (!views) {
                const beforeAge = anyAgeIndex >= 0 ? parts.slice(0, anyAgeIndex).reverse() : [];
                const viewText = beforeAge.find(isLikelyViewsText) || parts.find(txt => REGEX.viewWords.test(txt) && /\p{Nd}/u.test(txt));
                if (viewText) views = parseViews(viewText);
            }

            if (!views && isAgeText(rowText) && /\p{Nd}/u.test(rowText)) {
                views = parseViews(rowText);
            }
        }

        const durationText = findDurationText(item);
        const duration = parseDuration(durationText) || findDurationFromBadgeLabels(item) || extractDurationFallbackFromAria(titleLink);

        const progress = !!queryFirst(item, SELECTORS.modern.watchedBar, 'watchedBar');
        const href = titleLink?.getAttribute('href') || titleLink?.href || '';
        const channel = findChannel(metadataNodes, title);

        return { title, views, age, duration, progress, href, channel, element: titleLink };
    }


    function findCardsByLinks(root){
        const idsIn = (el) => new Set(Array.from(el.querySelectorAll('a[href]'))
            .map(a => getVideoIdFromUrl(a.getAttribute('href'))).filter(Boolean));
        const cards = new Set();
        for (const a of root.querySelectorAll('a[href]')) {
            if (!getVideoIdFromUrl(a.getAttribute('href'))) continue;
            let node = a;
            while (node.parentElement && node.parentElement !== root && idsIn(node.parentElement).size <= 1) {
                node = node.parentElement;
            }
            if (node !== a || node.parentElement === root) cards.add(node);
        }
        return Array.from(cards);
    }

    function getSidebarItems(){
        let items = safeQueryAll(document, SELECTORS.sidebarItems);
        if (items.length) return items;

        items = safeQueryAll(document, SELECTORS.fallbackItems)
            .filter(item => item.closest(SELECTORS.sidebarRoots) || document.querySelector(SELECTORS.sidebarRoots) === null);
        if (items.length) return items;

        const roots = safeQueryAll(document, SELECTORS.sidebarRoots);
        const root = roots.find(r => r.querySelector('a[href*="/watch"]')) ||
            fuzzyFirst(document.body || document, FUZZY.sidebarRoot, r => !!r.querySelector('a[href*="/watch"]'));
        if (!root) return [];

        const fuzzyCards = outermost(fuzzyAll(root, FUZZY.card, el => !!el.querySelector('a[href]')));
        if (fuzzyCards.length) return fuzzyCards;

        return findCardsByLinks(root);
    }


    function normChannel(name){
        return String(name || '').replace(/\s+/g, ' ').trim().toLowerCase();
    }

    function loadHistory(){
        try {
            const h = JSON.parse(localStorage.getItem(STORAGE_KEYS.history) || 'null');
            if (h && typeof h.v === 'object' && h.v && Array.isArray(h.c)) return h;
        } catch(e) {}
        return { v: {}, c: [] };
    }

    function saveHistory(h){
        const entries = Object.entries(h.v).sort((a, b) => b[1] - a[1]).slice(0, PICK.historyLimit);
        const data = { v: Object.fromEntries(entries), c: h.c.slice(-PICK.channelMemory) };
        try { localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(data)); } catch(e) {}
    }

    function rememberPick(videoId, channel){
        const h = loadHistory();
        if (videoId) h.v[videoId] = Date.now();
        const ch = normChannel(channel);
        if (ch) h.c.push(ch);
        saveHistory(h);
    }

    function rememberCurrent(videoId, channel){
        if (!videoId) return;
        const h = loadHistory();
        const last = h.v[videoId];
        if (last && Date.now() - last < PICK.currentRememberMs) return;
        rememberPick(videoId, channel);
    }

    function pickVaried(candidates, baseWeight, useRank){
        const n = candidates.length;
        if (!n) return null;
        const h = loadHistory();
        const now = Date.now();
        const recent = h.c.slice(-PICK.channelMemory);

        const weights = candidates.map((v, i) => {
            let w = baseWeight(v);
            const last = v.videoId ? h.v[v.videoId] : 0;
            if (last) w *= Math.min(1, Math.max(PICK.minHistoryFactor, (now - last) / PICK.cooldownMs));
            const ch = normChannel(v.channel);
            if (ch) {
                const hits = recent.filter(x => x === ch).length;
                if (hits) w *= 1 / (1 + PICK.channelPenalty * hits);
            }
            if (useRank && n > 1) w *= (1 - PICK.rankSpread / 2) + PICK.rankSpread * i / (n - 1);
            return w > 0 && isFinite(w) ? w : 0;
        });

        const total = weights.reduce((a, b) => a + b, 0);
        if (!(total > 0)) return pickRandom(candidates);
        let r = secureRandom() * total;
        for (let i = 0; i < n; i++) {
            r -= weights[i];
            if (r < 0) return candidates[i];
        }
        return candidates[n - 1];
    }


    function parseViewsSimple(v){ return parseViews(v); }

    function getEndscreenViewsText(node){
        const direct = queryFirst(node, SELECTORS.endscreenViewsDate, 'endscreenViewsDate', el => !!el.textContent.trim());
        if (direct) return direct.textContent.trim();
        const author = queryFirst(node, SELECTORS.endscreenAuthor, 'endscreenAuthor')?.textContent.trim() || '';
        const segments = author.split(/[•·]/).map(s => s.trim()).filter(Boolean);
        const fromAuthor = segments.slice(1).find(isLikelyViewsText);
        if (fromAuthor) return fromAuthor;
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        let t;
        while ((t = walker.nextNode())) {
            for (const seg of t.textContent.split(/[•·]/)) {
                if (isLikelyViewsText(seg.trim())) return seg.trim();
            }
        }
        return '';
    }

    function getEndscreenData(node){
        const url = node.getAttribute('href') || node.querySelector?.('a[href]')?.getAttribute('href') || '';
        const title = queryFirst(node, SELECTORS.endscreenTitle, 'endscreenTitle')?.textContent.trim()
              || node.getAttribute('aria-label')
              || node.getAttribute('title')
              || '';
        const authorText = queryFirst(node, SELECTORS.endscreenAuthor, 'endscreenAuthor')?.textContent.trim() || '';
        const author = authorText.split(/[•·]/)[0].trim();
        const durText = queryFirst(node, SELECTORS.endscreenDuration, 'endscreenDuration')?.textContent.trim()
              || findDurationText(node)
              || '0:00';
        const viewsDate = getEndscreenViewsText(node);

        return {
            url,
            title,
            channel: author,
            views: parseViewsSimple(viewsDate),
            duration: parseDuration(durText)
        };
    }

    function getEndscreenItems(){
        const items = safeQueryAll(document, SELECTORS.endscreenItem);
        if (items.length) return items;
        const player = document.querySelector(SELECTORS.player) || document;
        const roots = queryAll(player, '.html5-endscreen', 'endscreenRoot');
        for (const root of roots) {
            const hits = outermost(fuzzyAll(root, FUZZY.endscreenItem, el => isAnchorWithVideo(el) || !!el.querySelector('a[href]')));
            if (hits.length) return hits;
            const links = Array.from(root.querySelectorAll('a[href]')).filter(isAnchorWithVideo);
            if (links.length) return links;
        }
        return [];
    }

    function fallbackToNextButton(){
        let btn = document.querySelector(SELECTORS.nextButton);
        if (!btn) {
            const player = document.querySelector(SELECTORS.player) || document;
            btn = fuzzyFirst(player, FUZZY.nextButton, el => el.getAttribute('aria-disabled') === 'false') ||
                document.querySelector('[aria-keyshortcuts="SHIFT+n"][aria-disabled="false"]');
        }
        if(!btn){
            console.log("[AutoShort] No next button");
            return;
        }
        console.log("[AutoShort] Clicking NEXT button");
        btn.click();
    }

    function pickVideoFromEndscreen(){
        const items = getEndscreenItems();
        console.log("[AutoShort] Endscreen items:", items.length);

        if(!items.length){
            console.log("[AutoShort] No endscreen items -> fallback NEXT");
            fallbackToNextButton();
            return;
        }

        const currentLang = getCurrentVideoLanguage();
        const candidates = [];
        items.forEach(v=>{
            if(!v.closest('.html5-endscreen') && !fuzzyAll(document, FUZZY.endscreenRoot).some(r => r.contains(v))) return;
            const d = getEndscreenData(v);
            if(d.duration < defaultSettings.maxDuration && d.views >= defaultSettings.minViews){
                candidates.push({
                    duration: d.duration,
                    views: d.views,
                    age: 0,
                    lang: detectLanguage(d.title),
                    title: d.title,
                    channel: d.channel,
                    videoId: getVideoIdFromUrl(d.url),
                    element: v
                });
            }
        });

        if(!candidates.length){ fallbackToNextButton(); return; }

        const sameLang = candidates.filter(c => matchesLanguage(c.lang, currentLang));
        const pool = sameLang.length ? sameLang : candidates;

        const picked = pickVaried(pool, () => 1, false);
        if (picked) rememberPick(picked.videoId, picked.channel);
        picked?.element?.click();
    }


    let playedVideoIds=[];
    try{
        const stored=sessionStorage.getItem(STORAGE_KEYS.playedIds);
        if(stored) playedVideoIds=JSON.parse(stored);
    }catch(e){}

    function savePlayedVideoIds(){
        sessionStorage.setItem(STORAGE_KEYS.playedIds, JSON.stringify(playedVideoIds));
    }

    function matchesLanguage(videoLang, currentLang) {
        if (!defaultSettings.detectLanguage) return true;
        if (currentLang === 'unknown') return true;
        if (videoLang === 'unknown') return false;
        if (videoLang === currentLang) return true;

        const cjkFamily = new Set(['cjk', 'japanese', 'chinese']);
        if (cjkFamily.has(videoLang) && cjkFamily.has(currentLang)) return true;

        return false;
    }

    function findAutoplayToggle(){
        const btn = document.querySelector(SELECTORS.autoplayToggle);
        if (btn) return btn;
        const player = document.querySelector(SELECTORS.player) || document;
        return fuzzyFirst(player, FUZZY.autoplayToggle, el => el.hasAttribute('aria-checked')) ||
            fuzzyFirst(player, FUZZY.autoplayToggle);
    }

    function mainAutoPlay(){
        console.log("== [AutoShort mainAutoPlay] ==");
        const autoplayBtn=findAutoplayToggle();
        if(!autoplayBtn) return;
        if(autoplayBtn.getAttribute('aria-checked')!=='false'){ return; }
        if(location.href.includes('list=')) return;

        rememberCurrent(getVideoIdFromUrl(location.href), getCurrentChannel());

        let sidebarItems=getSidebarItems();
        if(!sidebarItems.length){
            console.log("[AutoShort] No sidebar items -> using endscreen");
            pickVideoFromEndscreen(); return;
        }

        const videoData = sidebarItems.map(item=>{
            const info = getVideoInfo(item);
            if(!info || !info.title) return null;
            const videoId = getVideoIdFromUrl(info.href||'');
            const lang = detectLanguage(info.title);
            return {
                duration: info.duration,
                views: info.views,
                age: info.age,
                lang,
                title: info.title,
                videoId,
                channel: info.channel,

                element: info.element || findBestWatchLink(item),
                progress: info.progress
            };
        }).filter(Boolean);

        console.log("[AutoShort] Raw items:", videoData);

        const currentLang=getCurrentVideoLanguage();

        if (defaultSettings.debugDrops) {
            videoData.forEach(v=>{
                const reasons=[];
                if (v.duration >= defaultSettings.maxDuration) reasons.push('duration');
                if (v.views < defaultSettings.minViews) reasons.push('views');
                if (!matchesLanguage(v.lang,currentLang)) reasons.push(`lang(${v.lang}!=${currentLang})`);
                if (!v.videoId) reasons.push('noId');
                if (playedVideoIds.includes(v.videoId)) reasons.push('played');
                if (v.age > defaultSettings.maxAgeYears) reasons.push('age');
                if (reasons.length) console.debug('[DROP]', v.title, reasons.join('|'), v);
            });
        }

        const candidates=videoData.filter(v =>
                                          v.duration < defaultSettings.maxDuration &&
                                          v.views >= defaultSettings.minViews &&
                                          matchesLanguage(v.lang, currentLang) &&
                                          v.videoId &&
                                          v.element &&
                                          !playedVideoIds.includes(v.videoId) &&
                                          v.age <= defaultSettings.maxAgeYears
                                         );

        if(!candidates.length){
            console.log("[AutoShort] No candidates => endscreen fallback");
            pickVideoFromEndscreen(); return;
        }

        const baseWeight = v => defaultSettings.neverwatched ? (v.progress ? 1 : UNWATCHED_WEIGHT) : 1;
        const picked=pickVaried(candidates, baseWeight, true);
        if(!picked){ pickVideoFromEndscreen(); return; }

        console.log("[AutoShort] Filtered:", candidates);
        console.log("[AutoShort] Playing:", picked.element?.href || picked.element?.getAttribute('href'));
        playedVideoIds.push(picked.videoId);
        savePlayedVideoIds();
        rememberPick(picked.videoId, picked.channel);
        picked.element?.click();
    }


    (function overrideVisibility(){
        if (typeof unsafeWindow!=='undefined'){
            unsafeWindow.onblur=null; unsafeWindow.blurred=false;
            unsafeWindow.document.hasFocus=()=>true;
            unsafeWindow.window.onFocus=()=>true;
        } else {
            window.onblur=null;
            document.hasFocus=()=>true;
            window.onFocus=()=>true;
        }
        ['hidden','mozHidden','msHidden','webkitHidden'].forEach(k=>safeDefine(document,k,{get:()=>false}));
        safeDefine(document,'visibilityState',{get:()=> 'visible'});
        safeDefine(document,'webkitVisibilityState',{get:()=> 'visible'});
        if (typeof unsafeWindow!=='undefined') unsafeWindow.document.onvisibilitychange=undefined;
        else document.onvisibilitychange=undefined;

        const handler=e=>{
            if(e.type==='blur' && (BLUR_WHITELIST.some(t=>e.target instanceof t) ||
                                   (e.target.classList && e.target.classList.contains('ql-editor')))) return;
            if(['mouseleave','mouseout'].includes(e.type) && !HOVER_BLACKLIST.some(t=>e.target instanceof t)) return;
            e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        };
        EVENTS_TO_BLOCK.forEach(ev=>{
            window.addEventListener(ev,handler,true);
            document.addEventListener(ev,handler,true);
        });
    })();


    let lastUrl=location.href;
    function shouldRunScript(){
        return location.hostname==='www.youtube.com' &&
            location.href.includes('watch?') &&
            !location.href.includes('&list=');
    }
    function init(){
        if(!shouldRunScript()) return;
        loadSettings();
        const currentId=getVideoIdFromUrl(location.href);
        if(currentId && !playedVideoIds.includes(currentId)){
            playedVideoIds.push(currentId); savePlayedVideoIds();
        }
        const video=document.querySelector('video.html5-main-video') || document.querySelector('video');
        if(video && !video.dataset.autoPlayEventAdded){
            video.dataset.autoPlayEventAdded='true';
            video.addEventListener('ended', ()=> mainAutoPlay());
        }
    }
    const observer=new MutationObserver(()=>{
        if(location.href!==lastUrl){
            lastUrl=location.href;
            setTimeout(()=>{ if(shouldRunScript()) init(); },1500);
        }
    });
    function startObserver(){
        if(document.body) observer.observe(document.body,{childList:true,subtree:true});
        else document.addEventListener('DOMContentLoaded',()=>observer.observe(document.body,{childList:true,subtree:true}));
    }
    function delayedInit(){ setTimeout(init,500); }
    if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',delayedInit);
    else delayedInit();
    startObserver();

    loadSettings();
    if(defaultSettings.removeWhenReload || defaultSettings.removewhanreload){
        window.addEventListener('beforeunload',()=>sessionStorage.removeItem(STORAGE_KEYS.playedIds));
    }

})();
