(function(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.ReaderStoryAudio = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
    const VOICE = 'phonikud-piper-v1';
    function narrator(voice) {
        if (voice === 'teacher-v1') return 'your teacher';
        if (voice === VOICE) return 'Phonikud';
        if (voice === 'en-US-BrianMultilingualNeural') return 'Brian';
        if (voice === 'he-IL-AvriNeural') return 'Avri';
        return '';
    }
    const MAX_TEXT = 30000;
    function normalize(text) { return String(text || '').replace(/\r\n?/g, '\n').trim(); }
    function validSections(text, sections) {
        const compact = value => value.replace(/\s+/g, ' ').trim();
        const body = normalize(text).split('\n').slice(1).join('\n');
        return Array.isArray(sections) && sections.length > 0 && sections.length <= 100 &&
            sections.every(section => typeof section === 'string' && section.trim()) &&
            compact(sections.join('\n')) === compact(body);
    }
    function recordingSections(text, worksheet) {
        const body = normalize(text).split('\n').slice(1).join('\n').trim();
        if (!body) return [];
        if (worksheet?.placement !== 'sections' || !validSections(text, worksheet.sections)) return [body];
        const boundaries = new Set((worksheet.worksheet?.questions || []).map(question => question.section).filter(section => Number.isInteger(section) && section > 0));
        const result = []; let pending = [];
        worksheet.sections.forEach((section, index) => {
            pending.push(section);
            if (boundaries.has(index + 1) || index === worksheet.sections.length - 1) {
                result.push(pending.join('\n\n')); pending = [];
            }
        });
        return result;
    }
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
        return ReaderBufferedPlayback.bind(player, select);
    }

    return {bindPlaybackSpeed, VOICE, narrator, MAX_TEXT, normalize, validSections, recordingSections, validId, validSaved, endpoint, listeningPath, validAudioUrl};
});
