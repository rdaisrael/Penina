(function(root, factory) {
    const api = factory(typeof module === 'object' && module.exports ? require('./story-audio') : root.ReaderStoryAudio);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.ReaderQuizDraft = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(audio) {
    function build({story, worksheet, mode, answerType, recordings}) {
        if (!['text','recording'].includes(answerType)) throw Error('Choose typing or recording answers.');
        const source = worksheet?.worksheet?.questions;
        if (!Array.isArray(source) || !source.length) throw Error('Generate questions before sending a draft.');
        const dispersed = worksheet.placement === 'sections' && audio.validSections(story, worksheet.sections);
        if (worksheet.placement === 'sections' && !dispersed) throw Error('Generate questions again for the current reading.');
        const parts = mode === 'entire' ? [story] : audio.recordingSections(story, worksheet);
        if (!parts.length || recordings.length !== parts.length || recordings.some(value => !value)) throw Error('Record every section before sending a draft.');
        const questions = [], title = audio.normalize(story).split('\n')[0].slice(0,160) || 'Reader quiz';
        const addQuestion = (question, teacherAudio) => {
            if (typeof question.text !== 'string' || !question.text.trim() || question.text.length > 5000) throw Error('Each question must contain 1–5,000 characters.');
            questions.push({type:answerType,prompt:question.text,answer:'',points:1,direction:worksheet.lang === 'Hebrew' ? 'rtl' : 'ltr',teacherAudio,
                ...(answerType === 'recording' ? {recordingMinutes:3} : {correctionMode:'teacher'})});
        };
        // The recording boundaries are the same question boundaries used by the Reader.
        const boundaries = dispersed ? [...new Set(source.map(q => q.section).filter(n => Number.isInteger(n) && n > 0 && n <= worksheet.sections.length))].sort((a,b) => a-b) : [];
        if (dispersed && !boundaries.includes(worksheet.sections.length)) boundaries.push(worksheet.sections.length);
        parts.forEach((content,index) => {
            if (content.length > 10000) throw Error('This reading is too long for one quiz section. Use shorter reading sections before sending.');
            questions.push({type:'section',prompt:mode === 'entire' ? title : `Section ${index+1}`,content,direction:'rtl',points:0,teacherAudio:recordings[index]});
            if (mode === 'entire' || !dispersed) source.forEach(q => addQuestion(q,recordings[index]));
            else source.filter(q => q.section === boundaries[index]).forEach(q => addQuestion(q,recordings[index]));
        });
        if (mode !== 'entire' && dispersed) source.filter(q => !boundaries.includes(q.section)).forEach(q => addQuestion(q,recordings.at(-1)));
        if (questions.length > 100) throw Error('A quiz can contain up to 100 questions and section pages. Reduce the number before sending.');
        return {title,durationMinutes:null,gradingMode:'graded',questions};
    }
    return {build};
});
