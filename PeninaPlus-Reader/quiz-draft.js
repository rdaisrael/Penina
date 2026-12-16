(function(root, factory) {
    const api = factory(typeof module === 'object' && module.exports ? require('./story-audio') : root.ReaderStoryAudio,
        typeof module === 'object' && module.exports ? require('./reader-core') : root.ReaderCore);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.ReaderQuizDraft = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(audio, core) {
    function draftNotes(story, mode, worksheet, settings, listening) {
        const storyNotes = new Map((settings.notes || []).map(note => [note.id,note]));
        const questionNotes = new Map((worksheet.notes || []).map(note => [note.id,note]));
        // Per-section recordings omit the title, but Reader's word indices include it.
        let cursor = mode === 'entire' ? 0 : core.words(audio.normalize(story).split('\n')[0]).length;
        const groups = [];
        function begin(section) {
            if (!groups.length || settings.placement !== 'end') groups.push({notes:new Map()});
            groups.at(-1).section = section;
        }
        function mark(text, question) {
            if (settings.display === 'none') return text;
            const {notes} = groups.at(-1);
            let result = '', offset = 0;
            for (const [index,token] of core.words(text).entries()) {
                const note = question ? questionNotes.get(question.noteIds?.[index]) : storyNotes.get(settings.words?.[cursor++]?.noteId);
                if (!note) continue;
                const count = notes.size;
                const entry = core.registerNote(notes,note);
                if (listening) continue;
                if (settings.display !== 'all' && count === notes.size) continue;
                const end = token.index + token[0].length;
                result += text.slice(offset,end) + '[' + entry.id + ']';
                offset = end;
            }
            return result + text.slice(offset);
        }
        function append() {
            for (const {section,notes} of groups) {
                if (listening) {
                    const rows = [...notes.values()].sort((a,b)=>core.normalizePhrase(a.word).localeCompare(core.normalizePhrase(b.word),'he'));
                    section.content = rows.length ? 'Glossary\n'+rows.map(note=>'\u2066'+note.word+' — '+note.translation+'\u2069').join('\n') : '';
                    if (section.content.length > 10000) throw Error('This glossary is too long. Use shorter sections.');
                    continue;
                }
                if (!notes.size) continue;
                // Keep each bilingual row left-to-right inside the RTL passage.
                const rows = [...notes.values()].map(note => '\u2066' + note.id + '. ' + note.word + ' — ' + note.translation + '\u2069');
                section.content += '\n\nFootnotes\n' + rows.join('\n');
                if (section.content.length > 10000) throw Error('This reading and its footnotes exceed 10,000 characters. Use shorter sections or change footnote placement.');
            }
        }
        return {begin,mark,append};
    }
    function build({story, worksheet, mode, answerType, recordings = [], format, footnotes = {}}) {
        if (!['text','recording'].includes(answerType)) throw Error('Choose typing or recording answers.');
        const source = worksheet?.worksheet?.questions;
        if (!Array.isArray(source) || !source.length) throw Error('Generate questions before sending a draft.');
        const dispersed = worksheet.placement === 'sections' && audio.validSections(story, worksheet.sections);
        if (worksheet.placement === 'sections' && !dispersed) throw Error('Generate questions again for the current reading.');
        const parts = mode === 'entire' ? [story] : audio.recordingSections(story, worksheet);
        if (format === 'read') recordings = parts.map(()=>undefined);
        if (!parts.length || format !== 'read' && (recordings.length !== parts.length || recordings.some(value => !value))) throw Error('Record every section before sending a draft.');
        const questions = [], title = audio.normalize(story).split('\n')[0].slice(0,160) || 'Reader quiz';
        if (format) footnotes = {...footnotes,placement:mode==='section'?'page':'end',display:footnotes.display==='none'?'first':footnotes.display};
        const notes = draftNotes(story,mode,worksheet.worksheet,footnotes,format==='listen');
        const addQuestion = (question, teacherAudio) => {
            if (typeof question.text !== 'string' || !question.text.trim() || question.text.length > 5000) throw Error('Each question must contain 1–5,000 characters.');
            const prompt = notes.mark(question.text,question);
            if (prompt.length > 5000) throw Error('Shorten the question to fit its footnote markers within 5,000 characters.');
            questions.push({type:answerType,prompt,answer:'',points:1,direction:worksheet.lang === 'Hebrew' ? 'rtl' : 'ltr',...(teacherAudio ? {teacherAudio} : {}),
                ...(answerType === 'recording' ? {recordingMinutes:3} : {correctionMode:'teacher'})});
        };
        // The recording boundaries are the same question boundaries used by the Reader.
        const boundaries = dispersed ? [...new Set(source.map(q => q.section).filter(n => Number.isInteger(n) && n > 0 && n <= worksheet.sections.length))].sort((a,b) => a-b) : [];
        if (dispersed && !boundaries.includes(worksheet.sections.length)) boundaries.push(worksheet.sections.length);
        parts.forEach((content,index) => {
            if (content.length > 10000) throw Error('This reading is too long for one quiz section. Use shorter reading sections before sending.');
            questions.push({type:'section',prompt:mode === 'entire' ? title : `Section ${index+1}`,content,direction:'rtl',points:0,...(recordings[index] ? {teacherAudio:recordings[index]} : {})});
            const section = questions.at(-1);
            notes.begin(section);
            section.content = notes.mark(content);
            if (mode === 'entire' || !dispersed) source.forEach(q => addQuestion(q,recordings[index]));
            else source.filter(q => q.section === boundaries[index]).forEach(q => addQuestion(q,recordings[index]));
        });
        if (mode !== 'entire' && dispersed) source.filter(q => !boundaries.includes(q.section)).forEach(q => addQuestion(q,recordings.at(-1)));
        notes.append();
        if (questions.length > 100) throw Error('A quiz can contain up to 100 questions and section pages. Reduce the number before sending.');
        const readerSource = format && {format,mode,...(format==='listen'?{passages:parts}:{})};
        return {title,durationMinutes:null,gradingMode:'graded',questions,...(readerSource?{readerSource}:{})};
    }
    // Older Reader quizzes store only the student-facing text. Reverse draftNotes
    // without treating unrelated bracketed numbers as footnotes.
    function reopen(quiz) {
        const incompatible = () => { throw Error('This quiz no longer matches a Reader story. Open it in Penina Quizzes to review the changes.'); };
        if (!quiz?.published || quiz.questions?.[0]?.type !== 'section') incompatible();
        const format = quiz.readerSource?.format || 'both';
        const passages = [], questions = [];
        for (const item of quiz.questions) {
            if (Boolean(item.teacherAudio) !== (format !== 'read')) incompatible();
            if (item.type === 'section') {
                if (format==='listen') {
                    const content=quiz.readerSource.passages[passages.length];
                    if (!content?.trim()) incompatible();
                    passages.push({content,notes:new Set(),recording:item.teacherAudio});
                    continue;
                }
                if (!item.content?.trim()) incompatible();
                const notes = new Set();
                const content = item.content.replace(/\n\nFootnotes\n([\s\S]+)$/, (block, rows) => {
                    const matches = rows.split('\n').map(row => row.match(/^\u2066?(\d+)\. (.+?) — (.+?)\u2069?$/));
                    if (!matches.every(Boolean)) return block;
                    for (const [,id] of matches) notes.add(id);
                    return '';
                });
                passages.push({content,notes,recording:item.teacherAudio});
            } else {
                if (!['text','recording'].includes(item.type) || item.teacherAudio?.id !== passages.at(-1).recording?.id ||
                    (questions.length && (item.type !== questions[0].type || item.direction !== questions[0].direction))) incompatible();
                questions.push({...item,section:passages.length});
            }
        }
        if (!questions.length) incompatible();
        const mode = quiz.readerSource?.mode || (passages.length === 1 && quiz.questions[0].prompt !== 'Section 1' ? 'entire' : 'section');
        const endNotes = passages.slice(0,-1).every(p=>!p.notes.size);
        function clean(value,index) {
            const notes = passages[endNotes ? passages.length-1 : index].notes;
            return value.replace(/([\u0591-\u05ea])\[(\d+)\]/g,(marker,letter,id)=>notes.has(id) ? letter : marker);
        }
        const sections = passages.map((p,i)=>clean(p.content,i));
        const text = mode === 'section' ? quiz.title + '\n' + sections.join('\n\n') : sections[0];
        const lang = questions[0].direction === 'ltr' ? 'English' : 'Hebrew';
        const items = questions.map(({prompt,section},i)=>({
            number:i+1,section,text:clean(prompt,section-1),lines:1
        }));
        return {format,mode,answerType:questions[0].type,recordings:passages.map(p=>p.recording).filter(Boolean),
            readerResult:{text,words:core.words(text).map(([word])=>({word,mastered:false})),notes:[]},
            worksheet:{lang,placement:mode === 'section' ? 'sections' : 'end',...(mode === 'section' ? {sections} : {}),
                worksheet:{title:lang === 'English' ? 'Questions' : 'שאלות',questions:items}}};
    }
    return {build,reopen};
});
