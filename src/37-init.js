// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

(function init() {
    getSettings();
    const { eventSource, event_types } = ctx();

    let marksReady = false;
    const setup = () => {
        addMenuButton();
        addSettingsDrawer();
        buildPanel();
        if (!marksReady && document.getElementById('chat')) { marksReady = true; initMarks(); }
    };

    if (document.getElementById('extensionsMenu')) setup();
    eventSource.on(event_types.APP_READY, () => setTimeout(async () => {
        await restoreInterruptedTestPrompt();
        legacyOnChatChanged();
        setTimeout(recoverAbSwap, 1500);
        if (getSettings().backupOn) restoreOnce();
        const st = getSettings();
        if (st._migrated33) {
            delete st._migrated33; saveSettings();
            toastr.info('봇 테스터 v3.3: 더 안전한 기본값으로 바꿨어요. 고칠 문장은 카드와 같은 언어로 쓰고, 자동 예전 캐해는 꺼졌어요. 제안은 알맞은 자리에 고쳐 넣고, 적용한 뒤엔 테스트해서 좋아졌을 때만 남겨요. (설정(톱니 버튼) → 제안 적용)', '봇 테스터', { timeOut: 15000 });
        }
    }, 1500));
    eventSource.on(event_types.APP_READY, setup);
    eventSource.on(event_types.CHAT_CHANGED, () => {
        resetEvalScope();
        refreshMarksUI();
        renderAnchorNote();
        legacyOnChatChanged();
        setTimeout(recoverAbSwap, 1500); // the editor is filled a moment after the chat
        if ($id('panel') && $id('panel').style.display !== 'none') refreshPanelForChar();
    });

    try { registerCommands(); } catch (e) { console.warn(LOG, 'slash command registration failed', e); }
    console.log(LOG, 'loaded');
})();
