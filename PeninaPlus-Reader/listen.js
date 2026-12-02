(() => {
    const api = ReaderStoryAudio, id = new URLSearchParams(location.search).get('id');
    const status = document.getElementById('listen-status'), player = document.getElementById('story-recording');
    const controls = document.getElementById('listen-controls'), retry = document.getElementById('retry-recording');
    const playback = api.bindPlaybackSpeed(player, document.getElementById('listening-speed'));
    let loadRun = 0;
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
            status.textContent = 'Loading and preparing the full recording…';
            await playback.load(data.audioUrl);
            if (run !== loadRun) return;
            document.getElementById('download-recording').href = data.audioUrl + '?download=1';
            controls.hidden = false; status.textContent = `Read by ${api.narrator(data.voice)}. Press Play to listen.`;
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
