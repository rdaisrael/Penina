/* Open a teacher-owned quiz as a new Reader working copy. */
(() => {
    const byId = id => document.getElementById(id);
    const dialog = byId('story-library'), list = byId('story-list'), status = byId('library-status');
    const notes = byId('published-notes'), refresh = byId('refresh-notes'), message = byId('notes-status');
    const request = teacherRecording.quizRequest;
    let libraryRun, noteRun;
    dialog.addEventListener('close', () => libraryRun?.abort());

    byId('published-stories').onclick = async () => {
        if (storyPending || teacherRecording.busy() || byId('edit-questions-btn').disabled) {
            byId('published-status').textContent = 'Finish the current recording or generation before loading another story.';
            return;
        }
        libraryRun = new AbortController();
        const {signal} = libraryRun;
        list.replaceChildren();
        status.textContent = 'Loading your published stories…';
        dialog.showModal();
        try {
            const {quizzes} = await request({action:'list',readerOnly:true},signal);
            if (signal.aborted) return;
            const stories = quizzes.filter(q=>q.published);
            status.textContent = !stories.length ? 'No published Reader stories were found in your Penina quiz library.' :
                currentResult ? 'Opening a story replaces the current reading and any unsaved recordings. Your published quiz stays unchanged.' : 'Choose a story to open a copy in Reader.';
            for (const quiz of stories) {
                const button = document.createElement('button'), detail = document.createElement('small');
                button.type = 'button';
                button.textContent = quiz.title;
                detail.textContent = quiz.count+' questions'+(quiz.updatedAt ? ' · '+new Date(quiz.updatedAt).toLocaleDateString() : '');
                button.append(detail);
                button.onclick = () => load(quiz.id,signal);
                list.append(button);
            }
        } catch (error) { if (!signal.aborted) status.textContent = error.message; }
    };

    async function load(id,signal) {
        if (currentResult && !confirm('Replace the current story, questions and recordings? Unsaved changes will be lost.')) return;
        for (const button of list.children) button.disabled = true;
        status.textContent = 'Loading story and questions…';
        try {
            const {quiz} = await request({action:'load',id},signal);
            if (quiz.id !== id) throw Error('The selected story could not be verified.');
            const saved = ReaderQuizDraft.reopen(quiz);
            const clips = new Map(), recordings = [];
            for (const recording of saved.recordings) {
                status.textContent = 'Loading recording '+(recordings.length+1)+' of '+saved.recordings.length+'…';
                if (!clips.has(recording.id)) {
                    const bytes = await QuizQuestionAudio.readBytes(recording,body=>request(body,signal));
                    clips.set(recording.id,new Blob([bytes],{type:'audio/wav'}));
                }
                recordings.push({teacherAudio:recording,blob:clips.get(recording.id)});
            }
            if (signal.aborted) return;
            noteRun?.abort();
            const {worksheet,readerResult,mode,answerType} = saved;
            for (const [name,value] of Object.entries({'teacher-recording-mode':mode,'question-placement':worksheet.placement,'quiz-answer-type':answerType})) {
                document.querySelector('input[name="'+name+'"][value="'+value+'"]').checked = true;
            }
            byId('include-worksheet').checked = byId('include-quiz-draft').checked = true;
            byId('include-teacher-recording').checked = saved.format !== 'read';
            byId('include-story-audio').checked = false;
            byId('questions-lang').value = worksheet.lang;
            const count = String(worksheet.worksheet.questions.length);
            if ([...byId('question-count').options].some(o=>o.value===count)) byId('question-count').value = count;
            byId('story-viewport').style.display = 'block';
            restoreReaderBackup({readerResult,worksheet,settings:[],vocabulary:{A:uploadedVocabA,B:uploadedVocabB}});
            teacherRecording.selectFormat(saved.format,mode);
            teacherRecording.restore(recordings);
            notes.hidden = false;
            byId('published-status').textContent = 'Opened “'+quiz.title+'” as a copy. The published quiz is unchanged.';
            dialog.close();
            if (uploadedVocabA) regenerate();
            else {
                message.textContent = 'Upload a vocabulary workbook, select categories, then choose Regenerate footnotes.';
                byId('vocab-file-a').scrollIntoView({block:'center'});
            }
        } catch (error) {
            if (!signal.aborted) {
                status.textContent = error.message;
                for (const button of list.children) button.disabled = false;
            }
        }
    }

    async function analyze(sourceText,profile,signal) {
        const response = await fetch('/api/generate',{
            method:'POST',signal,headers:{'Content-Type':'application/json','Accept':'text/event-stream'},
            body:JSON.stringify({action:'reader-footnotes',prompt:'Analyze vocabulary for the supplied text only.',sourceText,readerVocabulary:profile})
        });
        const {readerResult} = await readApiResponse(response);
        if (readerResult?.text !== sourceText || readerResult.words?.length !== ReaderCore.words(sourceText).length || !Array.isArray(readerResult.notes))
            throw Error('The vocabulary check did not match the published text. Try again.');
        return readerResult;
    }

    async function regenerate() {
        noteRun?.abort();
        noteRun = new AbortController();
        const {signal} = noteRun;
        const original = currentResult, worksheet = currentWorksheet;
        refresh.disabled = true;
        try {
            const {profile} = getVocabularyPromptInstructions(true);
            message.textContent = 'Checking story vocabulary…';
            const result = await analyze(original.text,profile,signal);
            let updated = worksheet;
            if (worksheet?.lang === 'Hebrew') {
                message.textContent = 'Checking question vocabulary…';
                const analysis = await analyze(ReaderCore.worksheetAnalysisText(worksheet),profile,signal);
                updated = ReaderCore.applyWorksheetAnalysis(worksheet,analysis);
            }
            if (signal.aborted) return;
            if (currentResult !== original || currentWorksheet !== worksheet) throw Error('The reading changed. Regenerate footnotes again.');
            currentResult = result;
            currentWorksheet = updated;
            currentFootnotes = result.notes.map(n=>n.id+'. '+n.word+' — '+n.translation).join('\n');
            renderStoryToScreen();
            message.textContent = 'Footnotes updated for the selected vocabulary.';
        } catch (error) { if (!signal.aborted) message.textContent = error.message; }
        finally { if (signal === noteRun.signal) refresh.disabled = false; }
    }
    refresh.onclick = regenerate;
    byId('vocab-upload-a').addEventListener('change',()=>{
        if (notes.hidden) return;
        noteRun?.abort();
        message.textContent = 'Choose Regenerate footnotes after selecting vocabulary categories.';
        currentResult = {text:currentRawStory,words:ReaderCore.words(currentRawStory).map(([word])=>({word,mastered:false})),notes:[]};
        currentFootnotes = '';
        if (currentWorksheet) {
            const sheet = currentWorksheet.worksheet;
            currentWorksheet = {...currentWorksheet,worksheet:{...sheet,notes:[],titleNoteIds:[],
                questions:sheet.questions.map(q=>({...q,noteIds:[]}))}};
        }
        renderStoryToScreen();
    });
})();
