/* Saved story audio belongs to the exact reading, independently of its questions. */
ReaderStoryAudio.createControls = function({getStory, isStoryPending, onChange, readStream}) {
    const api = ReaderStoryAudio, button = document.getElementById('create-story-audio');
    const status = document.getElementById('story-audio-status'), player = document.getElementById('story-audio-player');
    const links = document.getElementById('story-audio-links'), listen = document.getElementById('story-audio-listen');
    const download = document.getElementById('story-audio-download');
    const panel = document.querySelector('.story-audio-tools');
    const speedControl = document.getElementById('story-audio-speed-control');
    const playback = api.bindPlaybackSpeed(player, document.getElementById('story-audio-speed'));
    let pendingRecording = null, recordingLabels = [];
    let saved = null, run = 0, abort = null, busy = false;
    function sync() {
        button.disabled = busy || isStoryPending() || !getStory() || !!saved;
        button.hidden = busy || !!saved || !status.textContent;
        panel.hidden = !busy && !saved && !status.textContent;
        speedControl.hidden = player.hidden = links.hidden = !saved;
    }
    function reset() {
        run++; abort?.abort(); abort = null; busy = false; saved = null;
        pendingRecording = null; recordingLabels = []; playback.reset(); status.textContent = ''; sync();
    }
    function suspend() { run++; abort?.abort(); abort = null; busy = false; sync(); }
    async function checkedResponse(response, text, expectedVoice = api.VOICE) {
        let data, code = response.status;
        if (response.headers.get('content-type')?.startsWith('text/event-stream')) {
            const event = await readStream(response,'recording',() => {}); data = event.data; code = event.status;
        } else data = await response.json().catch(() => {throw Error('The recording service returned an unreadable response. Please try again.');});
        if (!response.ok || code >= 400) throw Error(data?.error || 'The recording could not be created. Please try again.');
        const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
        const hash = Array.from(new Uint8Array(digest),byte => byte.toString(16).padStart(2,'0')).join('');
        if (!data || !api.validId(data.id) || data.voice !== expectedVoice || !api.validAudioUrl(data.audioUrl) || data.sourceHash !== hash) {
            throw Error('This recording does not match the current story. Create its recording again.');
        }
        return data;
    }
    async function attach(data,text,request) {
        pendingRecording = {data,text};
        status.textContent = 'Loading and preparing the full recording…';
        await playback.load(data.audioUrl,{signal:abort.signal});
        if (request !== run || text !== api.normalize(getStory())) return;
        saved = {id:data.id,voice:data.voice,sourceText:text};
        recordingLabels = data.voice === 'teacher-v1' ? (data.clips || []).map(clip => clip.label) : [];
        listen.href = api.listeningPath(data.id);
        download.href = data.audioUrl + '?download=1';
        download.download = data.voice === 'teacher-v1' ? 'Penina-Recording.wav' : 'Penina-Story.mp3';
        status.textContent = data.clips?.length > 1 ? `Recordings saved. Preview ${data.clips[0].label.toLowerCase()} here, or open the listening page for all recordings.` : 'Recording saved. Use the player or links below to listen.';
        sync(); onChange();
    }
    async function create() {
        if (busy || isStoryPending() || !getStory() || saved) return;
        const text = api.normalize(getStory()), request = ++run;
        busy = true; abort = new AbortController(); sync();
        status.textContent = 'Creating and saving the Phonikud recording…';
        try {
            let data;
            if (pendingRecording?.text === text) data = pendingRecording.data;
            else {
                const response = await fetch(api.endpoint(),{method:'POST',credentials:'same-origin',
                    headers:{'Content-Type':'application/json','Accept':'text/event-stream'},body:JSON.stringify({text}),
                    signal:AbortSignal.any([abort.signal,AbortSignal.timeout(270000)])});
                data = await checkedResponse(response,text);
            }
            if (request === run && text === api.normalize(getStory())) await attach(data,text,request);
        } catch(error) {
            if (request === run) status.textContent = error.name === 'TimeoutError'
                ? 'The recording took too long. Please try again.' : error.message;
        } finally {
            if (request === run) { busy = false; abort = null; sync(); }
        }
    }
    button.addEventListener('click', create);
    player.addEventListener('error', () => { if (saved) status.textContent = 'The saved recording could not be played. Try opening its listening page.'; });
    async function restore(value) {
        if (!value || !api.validSaved(value,getStory())) return;
        const request = ++run, text = api.normalize(getStory());
        busy = true; abort = new AbortController(); sync(); status.textContent = 'Loading the saved recording…';
        try {
            const response = await fetch(api.endpoint(value.id),{cache:'no-store',signal:AbortSignal.any([abort.signal,AbortSignal.timeout(30000)])});
            const data = await checkedResponse(response,text,value.voice);
            if (data.id !== value.id) throw Error('The saved recording link could not be verified.');
            if (request === run && text === api.normalize(getStory())) await attach(data,text,request);
        } catch(error) {
            if (request === run) status.textContent = 'The saved recording could not be restored. ' + error.message;
        } finally { if (request === run) {busy = false; abort = null; sync();} }
        return saved?.id === value.id;
    }
    function qrBlock({withQuestions = true} = {}) {
        if (!saved || !api.validSaved(saved,getStory())) return null;
        const url = new URL(api.listeningPath(saved.id),location.origin).href;
        const qr = qrcode(0,'M'); qr.addData(url); qr.make();
        const block = document.createElement('aside'); block.className = 'story-listening-qr'; block.dir = 'ltr';
        const image = document.createElement('div'); image.className = 'story-listening-code';
        image.innerHTML = qr.createSvgTag({cellSize:4,margin:16,scalable:true});
        image.setAttribute('role','img'); image.setAttribute('aria-label','QR code to hear the story');
        const label = document.createElement('div'), heading = document.createElement('strong'), help = document.createElement('p');
        heading.textContent = 'Listen to the story'; help.textContent = `Scan to hear ${api.narrator(saved.voice)} read the story.` + (withQuestions ? ' Then answer the questions on this sheet.' : '');
        const link = document.createElement('a'); link.href = url; link.textContent = 'Open story recording';
        label.append(heading,help,link); block.append(image,label); return block;
    }
    sync();
    return {create,reset,suspend,sync,restore,qrBlock,getRecordingLabels:() => [...recordingLabels],isBusy:() => busy,getSaved:() => saved ? {...saved} : null};
};
