(() => {
    const api = ReaderStoryAudio, id = new URLSearchParams(location.search).get('id');
    const status = document.getElementById('listen-status'), player = document.getElementById('story-recording');
    const controls = document.getElementById('listen-controls'), retry = document.getElementById('retry-recording');
    const playback = api.bindPlaybackSpeed(player, document.getElementById('listening-speed'));
    const paragraphChoice = document.getElementById('paragraph-choice'), paragraph = document.getElementById('listening-paragraph');
    let loadRun = 0, clipRun = 0, recording;
    async function selectClip() {
        const run = ++clipRun, clip = recording.clips ? recording.clips[Number(paragraph.value) || 0] : recording;
        player.pause();
        status.textContent = 'Loading and preparing the recording…';
        try {
            await playback.load(clip.audioUrl);
            if (run !== clipRun) return;
            const download = document.getElementById('download-recording');
            download.href = clip.audioUrl + '?download=1';
            download.download = recording.voice === 'teacher-v1' ? 'Penina-Recording.wav' : 'Penina-Story.mp3';
            controls.hidden = false;
            status.textContent = `${clip.label ? clip.label + '. ' : ''}Read by ${api.narrator(recording.voice)}. Press Play to listen.`;
        } catch(error) { if (run === clipRun) { status.textContent = error.message; retry.hidden = false; } }
    }
    paragraph.addEventListener('change', selectClip);
    async function load() {
        const run = ++loadRun;
        retry.hidden = true; controls.hidden = true; status.textContent = 'Loading recording…';
        try {
            if (!api.validId(id)) throw Error('This recording link is incomplete. Ask your teacher for its QR code or link.');
            const response = await fetch(api.endpoint(id),{cache:'no-store',signal:AbortSignal.timeout(30000)});
            const data = await response.json();
            if (!response.ok) throw Error(data.error || 'The recording could not be loaded.');
            if (!data || data.id !== id || !api.narrator(data.voice) || !api.validAudioUrl(data.audioUrl)) throw Error('The recording link is not available. Ask your teacher for its link.');
            if (run !== loadRun) return;
            document.getElementById('story-title').textContent = data.title;
            if (data.voice === 'teacher-v1' && (!Array.isArray(data.clips) || !data.clips.length || data.clips.length > 100 || !data.clips.every(clip => api.validAudioUrl(clip.audioUrl) && typeof clip.label === 'string'))) throw Error('The teacher recordings could not be loaded.');
            recording = data;
            paragraph.replaceChildren();
            (data.clips || []).forEach((clip,index) => { const option = document.createElement('option'); option.value = index; option.textContent = clip.label; paragraph.append(option); });
            paragraphChoice.hidden = !data.clips || data.clips.length < 2;
            await selectClip();
        } catch(error) {
            if (run !== loadRun) return;
            status.textContent = error.name === 'TimeoutError' ? 'The recording took too long to load. Please try again.' : error.message;
            retry.hidden = !api.validId(id);
        }
    }
    player.addEventListener('error',() => {status.textContent = 'The audio could not be played. Please try again.';retry.hidden = false;});
    retry.addEventListener('click',load);
    load();
})();
