/* Teacher microphone capture follows the quiz builder's MediaRecorder flow. */
const TeacherStoryRecording = {
    create({getStory, getFootnotes, getWorksheet, onSaved, onChanged}) {
        const panel = document.getElementById('teacher-story-recordings');
        const enabled = document.getElementById('include-teacher-recording');
        const options = document.getElementById('teacher-recording-options');
        const slots = document.getElementById('teacher-story-recording-slots');
        const choices = [...document.querySelectorAll('[name="teacher-recording-mode"]')];
        const save = document.getElementById('save-teacher-recordings'), saveStatus = document.getElementById('teacher-recording-save-status');
        const includeQuestions = document.getElementById('include-worksheet'), includeDraft = document.getElementById('include-quiz-draft');
        const draftOptions = document.getElementById('quiz-draft-options'), sendDraft = document.getElementById('send-quiz-draft');
        const draftStatus = document.getElementById('quiz-draft-status'), draftLink = document.getElementById('open-quiz-draft');
        let draftSnapshot = '', draftId = '', savedSnapshot = '';
        let saving = false;
        let story = '', ready = false, available = false, capture = null, revision = 0;
        let sections = [];
        const takes = new Map();
        const mode = () => choices.find(choice => choice.checked).value;
        const parts = () => mode() === 'entire' ? [story] : sections;
        function syncSave() { save.disabled = saving || !!capture || !ready || !story || !parts().length || parts().some((_,i) => !takes.has(`${mode()}-${i}`)); syncDraft(); }
        const format = () => document.querySelector('[name="quiz-format"]:checked').value;
        const layout = () => document.querySelector('[name="quiz-layout"]:checked').value;
        const descriptions = {
            read:['Each passage is followed by its footnotes and questions.', 'One continuous passage, then footnotes and questions.'],
            listen:['Each recording has a Hebrew alphabetical glossary and questions. No story text.', 'One recording, one Hebrew alphabetical glossary and all questions. No story text.'],
            both:['Each passage has its own recording, footnotes and questions.', 'One continuous passage with one recording, then footnotes and questions.']
        };
        function syncDraft() {
            const eligible = includeQuestions.checked;
            const audio = format() !== 'read';
            const busy = saving || !!capture;
            document.getElementById('quiz-draft-section').hidden = !eligible;
            includeDraft.disabled = !eligible || busy;
            draftOptions.hidden = !eligible || !includeDraft.checked;
            draftOptions.disabled = draftOptions.hidden || busy;
            document.getElementById('send-quiz-draft-controls').hidden = draftOptions.hidden || !available || !story || !getWorksheet();
            document.getElementById('quiz-format').disabled = document.getElementById('quiz-layout').disabled = busy;
            const [section,whole] = descriptions[format()];
            document.getElementById('quiz-section-description').textContent = section;
            document.getElementById('quiz-entire-description').textContent = whole;
            const missing = audio && (save.disabled || mode() !== layout());
            document.getElementById('quiz-format-help').textContent = missing
                ? 'Record '+(layout()==='entire' ? 'the whole story' : 'each section')+' above before sending.'
                : layout()==='section' && sections.length===1 ? 'This reading has one section. Disperse questions through the reading to create more sections.' : '';
            sendDraft.disabled = busy || !available || missing || !eligible || !includeDraft.checked || !getWorksheet()?.worksheet?.questions?.length;
        }
        function selectFormat(value, presentation) {
            document.querySelector('[name="quiz-format"][value="'+value+'"]').checked = true;
            document.querySelector('[name="quiz-layout"][value="'+presentation+'"]').checked = true;
            draftLink.hidden = true;
            draftStatus.textContent = '';
            if (value !== 'read') {
                enabled.checked = true;
                sync(available);
                const choice = choices.find(item=>item.value===presentation);
                if (!choice.checked) {
                    choice.checked = true;
                    choice.dispatchEvent(new Event('change'));
                }
            }
            syncDraft();
        }
        for (const id of ['quiz-format','quiz-layout']) document.getElementById(id).addEventListener('change',()=>selectFormat(format(),layout()));
        function clear() {
            revision++;
            capture?.stop();
            for (const take of takes.values()) URL.revokeObjectURL(take.url);
            takes.clear();
        }
        function render() {
            slots.replaceChildren();
            if (!story) return;
            parts().forEach((text, index) => {
                const key = `${mode()}-${index}`, take = takes.get(key);
                const box = document.createElement('section');
                box.style.cssText = 'border:1px solid #dcd3c6;padding:16px;margin:12px 0;border-radius:8px';
                const heading = document.createElement('h4');
                heading.textContent = mode() === 'entire' ? 'Entire story' : `Section ${index + 1}`;
                const passage = document.createElement('p'); passage.dir = 'rtl'; passage.textContent = text;
                passage.style.whiteSpace = 'pre-line';
                const record = document.createElement('button'); record.type = 'button';
                record.textContent = take ? 'Record again' : 'Record audio'; record.disabled = !!capture || !ready;
                const stop = document.createElement('button'); stop.type = 'button'; stop.textContent = 'Stop recording'; stop.dataset.recordingStop = ''; stop.hidden = true;
                const status = document.createElement('p'); status.setAttribute('role', 'status');
                record.addEventListener('click', () => recordTake(key, record, stop, status));
                stop.addEventListener('click', () => capture?.stop());
                box.append(heading, passage, record, stop, status);
                if (take) {
                    const audio = document.createElement('audio'); audio.controls = true; audio.src = take.url;
                    audio.setAttribute('aria-label', `${heading.textContent} recording`);
                    const download = document.createElement('a'); download.href = take.url;
                    download.download = `Penina-${key}.${take.extension}`; download.textContent = 'Download recording';
                    box.append(audio, download);
                }
                slots.append(box);
            });
            syncSave();
        }
        async function recordTake(key, button, stopButton, status) {
            if (capture || saving || !ready) return;
            if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
                status.textContent = 'Microphone recording is not supported in this browser.'; return;
            }
            const version = revision;
            let stream, recorder, timer;
            capture = {stop:() => {}}; enabled.disabled = true; syncSave();
            choices.forEach(choice => choice.disabled = true);
            slots.querySelectorAll('button').forEach(node => node.disabled = true);
            try {
                document.querySelectorAll('audio').forEach(audio => audio.pause());
                status.textContent = 'Allow microphone access to begin recording…';
                stream = await navigator.mediaDevices.getUserMedia({audio:true});
                if (version !== revision || !ready) return;
                const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(type => MediaRecorder.isTypeSupported(type));
                recorder = new MediaRecorder(stream, {...(mime ? {mimeType:mime} : {}), audioBitsPerSecond:64000});
                const chunks = [];
                const stopped = new Promise((resolve, reject) => {
                    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
                    recorder.onerror = () => reject(Error('Recording stopped unexpectedly. Please try again.'));
                    recorder.onstop = () => resolve(new Blob(chunks, {type:chunks[0]?.type || mime || 'audio/webm'}));
                });
                capture.stop = () => { if (recorder.state !== 'inactive') recorder.stop(); };
                recorder.start(1000);
                timer = setTimeout(() => capture?.stop(), QuizQuestionAudio.LIMIT_MS);
                stopButton.hidden = false; stopButton.disabled = false;
                status.textContent = 'Recording… Select Stop recording when finished.';
                const blob = await stopped;
                if (version !== revision) return;
                if (!blob.size) throw Error('No audio was captured. Please try again.');
                const previous = takes.get(key); if (previous) URL.revokeObjectURL(previous.url);
                takes.set(key, {blob, url:URL.createObjectURL(blob), extension:blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm'});
                onChanged(); saveStatus.textContent = 'Save recordings to update the listening page.';
                capture = null;
                render();
            } catch (error) {
                status.textContent = error.name === 'NotAllowedError' ? 'Microphone access was denied. Allow access and try again.' : error.message;
            } finally {
                clearTimeout(timer);
                if (recorder?.state === 'recording') recorder.stop();
                stream?.getTracks().forEach(track => track.stop());
                capture = null; stopButton.hidden = true;
                enabled.disabled = saving;
                choices.forEach(choice => choice.disabled = saving);
                syncSave();
                slots.querySelectorAll('button').forEach(node => node.disabled = !ready || saving);
            }
        }
        async function request(body) {
            const response = await fetch(ReaderStoryAudio.endpoint(), {method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(270000)});
            const result = await response.json();
            if (!response.ok) throw Error(result.error || 'The recordings could not be saved. Please try again.');
            return result;
        }
        async function bytesFor(take) {
            if (take.bytes) return take.bytes;
            if (take.teacherAudio) return new Uint8Array(await take.blob.arrayBuffer());
            const context = new (window.AudioContext || window.webkitAudioContext)(); let decoded;
            try { decoded = await context.decodeAudioData(await take.blob.arrayBuffer()); } finally { await context.close(); }
            const length = Math.min(Math.round(decoded.duration * QuizQuestionAudio.RATE), QuizQuestionAudio.LIMIT_MS / 1000 * QuizQuestionAudio.RATE);
            if (!length) throw Error('No audio was captured. Record again.');
            const offline = new OfflineAudioContext(1,length,QuizQuestionAudio.RATE), source = offline.createBufferSource();
            source.buffer = decoded; source.connect(offline.destination); source.start();
            take.bytes = QuizQuestionAudio.encode((await offline.startRendering()).getChannelData(0));
            const digest = await crypto.subtle.digest('SHA-256',take.bytes);
            take.id = Array.from(new Uint8Array(digest),b => b.toString(16).padStart(2,'0')).join('');
            return take.bytes;
        }
        async function quizRequest(body, signal) {
            const response = await fetch('/api/game-scores?game=quiz-builder', {method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:signal ? AbortSignal.any([signal,AbortSignal.timeout(45000)]) : AbortSignal.timeout(45000)});
            const result = await response.json();
            if (!response.ok) throw Error(result.error || 'The quiz request failed. Please try again.');
            return result;
        }
        sendDraft.addEventListener('click', async () => {
            if (sendDraft.disabled) return;
            const version = revision, text = story, selectedMode = layout(), selectedFormat = format(), worksheet = structuredClone(getWorksheet());
            const footnotes = {...getFootnotes(),placement:selectedMode==='section'?'page':'end'};
            if (footnotes.display==='none') footnotes.display='first';
            const answerType = document.querySelector('[name="quiz-answer-type"]:checked').value;
            const selected = selectedFormat === 'read' ? [] : parts().map((_,i) => takes.get(`${selectedMode}-${i}`));
            saving = true; enabled.disabled = true; syncSave(); choices.forEach(choice => choice.disabled = true);
            slots.querySelectorAll('button').forEach(button => button.disabled = true);
            draftLink.hidden = true;
            try {
                // Validate the draft before uploading. The builder owns these attachments under
                // the Google teacher identity, unlike Reader listening-page uploads.
                const placeholders = selected.map(() => ({id:'0'.repeat(64),durationMs:1}));
                ReaderQuizDraft.build({story:text,worksheet,mode:selectedMode,format:selectedFormat,answerType,footnotes,recordings:placeholders});
                const recordings = [];
                for (const [index,take] of selected.entries()) {
                    if (take.teacherAudio) {
                        recordings.push(take.teacherAudio);
                        continue;
                    }
                    draftStatus.textContent = `Sending recording ${index+1} of ${selected.length}…`;
                    const bytes = await bytesFor(take);
                    for (let start = 0, part = 0; start < bytes.length; start += QuizQuestionAudio.PART_BYTES, part++) {
                        if (version !== revision) throw Error('The reading changed. Send the updated recordings instead.');
                        const slice = bytes.subarray(start,start+QuizQuestionAudio.PART_BYTES);
                        let binary = ''; for (let at = 0; at < slice.length; at += 32768) binary += String.fromCharCode(...slice.subarray(at,at+32768));
                        const result = await quizRequest({action:'question-audio-save',audioId:take.id,part,totalBytes:bytes.length,audio:btoa(binary)});
                        const last = start+QuizQuestionAudio.PART_BYTES >= bytes.length;
                        if (last ? !result.saved || result.teacherAudio?.id !== take.id || !QuizQuestionAudio.valid(result.teacherAudio) : !result.partSaved || result.part !== part) throw Error('The recording upload did not finish. Please try again.');
                        if (last) recordings.push(result.teacherAudio);
                    }
                }
                if (version !== revision) throw Error('The reading changed. Send the updated recordings instead.');
                const quiz = ReaderQuizDraft.build({story:text,worksheet,mode:selectedMode,format:selectedFormat,answerType,footnotes,recordings});
                const snapshot = JSON.stringify(quiz);
                if (draftSnapshot !== snapshot) {
                    draftSnapshot = snapshot;
                    savedSnapshot = '';
                    draftId = 'custom-'+crypto.randomUUID().replace(/-/g,'');
                }
                if (savedSnapshot !== snapshot) {
                    draftStatus.textContent = 'Creating quiz draft…';
                    const result = await quizRequest({action:'save',id:draftId,quiz});
                    if (result.quiz?.id !== draftId || result.quiz.published !== false) throw Error('The saved draft could not be verified. Please try again.');
                    savedSnapshot = snapshot;
                }
                draftLink.href = '/Penina-Quizzes/builder/?draft='+encodeURIComponent(draftId);
                draftLink.hidden = false;
                draftStatus.textContent = 'Draft saved in Penina Quizzes. Open it to review and edit before publishing.';
            } catch (error) {
                draftStatus.textContent = error.message + ' Your recordings are still here; you can try again.';
            } finally {
                saving = false; enabled.disabled = !!capture; choices.forEach(choice => choice.disabled = !!capture);
                syncSave(); slots.querySelectorAll('button').forEach(button => button.disabled = !ready || !!capture);
            }
        });
        includeQuestions.addEventListener('change', syncDraft);
        includeDraft.addEventListener('change', () => selectFormat(enabled.checked ? 'both' : 'read',mode()));
        save.addEventListener('click', async () => {
            if (save.disabled) return;
            const version = revision, text = story, selectedMode = mode(), selectedSections = [...sections], recordings = [];
            const selected = parts().map((_,i) => takes.get(`${selectedMode}-${i}`));
            saving = true; enabled.disabled = true; syncSave(); choices.forEach(choice => choice.disabled = true);
            slots.querySelectorAll('button').forEach(button => button.disabled = true);
            try {
                for (const [index,take] of selected.entries()) {
                    saveStatus.textContent = `Saving recording ${index+1} of ${selected.length}…`;
                    const bytes = await bytesFor(take);
                    for (let start = 0, part = 0; start < bytes.length; start += QuizQuestionAudio.PART_BYTES, part++) {
                        if (version !== revision) return;
                        const slice = bytes.subarray(start,start+QuizQuestionAudio.PART_BYTES);
                        let binary = ''; for (let at = 0; at < slice.length; at += 32768) binary += String.fromCharCode(...slice.subarray(at,at+32768));
                        const result = await request({action:'teacher-upload',audioId:take.id,part,totalBytes:bytes.length,audio:btoa(binary)});
                        if (start+QuizQuestionAudio.PART_BYTES < bytes.length ? !result.partSaved || result.part !== part : !result.saved || result.teacherAudio?.id !== take.id) throw Error('The recording upload did not finish. Please try again.');
                    }
                    recordings.push(take.id);
                }
                if (version !== revision) return;
                saveStatus.textContent = 'Creating listening page…';
                const result = await request({action:'teacher-publish',text,mode:selectedMode,recordings,...(selectedMode === 'section' ? {sections:selectedSections} : {})});
                if (version !== revision) return;
                if (!ReaderStoryAudio.validId(result.id) || result.voice !== 'teacher-v1') throw Error('The listening page could not be verified. Please try again.');
                const attached = await onSaved({id:result.id,voice:result.voice,sourceText:ReaderStoryAudio.normalize(text)});
                if (!attached && version === revision) throw Error('Recordings were saved, but their listening link could not be loaded.');
                if (version === revision) saveStatus.textContent = 'Recordings saved. Use Open Listening Page below, or print the QR code with your questions.';
            } catch (error) { if (version === revision) saveStatus.textContent = error.message + ' Your recordings are still here; try saving again.'; }
            finally { saving = false; enabled.disabled = !!capture; choices.forEach(choice => choice.disabled = !!capture); syncSave(); slots.querySelectorAll('button').forEach(button => button.disabled = !ready || !!capture); }
        });
        choices.forEach(choice => choice.addEventListener('change', () => {
            if (format() !== 'read') document.querySelector('[name="quiz-layout"][value="'+mode()+'"]').checked = true;
            onChanged(); saveStatus.textContent = ''; render(); }));
        window.addEventListener('beforeunload', event => {
            if (capture || saving || takes.size) { event.preventDefault(); event.returnValue = ''; }
        });
        window.addEventListener('pagehide', () => capture?.stop());
        function sync(isReady) {
            available = isReady;
            ready = available && enabled.checked;
            options.hidden = !enabled.checked;
            options.disabled = !enabled.checked;
            const nextStory = getStory(), nextSections = ReaderStoryAudio.recordingSections(nextStory, getWorksheet());
            if (story !== nextStory || JSON.stringify(sections) !== JSON.stringify(nextSections)) {
                const changedSections = story === nextStory && story && takes.size > 0;
                clear(); story = nextStory; sections = nextSections;
                if (changedSections) {
                    onChanged();
                    saveStatus.textContent = 'The question sections changed. Record the updated sections before saving again.';
                }
                render();
            }
            syncSave();
            panel.hidden = !ready || !story;
            if (!ready) capture?.stop();
            if (!capture) slots.querySelectorAll('button').forEach(node => node.disabled = !ready || saving);
        }
        enabled.addEventListener('change', () => {
            sync(available);
            selectFormat(enabled.checked ? 'both' : 'read',mode());
        });
        function restore(recordings) {
            clear();
            draftSnapshot = draftId = savedSnapshot = '';
            draftLink.hidden = true;
            draftStatus.textContent = saveStatus.textContent = '';
            recordings.forEach(({teacherAudio,blob},index)=>{
                takes.set(mode()+'-'+index,{teacherAudio,id:teacherAudio.id,blob,url:URL.createObjectURL(blob),extension:'wav'});
            });
            render();
        }
        return {sync,restore,selectFormat,quizRequest,busy:()=>saving || !!capture};
    }
};
