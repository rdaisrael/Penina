const scoring=require('../Penina-Quizzes/custom/scoring');
const questionAudio=require('../Penina-Quizzes/question-audio');
const recordingSettings=require('../Penina-Quizzes/custom/recording-settings');
const {validPictureTarget,copyPictureTarget}=require('../PeninaPlus-knowledge-builder/cards');
const {validOverrides,applyOverrides}=require('./quiz-score-overrides');
'use strict';
function fail(message) { const error=new Error(message);error.status=400;throw error; }
const TYPES=['section','text','recording','choice','multi','gaps','order','match'];
function validateQuiz(input,publish=false) {
    if(!input || typeof input.title!=='string' || !input.title.trim() || input.title.length>160)fail('Enter a quiz title (up to 160 characters).');
    if(!Array.isArray(input.questions) || input.questions.length>100 || (publish && !input.questions.length))fail('Add between 1 and 100 questions before publishing.');
    const gradingMode=input.gradingMode ?? 'graded';
    if(!['graded','ungraded'].includes(gradingMode))fail('Choose Graded or No grade.');
    const ungraded=gradingMode==='ungraded';
    const durationMinutes=input.durationMinutes==null?null:Number(input.durationMinutes);
    if(durationMinutes!==null && (!Number.isInteger(durationMinutes) || durationMinutes<1 || durationMinutes>1000))fail('Choose no time limit or set 1–1,000 minutes.');
    const forwardOnlyFrom=input.forwardOnlyFrom ?? null;
    if(forwardOnlyFrom!==null && (!Number.isInteger(forwardOnlyFrom) || forwardOnlyFrom<1 || forwardOnlyFrom>=input.questions.length))fail('Place the review checkpoint before question 2 or a later question.');
    const checkpointMessage=input.checkpointMessage ?? 'Review your previous answers now. Beginning with the next question, you cannot return to previous questions. The rest of this quiz goes forward only.';
    if(typeof checkpointMessage!=='string' || checkpointMessage.length>2000 || (forwardOnlyFrom!==null && !checkpointMessage.trim()))fail('Enter a checkpoint message (up to 2,000 characters).');
    const imageSources=new Set();let imageSize=0,questionNumber=0;
    const questions=input.questions.map((q,i)=>{
        const prefix=q?.type==='section'?'Section page '+(i+1)+': ':'Question '+(++questionNumber)+': ';
        if(q?.type==='gaps' && (q.sentence!==undefined || typeof q.prompt==='string' && q.prompt.includes('<<') && !q.prompt.includes('___'))){
            const sentence=q.sentence ?? q.prompt;
            if(typeof sentence!=='string' || sentence.length>5000)fail(prefix+'enter a sentence up to 5,000 characters.');
            const distractors=q.distractors ?? (q.choices||[]).filter(v=>!(q.answer||[]).includes(v));
            if(!Array.isArray(distractors) || distractors.length>50 || !distractors.every(v=>typeof v==='string' && v.length<=500))fail(prefix+'use at most 50 distractor words, up to 500 characters each.');
            const answer=[];
            const prompt=sentence.replace(/<<([^<>]+)>>/g,(_,v)=>{answer.push(v.trim());return '___';});
            if(publish && (prompt.includes('<<') || prompt.includes('>>') || answer.some(v=>!v) || prompt.split('___').length-1!==answer.length))fail(prefix+'finish each blank with <<answer>> before publishing.');
            q={...q,sentence,distractors,prompt,answer,wordBank:true,choices:[...new Set([...answer,...distractors].filter(Boolean))]};
        }
        if(!q || !TYPES.includes(q.type))fail(prefix+'choose a question type.');
        // No grade quizzes ignore stale or hidden grading settings, just like section pages.
        if(ungraded)q={...q,points:0,extraCredit:false,allowHalfCredit:false,scoringMode:'total',perResponseCredit:false};
        // Informational pages never carry a score or require an answer.
        if(q.type==='section')q={...q,prompt:q.prompt ?? '',points:0,extraCredit:false,allowHalfCredit:false,scoringMode:'total'};
        if(typeof q.prompt!=='string' || q.prompt.length>5000 || (publish && q.type!=='section' && !q.prompt.trim()))fail(prefix+'enter a question (up to 5,000 characters).');
        const scoringMode=q.scoringMode ?? 'total';
        if(!['total','response','proportional'].includes(scoringMode))fail(prefix+'choose points per total question or per correct response.');
        if(scoringMode==='proportional' && (!['match','gaps'].includes(q.type) || q.wordBank===false))fail(prefix+'distributed total points require matching or word-bank blanks.');
        if(q.extraCredit!==undefined && typeof q.extraCredit!=='boolean')fail(prefix+'choose whether this is extra credit.');
        const extraCredit=q.extraCredit===true;
        const thrownOut=!ungraded && q.type!=='section' && q.thrownOut===true;
        if(thrownOut && extraCredit)fail(prefix+'choose either extra credit or throw out.');
        const allowHalfCredit=q.allowHalfCredit===true;
        if(q.allowHalfCredit!==undefined && typeof q.allowHalfCredit!=='boolean')fail(prefix+'choose whether half credit is allowed.');
        if(!ungraded && q.type!=='section' && !allowHalfCredit && (!Number.isInteger(q.points) || q.points<1))fail(prefix+'use whole points, or check Allow half credit to use half points.');
        if(!ungraded && q.type!=='section' && (typeof q.points!=='number' || !Number.isFinite(q.points) || q.points<0.5 || q.points>5000 || !Number.isInteger(q.points*2)))fail(prefix+'points must be 0.5–5,000, in half-point steps.');
        const result={type:q.type,prompt:q.prompt,points:q.points,extraCredit,...(thrownOut?{thrownOut:true}:{}),allowHalfCredit,scoringMode,...(q.perResponseCredit===true?{perResponseCredit:true}:{}),direction:q.direction==='rtl'?'rtl':'ltr'};
        if(q.teacherAudio!==undefined){
            if(!questionAudio.valid(q.teacherAudio))fail(prefix+'use a teacher recording up to 5 minutes.');
            result.teacherAudio={id:q.teacherAudio.id,durationMs:q.teacherAudio.durationMs};
        }
        if(q.type==='recording' || q.type==='section'){
            if(q.content!==undefined && (typeof q.content!=='string' || q.content.length>10000))fail(prefix+'use text up to 10,000 characters.');
            result.content=q.content || '';
        }
        if(q.type==='recording'){
            const recordingMinutes=recordingSettings.minutes(q);
            if(!recordingSettings.validMinutes(recordingMinutes))fail(prefix+'choose a recording time limit of 3, 5, or 10 minutes.');
            result.recordingMinutes=recordingMinutes;
        }
        // Retain teacher-edited incorrect choices when switching to a written
        // response, so switching back after saving does not discard their work.
        // publicQuestions deliberately excludes this authoring-only field.
        if(q.conversionDistractors!==undefined){
            if(!Array.isArray(q.conversionDistractors) || q.conversionDistractors.length>49 || q.conversionDistractors.some(value=>typeof value!=='string' || !value.trim() || value.length>500))fail(prefix+'use up to 49 saved incorrect choices, each up to 500 characters.');
            result.conversionDistractors=[...q.conversionDistractors];
        }
        if(q.vocabularyGenerated!==undefined){
            if(typeof q.vocabularyGenerated!=='boolean')fail(prefix+'choose valid vocabulary generation metadata.');
            result.vocabularyGenerated=q.vocabularyGenerated;
        }
        if(q.vocabularyTerms!==undefined){
            if(!Array.isArray(q.vocabularyTerms) || q.vocabularyTerms.length>6 || q.vocabularyTerms.some(t=>!t || typeof t.word!=='string' || !t.word.trim() || t.word.length>(t.kind==='knowledge'?5000:500) || typeof t.definition!=='string' || !t.definition.trim() || t.definition.length>500))fail(prefix+'use valid vocabulary targets.');
            result.vocabularyTerms=q.vocabularyTerms.map(t=>{
                if(t.kind==='knowledge' && t.sourceId!==undefined && (typeof t.sourceId!=='string'||!t.sourceId||t.sourceId.length>1000))fail(prefix+'use a valid knowledge question identifier.');
                return {word:t.word.trim(),definition:t.definition.trim(),...(t.kind==='knowledge'?{kind:'knowledge',...(t.sourceId?{sourceId:t.sourceId}:{})}:{})};
            });
        }
        if(q.pictureQuestion!==undefined && typeof q.pictureQuestion!=='boolean')fail(prefix+'choose a valid picture question.');
        if(q.pictureQuestion===true){
            if(q.type!=='text')fail(prefix+'picture questions require a written answer.');
            result.pictureQuestion=true;
            if(publish && !q.image)fail(prefix+'upload a picture before publishing.');
        }
        if(q.pictureResponseMode!==undefined){
            if(!q.pictureQuestion || !['shared','markers'].includes(q.pictureResponseMode) || q.pictureGroup!==undefined || (q.markerIndex!==undefined && (q.pictureResponseMode!=='shared' || !q.image?.markers)))fail(prefix+'choose one shared answer or one answer per marker.');
            result.pictureResponseMode=q.pictureResponseMode;
        }
        if(q.pictureAnswers!==undefined){
            if(!q.pictureResponseMode || !Array.isArray(q.image?.markers) || !Array.isArray(q.pictureAnswers) || q.pictureAnswers.length!==q.image.markers.length || !q.pictureAnswers.every(a=>typeof a==='string' && a.length<=5000))fail(prefix+'enter one model answer per picture marker, up to 5,000 characters each.');
            result.pictureAnswers=[...q.pictureAnswers];
        }
        if(q.pictureResponseMode==='markers' && q.image?.markers && !q.pictureAnswers)fail(prefix+'enter a model answer field for every marker.');
        if(q.image!==undefined){
            const image=q.image;
            if(!image || typeof image.src!=='string' || image.src.length>2500000 || !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(image.src))fail(prefix+'upload a valid JPG, PNG, or WebP picture.');
            if(!imageSources.has(image.src)){imageSources.add(image.src);imageSize+=image.src.length;}if(imageSize>2500000)fail('Use smaller pictures or split this quiz into two quizzes.');
            if(typeof image.alt!=='string' || image.alt.length>500)fail(prefix+'use a picture description up to 500 characters.');
            if(image.markers!==undefined){
                const markerLimit=q.pictureResponseMode?5:20; // Keep older saved marker groups readable.
                if(!q.pictureQuestion || !Array.isArray(image.markers) || image.markers.length<1 || image.markers.length>markerLimit || !image.markers.every(validPictureTarget))fail(prefix+'place 1–'+markerLimit+' markers inside the picture.');
                if(!q.pictureResponseMode || q.markerIndex!==undefined){
                    if(!Number.isInteger(q.markerIndex) || q.markerIndex<0 || q.markerIndex>=image.markers.length)fail(prefix+'choose the marker for this question.');
                    result.markerIndex=q.markerIndex;
                }
                if(!q.pictureResponseMode){
                    if(typeof q.pictureGroup!=='string' || !/^[a-zA-Z0-9-]{1,80}$/.test(q.pictureGroup))fail(prefix+'choose a valid picture group.');
                    result.pictureGroup=q.pictureGroup;
                }
            }else if(q.markerIndex!==undefined || q.pictureGroup!==undefined)fail(prefix+'add the numbered markers for this picture.');
            if(image.targets!==undefined && (!Array.isArray(image.targets) || image.targets.length<1 || image.targets.length>5 || image.markers!==undefined || !image.targets.every(validPictureTarget)))fail(prefix+'place up to 5 lettered targets or arrows inside the picture.');
            const marker=image.marker;
            if(marker!=null && !validPictureTarget(marker))fail(prefix+'place the marker inside the picture.');
            result.image={src:image.src,alt:image.alt,marker:marker==null?null:copyPictureTarget(marker),...(image.markers?{markers:image.markers.map(copyPictureTarget)}:{}),...(image.targets?{targets:image.targets.map(copyPictureTarget)}:{})};
        }
        if(q.type==='section'){
            if(publish && !result.prompt.trim() && !result.content.trim() && !result.image && !result.teacherAudio)fail(prefix+'add a title, paragraph, picture, or teacher recording to this section page.');
            return result;
        }
        if(q.type==='text' || q.type==='recording') {
            if(typeof q.answer!=='string' || q.answer.length>5000)fail(prefix+'the model answer is too long.');
            if(q.type==='text'){
                const mode=q.correctionMode ?? 'teacher';
                if(!['teacher','computer'].includes(mode))fail(prefix+'choose teacher or computer correction.');
                result.correctionMode=mode;
                const validAlternates=values=>Array.isArray(values) && values.length<=50 && values.every(v=>typeof v==='string' && v.length<=5000);
                if(q.alternateAnswers!==undefined){
                    if(!validAlternates(q.alternateAnswers))fail(prefix+'use up to 50 alternate answers, each up to 5,000 characters.');
                    result.alternateAnswers=q.alternateAnswers.filter(v=>v.trim());
                }
                if(q.pictureAlternateAnswers!==undefined){
                    if(!Array.isArray(q.pictureAlternateAnswers) || q.pictureAlternateAnswers.length>5 || !q.pictureAlternateAnswers.every(validAlternates))fail(prefix+'use valid alternate answers for each marker.');
                    result.pictureAlternateAnswers=q.pictureAlternateAnswers.map(values=>values.filter(v=>v.trim()));
                }
                if(publish && !ungraded && mode==='computer' && (q.pictureResponseMode==='markers'? !q.pictureAnswers?.length || q.pictureAnswers.some(v=>!v.trim()):!q.answer.trim()))fail(prefix+'enter a correct answer for computer correction.');
            }
            return {...result,answer:q.answer};
        }
        if(q.type==='match') {
            if(!Array.isArray(q.items) || q.items.length>50 || !q.items.every(v=>typeof v==='string' && v.length<=500) || (publish && (!q.items.length || q.items.some(v=>!v.trim()))))fail(prefix+'enter 1–50 words or definitions to match.');
            if(publish && (q.items.length<4 || q.items.length>6))fail(prefix+'matching questions require 4–6 terms.');
            result.items=q.items;
        }
        if(q.type==='gaps') {
            if(q.sentence!==undefined){result.sentence=q.sentence;result.distractors=q.distractors;}
            if(q.wordBank!==undefined && typeof q.wordBank!=='boolean')fail(prefix+'choose whether to use a word bank.');
            result.wordBank=q.wordBank!==false;
            if(q.wordBank===false) {
                if(!Array.isArray(q.answer) || q.answer.length>50 || !q.answer.every(v=>typeof v==='string' && v.length<=500))fail(prefix+'enter an answer for each blank.');
                if(publish && (!q.answer.length || q.answer.some(v=>!v.trim()) || q.prompt.split('___').length-1!==q.answer.length))fail(prefix+'use ___ for each blank and enter one answer per blank.');
                return {...result,choices:[],answer:q.answer};
            }
        }
        if(!Array.isArray(q.choices) || q.choices.length>50 || !q.choices.every(c=>typeof c==='string' && c.length<=500))fail(prefix+'use at most 50 choices, each up to 500 characters.');
        if(publish && (q.choices.length<(['choice','multi','order'].includes(q.type)?2:1) || q.choices.some(c=>!c.trim()) || new Set(q.choices).size!==q.choices.length))fail(prefix+'enter at least two distinct, nonempty choices.');
        if(!Array.isArray(q.answer) || q.answer.length>50 || !q.answer.every(c=>typeof c==='string' && c.length<=500))fail(prefix+'enter an answer key.');
        result.choices=q.choices;result.answer=q.answer;
        if(publish && !(ungraded && ['choice','multi'].includes(q.type))) {
            if(!q.answer.length || !q.answer.every(a=>q.choices.includes(a) || q.type==='match' && a==='') || q.type==='match' && !q.answer.some(Boolean))fail(prefix+'select correct answers from the choices.');
            if(q.type==='match' && q.items.length!==q.answer.length)fail(prefix+'choose one answer for each matching item.');
            if(q.type==='choice' && q.answer.length!==1)fail(prefix+'choose one correct answer.');
            if(q.type==='multi' && new Set(q.answer).size!==q.answer.length)fail(prefix+'remove duplicate correct answers.');
            if(q.type==='order' && (q.answer.length!==q.choices.length || new Set(q.answer).size!==q.choices.length))fail(prefix+'put every choice in the correct order.');
            if(q.type==='gaps' && q.prompt.split('___').length-1!==q.answer.length)fail(prefix+'use ___ for each blank and choose one answer per blank.');
        }
        return result;
    });
    const pictureGroups=new Map();
    for(const q of questions){if(!q.pictureGroup)continue;const members=pictureGroups.get(q.pictureGroup)||[];members.push(q);pictureGroups.set(q.pictureGroup,members);}
    for(const members of pictureGroups.values()){
        const first=members[0];
        if(members.length!==first.image.markers.length || new Set(members.map(q=>q.markerIndex)).size!==members.length || members.some(q=>JSON.stringify(q.image)!==JSON.stringify(first.image)))fail('Each numbered picture marker must have one question using the same picture.');
    }
    if(publish && questions.every(q=>q.type==='section' || q.extraCredit || q.thrownOut))fail('Include at least one regular question before publishing.');
    return {title:input.title.trim(),gradingMode,durationMinutes,forwardOnlyFrom,checkpointMessage,questions};
}
const {responseCount,maxPoints,modelAnswer}=scoring;
function publicQuestions(quiz) {
    return quiz.questions.map(q=>{
        const safe={type:q.type,prompt:q.prompt,points:q.points,extraCredit:q.extraCredit,thrownOut:q.thrownOut,allowHalfCredit:q.allowHalfCredit,scoringMode:q.scoringMode,perResponseCredit:q.perResponseCredit,direction:q.direction,potentialPoints:q.potentialPoints,maxPoints:maxPoints(q),responseCount:responseCount(q)};
        if(q.type==='text')safe.correctionMode=q.correctionMode || 'teacher';
        if(q.type==='section')safe.content=q.content || '';
        if(q.pictureQuestion)safe.pictureQuestion=true;
        if(q.teacherAudio)safe.teacherAudio={id:q.teacherAudio.id,durationMs:q.teacherAudio.durationMs};
        if(q.type==='recording'){safe.content=q.content || '';safe.recordingMinutes=recordingSettings.minutes(q);}
        if(q.pictureResponseMode)safe.pictureResponseMode=q.pictureResponseMode;
        if(q.image)safe.image={src:q.image.src,alt:q.image.alt,marker:q.image.marker,...(q.image.markers?{markers:q.image.markers.map(copyPictureTarget)}:{}),...(q.image.targets?{targets:q.image.targets.map(copyPictureTarget)}:{})};
        if(q.markerIndex!==undefined)safe.markerIndex=q.markerIndex;
        // Sequence-based formats must not expose authoring order. Keep legacy checkbox indices stable; their order does not encode the selected answer set.
        if(q.choices)safe.choices=['gaps','order','match'].includes(q.type)?[...q.choices].sort():[...q.choices];
        if(q.items)safe.items=[...q.items];
        if(q.type==='gaps')safe.wordBank=q.wordBank!==false;
        return safe;
    });
}
function validAnswers(quiz,answers,expired=false) {
    if(!Array.isArray(answers) || answers.length!==quiz.questions.length)return false;
    return quiz.questions.every((q,i)=>{
        const a=answers[i];if(!Array.isArray(a) || !a.every(v=>typeof v==='string' && v.length<=5000))return false;
        if(q.type==='section')return a.length===0;
        const optional=expired || q.extraCredit===true || q.thrownOut===true;
        if(q.type==='recording')return a.length===1 && (/^recording:[a-f0-9]{32}$/.test(a[0]) || optional && a[0]==='');
        if(q.type==='text')return a.length===responseCount(q) && a.every(v=>optional || !!v.trim());
        if(q.type==='multi')return a.length<=q.choices.length && (optional || !!a.length) && new Set(a).size===a.length && a.every(v=>q.choices.includes(v));
        if(q.type==='gaps' && q.wordBank===false)return a.length===q.answer.length && a.every(v=>v.length<=500 && (optional || !!v.trim()));
        if(q.type==='match' && !optional && a.filter(Boolean).length<responseCount(q))return false;
        const count=q.type==='choice'?1:['gaps','match'].includes(q.type)?q.answer.length:q.choices.length;
        return a.length===count && a.every(v=>q.choices.includes(v) || ((optional || q.type==='match') && v==='')) && (q.type!=='order' || new Set(a.filter(Boolean)).size===a.filter(Boolean).length);
    });
}
const needsCorrection=scoring.needsCorrection;
function validCorrections(quiz,scores) {
    if(quiz.gradingMode==='ungraded')return Array.isArray(scores) && scores.length===0;
    const manual=quiz.questions.filter(needsCorrection);
    return Array.isArray(scores) && scores.length===manual.length && scores.every((s,i)=>s===null || typeof s==='number' && Number.isFinite(s) && s>=0 && Number.isInteger(s*(manual[i].allowHalfCredit===true?2:1)));
}
function grade(quiz,answers,correction={}) {
    if(quiz.gradingMode==='ungraded')return {gradingMode:'ungraded',pointsRevision:0,automatic:[],manual:[],pending:0,total:null,baseMax:0,extraMax:0,feedback:correction.feedback || '',savedAt:correction.savedAt || null,classroomDraft:false,studentSentAt:correction.studentSentAt || null};
    let scores=validCorrections(quiz,correction.scores)?correction.scores:null;
    // Older saved corrections contain scores only for text questions. Preserve their positions.
    if(!scores){
        const legacy={questions:quiz.questions.filter(q=>q.type==='text')};
        let index=0;
        scores=quiz.questions.flatMap((q,questionIndex)=>{
            if(!needsCorrection(q))return [];
            if(q.type==='text')return [validCorrections(legacy,correction.scores)?correction.scores[index++]:null];
            const override=correction.overrides?.[questionIndex];
            return [typeof override==='number' && Number.isFinite(override) && override>=0 && Number.isInteger(override*(q.allowHalfCredit?2:1))?override:null];
        });
    }
    const automatic=[],manual=[];
    quiz.questions.forEach((q,index)=>{
        if(q.type==='section')return;
        if(needsCorrection(q)){manual.push({index,max:maxPoints(q),score:scores[manual.length] ?? null,extraCredit:q.extraCredit===true,modelAnswer:modelAnswer(q),explanation:correction.explanations?.[index] || ''});return;}
        const earned=scoring.score(q,answers[index] || []);
        automatic.push({index,extraCredit:q.extraCredit===true,step:q.scoringMode==='proportional'?0.01:q.allowHalfCredit===true?0.5:1,answerMax:scoring.originalMax(q),max:maxPoints(q),score:earned,correctAnswer:q.type==='text'?modelAnswer(q):q.answer.map((v,i)=>q.type==='match'?q.items[i]+': '+v:v).join(q.type==='order'?(q.direction==='rtl'?' ← ':' → '):'; ')});
    });
    applyOverrides(automatic,correction.overrides,correction.explanations);
    for(const item of automatic)item.correctnessMax=item.overridden?item.max:item.answerMax;
    const automaticScore=Math.round(automatic.reduce((n,q)=>n+q.score,0)*100)/100,pending=manual.filter(q=>q.score===null).length;
    const earnedSoFar=Math.round((automaticScore+manual.reduce((n,q)=>n+(q.score??0),0))*100)/100;
    const extraScore=Math.round([...automatic,...manual].filter(q=>q.extraCredit).reduce((n,q)=>n+(q.score??0),0)*100)/100;
    const baseScore=Math.round((earnedSoFar-extraScore)*100)/100;
    const pointsChanged=(correction.pointsRevision || 0)!==(quiz.pointsRevision || 0);
    return {baseScore,extraScore,pointsRevision:quiz.pointsRevision || 0,pointsChanged,automatic,manual,automaticScore,automaticMax:automatic.reduce((n,q)=>n+q.max,0),pending,earnedSoFar,total:pending?null:earnedSoFar,baseMax:quiz.questions.filter(q=>!q.extraCredit && !q.thrownOut).reduce((n,q)=>n+maxPoints(q),0),extraMax:quiz.questions.filter(q=>q.extraCredit).reduce((n,q)=>n+maxPoints(q),0),feedback:correction.feedback || '',savedAt:correction.savedAt || null,classroomDraft:!pointsChanged && correction.classroomDraft===true,lmsSentAt:pointsChanged?null:correction.lmsSentAt || null,studentSentAt:pointsChanged?null:correction.studentSentAt || null};
}
function summarize(quiz,records) {
    records=records.filter(record=>!record.paper);
    if(quiz.gradingMode==='ungraded')return [];
    return quiz.questions.flatMap((q,index)=>{
        if(q.type==='section')return [];
        const counts={correct:0,incorrect:0,partial:0,pending:0};
        for(const record of records){const g=record.grading;const item=[...g.automatic,...g.manual].find(v=>v.index===index);
            if(!item || item.score===null)counts.pending++;
            else if(item.score>=(item.correctnessMax ?? item.max))counts.correct++;
            else if(item.score===0)counts.incorrect++;
            else counts.partial++;
        }
        const total=records.length,graded=total-counts.pending;
        const percentages=Object.fromEntries(Object.entries(counts).map(([key,value])=>[key,total?Math.round(value/total*1000)/10:null]));
        return {index,prompt:q.prompt,total,graded,...counts,percentages};
    });
}
function rosterStatuses(roster,records,attempts,now=Date.now()) {
    return roster.students.map(student=>{
        const submission=records.find(r=>r.sub===student.id && r.classId===roster.classId);
        const attempt=attempts.find(a=>a.sub===student.id && a.classId===roster.classId && !a.isClassTeacher && !a.paper);
        return {...student,status:submission?'submitted':!roster.assigned?'not-assigned':!attempt?'not-started':attempt.deadline!==null && attempt.deadline<=now?'expired':'in-progress',startedAt:attempt?new Date(attempt.startedAt).toISOString():null,submittedAt:submission?.submittedAt || null,submissionId:submission?.id || null};
    });
}
module.exports={modelAnswer,needsCorrection,validOverrides,responseCount,maxPoints,validateQuiz,publicQuestions,validAnswers,validCorrections,grade,summarize,rosterStatuses};
