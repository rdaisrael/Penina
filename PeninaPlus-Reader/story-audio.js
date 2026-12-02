(function(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.ReaderStoryAudio = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
    const VOICE = 'phonikud-piper-v1';
    function narrator(voice) {
        if (voice === VOICE) return 'Phonikud';
        if (voice === 'en-US-BrianMultilingualNeural') return 'Brian';
        if (voice === 'he-IL-AvriNeural') return 'Avri';
        return '';
    }
    const MAX_TEXT = 30000;
    function normalize(text) { return String(text || '').replace(/\r\n?/g, '\n').trim(); }
    function validId(id) { return typeof id === 'string' && /^[a-f0-9]{64}$/.test(id); }
    function validSaved(value, text) {
        return value && validId(value.id) && !!narrator(value.voice) &&
            typeof value.sourceText === 'string' && value.sourceText === normalize(text);
    }
    function endpoint(id) { return '/api/game-scores?game=reader-audio' + (id ? '&id=' + encodeURIComponent(id) : ''); }
    function listeningPath(id) { return '/PeninaPlus-Reader/listen.html?id=' + encodeURIComponent(id); }
    function validAudioUrl(value) {
        try { const url = new URL(value); return url.protocol === 'https:' && /^[a-z0-9-]+\.public\.blob\.vercel-storage\.com$/.test(url.hostname) && !url.username && !url.password; }
        catch (_) { return false; }
    }
    function bindPlaybackSpeed(player, select) {
        const speeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
        select.replaceChildren(...speeds.map(speed => {
            const option = document.createElement('option');
            option.value = String(speed);
            option.textContent = `${speed}×${speed === 1 ? ' (normal)' : ''}`;
            option.selected = speed === 1;
            return option;
        }));
        function apply() {
            player.preservesPitch = true;
            if ('webkitPreservesPitch' in player) player.webkitPreservesPitch = true;
            if ('mozPreservesPitch' in player) player.mozPreservesPitch = true;
            player.defaultPlaybackRate = Number(select.value);
            player.playbackRate = Number(select.value);
        }
        select.addEventListener('change', apply);
        player.addEventListener('loadedmetadata', apply);
        apply();
    }
    return {bindPlaybackSpeed, VOICE, narrator, MAX_TEXT, normalize, validId, validSaved, endpoint, listeningPath, validAudioUrl};
});
