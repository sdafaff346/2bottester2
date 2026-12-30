// ---------------------------------------------------------------------------
// Settings (global)
// ---------------------------------------------------------------------------

const defaultSettings = Object.freeze({
    turns: 5,
    scenario: 'mix',
    userStyle: 'basic',      // v4.6.1: how the test user writes (USER_STYLES)
    customInstruction: '',
    customInstructionAt: 0,  // when it was last typed (see keepInstruction)
    newChat: true,
    delayMs: 300,
    genMode: 'batch',        // 'batch' = write all test messages in one call (fast), 'adaptive' = one call per turn
    testerMaxTokens: 4096,
    autoMinimize: true,
    soundOn: true,          // 작업 완료 알림음
    soundType: 'chime',     // chime | bell | pop | sparkle
    soundVolume: 60,        // 0-100
    soundOnError: true,
    vibrateOn: true,        // 모바일 진동
    notifyOn: false,        // 브라우저 알림 (다른 탭에 있을 때)
    funReference: '',       // creator's proven fun style (from 재미 분석)
    loreAsReference: true,  // use linked lorebooks as reference material in evaluation
    pasteLang: 'card',      // language of ready-to-paste fixes: card | en | ko (v3.3: card by default)
    testPreset: '',         // preset (프롬) used for bot replies during tests ('' = keep current)
    testProfile: '',        // connection profile used for bot replies during tests ('' = keep current)
    testPromptVoice: true,  // also use the test preset/profile for voice sample lines
    autoRerollSec: 180,     // re-send a request automatically when it takes longer than this (0 = off)
    autoRerollMax: 1,       // how many automatic re-sends per request
    legacyAuto: false,      // chats started before a card edit keep the earlier characterization (v3.3: off by default)
    legacyMode: 'changed',  // changed = earlier text of changed fields | diff = AI summary of differences
    pasteKeepLines: true,   // spoken lines inside quotes keep the character's chat language
    funReferenceSamples: '', // short quotes from the reference bot (format examples for restyle)
    funReferenceStyle: null, // v4.9.0: per-field rules, layout skeletons and measured shapes of the reference bot
    accent: 'periwinkle',
    panelPos: null,          // {x, y} in px, null = default dock
    panelWidth: null,        // user-resized width (desktop only)
    panelHeight: null,       // user-resized height (desktop only)
    language: '한국어',
    testLangs: [],          // v4.13.0: languages for 언어별 테스트 (ko, ja, en_us, en_gb, zh); empty = one test in 'language'
    refMaxChars: 15000,     // per grading call; longer material is graded from its reading notes (20-grading-source.js)
    evalMessages: 20,
    includeLorebook: true,
    evalMaxTokens: 16000,
    testerProfile: '',   // '' = current connection
    evalProfile: '',     // '' = current connection
    askProfile: '',      // connection of 테스, the helper in the 질문 tab ('' = current connection)
    autoEvalAfterTest: true,
    // voice & personality check
    searchEngine: 'auto',    // auto (DuckDuckGo→Bing + Reddit) | serper | tavily | serpapi
    fanonSearch: true,
    voiceSamples: true,
    voiceUseChat: true,
    profileMaxTokens: 16000,
    // custom prompt instructions (appended to the built-in instructions per feature)
    customPrompts: null,     // { global, tester, eval, voice, doctor, diet, nsfw }
    // NSFW profile
    nsfwOn: false,
    nsfwLevel: 'medium',     // soft | medium | explicit
    nsfwSections: '',        // one section per line ('' = default list)
    nsfwUseInEval: false,
    // v4.14.0 봇 만들기 틀
    buildTemplates: [],      // [{ id, name, text }] formats the creator saved
    buildMust: null,         // required sections (null = all of BUILD_MUST)
    buildNsfw: false,        // put an NSFW section in the Description (only while nsfwOn)
    buildLore: true,         // the Description leaves minor characters, places and terms to the lorebook (v4.15.0, v4.17.0)
    buildKnow: true,         // 봇 만들기 may use what the AI itself knows about the work (tagged AI 지식, v4.17.0)
    trialMode: 'short',      // 장면 시험: 'short' scenes | 'long' conversation | 'canon' lines (v4.23.0)
    trialLines: '',          // 장면 시험 lines the creator wrote (one per line, '' = built-in three, v4.18.0)
    loreNameLang: 'ko', // titles of newly made lorebook entries and the file name (ko | en | ja | zh)
    loreKeyLangs: ['ko', 'en'], // languages of the trigger keywords (ko | en | ja | zh)
    // readability
    textSize: 'md',          // sm | md | lg | xl
    // v3.3 safer applying
    applyMode: 'merge',      // merge = AI works the fix into the right place | append = add at the end
    verifyAfterApply: true,  // after applying, test the same messages and keep the fix only if it helps
    verifyRuns: 2,           // tests per side (before / after) when a change is compared
    settingsRev: 0,
    evalMode: 'criteria',     // criteria = grade against the per-character checklist | classic = felt 0-100 scores
    benchScript: true,        // reuse one test script per character so scores can be compared
    failRecheck: true,        // re-check every fail/partial once and undo deductions that ignore the chat's situation
    passRecheck: true,        // v4.16.0: re-check character and fun passes once and take back undeserved ones
    evalTwice: false,         // grade every result twice and merge (steadier scores)
    subQuestions: true,       // v4.6.1: canon criteria get 2-4 yes/no sub-questions; the verdict is computed from the answers
    backupOn: true,           // v4.5: copy per-character data to the SillyTavern server (user/files)
    backupDays: [],           // daily backup files that exist (YYYYMMDD), newest first
    backupLast: 0,
    backupLastSize: 0,
    backupLastError: '',
});

/** One-time changes to saved settings when a version changes a default for safety. */
function migrateSettings(s) {
    if ((s.settingsRev || 0) < 33) {
        // v3.3: English paste text and automatic old-chat locks made some bots worse → safer defaults
        if (s.pasteLang === 'en') s.pasteLang = 'card';
        s.legacyAuto = false;
        s.settingsRev = 33;
        s._migrated33 = true;
        saveSettings();
    }
}

function getSettings() {
    const { extensionSettings } = ctx();
    if (!extensionSettings[MODULE]) {
        extensionSettings[MODULE] = { ...structuredClone(defaultSettings), settingsRev: 33 }; // new install: nothing to migrate
    }
    for (const key of Object.keys(defaultSettings)) {
        if (!Object.hasOwn(extensionSettings[MODULE], key)) {
            extensionSettings[MODULE][key] = defaultSettings[key];
        }
    }
    if ((extensionSettings[MODULE].settingsRev || 0) < 33) migrateSettings(extensionSettings[MODULE]);
    if (!extensionSettings[MODULE].accentV47) { // v4.7: the old default colour moves to the new default once
        if (extensionSettings[MODULE].accent === 'champagne') extensionSettings[MODULE].accent = 'periwinkle';
        extensionSettings[MODULE].accentV47 = true;
    }
    return extensionSettings[MODULE];
}

function saveSettings() {
    ctx().saveSettingsDebounced();
}

// v4.31.2: SillyTavern saves settings a second late and as one whole file, so a quick reload or an older tab could
// bring back the settings from before the test instructions were typed. This browser keeps its own copy; the later one wins.
const INSTR_KEY = 'bot_tester_instruction';

function keepInstruction(text, at = Date.now()) {
    const s = getSettings();
    s.customInstruction = String(text ?? '');
    s.customInstructionAt = at;
    try { localStorage.setItem(INSTR_KEY, JSON.stringify({ text: s.customInstruction, at })); } catch { /* storage full or blocked: the settings still have it */ }
    saveSettings();
}

/** The test instructions as last typed (an emptied box stays empty), the same for every bot. */
function recallInstruction() {
    const s = getSettings();
    let kept = null;
    try { kept = JSON.parse(localStorage.getItem(INSTR_KEY) || 'null'); } catch { /* unreadable copy */ }
    const at = Number(s.customInstructionAt) || 0;
    const keptAt = typeof kept?.text === 'string' ? Number(kept.at) || 0 : 0;
    if (keptAt > at) keepInstruction(kept.text, keptAt);
    else if (at > keptAt || (!at && s.customInstruction)) keepInstruction(s.customInstruction, at || Date.now());
    return String(s.customInstruction || '');
}

