'use strict';
const idleSessionScript=document.createElement('script');idleSessionScript.src='/session-idle.js';document.head.append(idleSessionScript);
const returnHomeScript=document.createElement('script');returnHomeScript.src='/return-to-penina.js';document.head.append(returnHomeScript);
const previewKey=new URLSearchParams(location.search).get('preview');
function previewSnapshot(key){
    if(window.parent!==window){
        try{
            const inline=window.parent.inlineQuizPreview;
            if(inline?.key===key)return inline.snapshot;
        }catch(_){} // Cross-origin embedding cannot provide a builder preview.
    }
    return sessionStorage.getItem(key);
}
const previewQuiz=previewKey?QuizPicture.unpack(JSON.parse(previewSnapshot(previewKey)||'null')):null;

const quizId=new URLSearchParams(location.search).get('quiz') || '';
const API = '/api/game-scores?game=assessment-custom&quiz='+encodeURIComponent(quizId);
const ACCOUNT_API='/api/game-scores?game=quiz-account&quiz='+encodeURIComponent(quizId);
const classId=new URLSearchParams(location.search).get('class') || '';
let DRAFT, recorder, preparing=false, isClassTeacher = false;
let forwardOnlyFrom=null,lockedThrough=-1,forwardOnly=false,onCheckpoint=false,moving=false;
let ungraded=false;
let questions, saved = {}, submission, page = 0, expired = false, sending = false, clock;
const form = document.getElementById('quiz'), status = document.getElementById('status');
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function store() { try { (previewQuiz?sessionStorage:localStorage).setItem(previewQuiz?previewKey+':progress':DRAFT, JSON.stringify(saved)); } catch (_) {} }
function snapshot() {
    saved.values = {};
    for(const control of form.querySelectorAll('#questions input, #questions textarea, #questions select'))
        saved.values[control.name]=control.type==='checkbox'?control.checked:control.type==='radio'?(form.elements.namedItem(control.name)?.value||''):control.value;
    if(questions)saved.answers=questions.map(answer);
    store();
}
function restoreAnswers(){
    for(const control of form.querySelectorAll('#questions input, #questions textarea, #questions select')){
        const value=saved.values?.[control.name];
        if(value!==undefined){if(control.type==='checkbox')control.checked=value===true;else if(control.type==='radio')control.checked=control.value===value;else control.value=value;}
    }
    // New drafts store answer values, so future display-order changes cannot move a selection.
    if(Array.isArray(saved.answers))questions.forEach((q,i)=>{
        const values=saved.answers[i];if(!Array.isArray(values))return;
        if(q.type==='multi')form.querySelectorAll(`[data-question="${i}"] input[type=checkbox]`).forEach(control=>control.checked=values.includes(control.value));
        else values.forEach((value,j)=>{const control=form.elements.namedItem(`q${i}-${j}`);if(control)control.value=value;});
    });
}
function answer(q,i) {
    if(q.type==='section')return [];
    if(q.type==='multi')return [...form.querySelectorAll(`[data-question="${i}"] input:checked`)].map(c=>c.value);
    const count=q.pictureResponseMode==='markers'?q.image?.markers?.length || 1:q.type==='gaps'?q.prompt.split('___').length-1:q.type==='match'?q.items.length:q.type==='order'?q.choices.length:1;
    return Array.from({length:count},(_,j)=>form.elements.namedItem(`q${i}-${j}`)?.value || '');
}
function shuffled(values) {
    const copy=[...values];
    for(let i=copy.length-1;i>0;i--) {const j=Math.floor(Math.random()*(i+1));[copy[i],copy[j]]=[copy[j],copy[i]];}
    return copy;
}
function sectionContent(q){return `<div class="section-content"><p class="number">Title/Section Page</p>${q.prompt?`<h2 class="prompt" dir="${q.direction==='rtl'?'rtl':'ltr'}">${esc(q.prompt)}</h2>`:''}${q.content?`<p class="section-paragraph" dir="${q.direction==='rtl'?'rtl':'ltr'}">${esc(q.content)}</p>`:''}${q.image?QuizPicture.render(q):''}${QuizQuestionAudio.render(q)}</div>`;}
function controls(q,i){return QuizInteractions.controls(q,i);}
async function request(record) {
    if(previewQuiz){if(record.action==='start')return {id:'preview',token:'preview',deadline:previewQuiz.durationMinutes===null?null:Date.now()+previewQuiz.durationMinutes*60000};if(record.action==='state')return {lockedThrough:saved.lockedThrough??-1,forwardOnly:saved.forwardOnly===true,lockedAnswers:saved.lockedAnswers||[]};if(record.action==='advance'){lockedThrough=record.through;forwardOnly=true;saved.lockedAnswers=record.answers;saved.lockedThrough=lockedThrough;saved.forwardOnly=forwardOnly;store();return {lockedThrough,forwardOnly,lockedAnswers:record.answers};}if(record.action==='submit')return {accepted:true,answers:record.answers,submittedAt:new Date().toISOString(),automatic:QuizScoring.feedback(previewQuiz.questions,record.answers,true,previewQuiz.gradingMode)};}

    const response = await fetch(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...record,classId}),...(['recording-save','recording-load','question-audio-load'].includes(record.action)?{signal:AbortSignal.timeout(45000)}:{})});
    const result = await response.json(); if(response.status===401)document.getElementById('googleLogin').hidden=false; if (!response.ok) throw Object.assign(new Error(result.error || 'Your quiz could not be saved.'),{status:response.status}); return result;
}
function navigate(value) {
    for(const audio of document.querySelectorAll('.question-audio audio'))audio.pause();
    onCheckpoint=!expired && forwardOnlyFrom!==null && !forwardOnly && value>=forwardOnlyFrom;
    page=expired?questions.length:forwardOnly?Math.min(questions.length,lockedThrough+1):Math.max(0,Math.min(questions.length,value));
    if(onCheckpoint)page=forwardOnlyFrom;
    saved.page=page;store();
    document.querySelectorAll('#questions > section').forEach((section,i)=>{
        section.hidden=onCheckpoint || i!==page;
        if(!section.hidden)loadTeacherAudio(section);
    });
    document.getElementById('checkpointPage').hidden=!onCheckpoint;
    document.getElementById('review').hidden=onCheckpoint || page!==questions.length;
    document.getElementById('previous').disabled=page===0 || expired || forwardOnly || moving;
    document.getElementById('next').hidden=onCheckpoint || page===questions.length;
    document.getElementById('next').disabled=expired || moving;
    document.getElementById('next').textContent=forwardOnly && questions[page]?.type!=='section'?'Lock answer & next':'Next';
    document.getElementById('progress').textContent=onCheckpoint?'Review checkpoint':page===questions.length?(forwardOnly?'Submit quiz':'Review and submit'):questions[page].type==='section'?'Title/Section Page':`Question ${questions.slice(0,page+1).filter(q=>q.type!=='section').length} of ${questions.filter(q=>q.type!=='section').length}`;
    document.getElementById('reviewHeading').textContent=forwardOnly?'Submit your quiz':'Review your answers';
    document.getElementById('reviewDescription').textContent=forwardOnly?'Your answers are locked. Submit them now to finish the quiz.':'Click the button to submit or go back to review your answers.';
    QuizInteractions.refresh(form);
    recorder?.refresh();
    document.getElementById('reviewedLabel').textContent=forwardOnly?'I am ready to submit my locked answers.':'I have reviewed my answers.';
}
function applyProgress(state) {
    lockedThrough=state.lockedThrough;forwardOnly=state.forwardOnly;
    for(let i=0;i<=lockedThrough;i++){
        const values=state.lockedAnswers[i];
        if(questions[i].type==='multi')for(const control of form.querySelectorAll(`[data-question="${i}"] input`))control.checked=values.includes(control.value);
        else values.forEach((v,j)=>{form.elements.namedItem(`q${i}-${j}`).value=v;});
        form.querySelectorAll(`[data-question="${i}"] input, [data-question="${i}"] textarea, [data-question="${i}"] select`).forEach(c=>c.disabled=true);
    }
    snapshot();
}
function incomplete(index){if(questions[index].type==='section')return false;const values=answer(questions[index],index);if(questions[index].extraCredit || questions[index].thrownOut)return questions[index].type==='order' && new Set(values.filter(Boolean)).size!==values.filter(Boolean).length;return !values.length || (questions[index].type==='match' && values.filter(Boolean).length<questions[index].responseCount) || (questions[index].type!=='match' && values.some(v=>!v.trim())) || (questions[index].type==='order' && new Set(values).size!==values.length);}
async function advance(through) {
    if(moving || expired)return;
    for(let i=lockedThrough+1;i<=through;i++)if(incomplete(i)){navigate(i);status.textContent='Complete this answer before locking it and continuing.';return;}
    moving=true;navigate(page);document.getElementById('confirmCheckpoint').disabled=true;document.getElementById('reviewEarlier').disabled=true;
    form.querySelectorAll('#questions input, #questions textarea, #questions select').forEach(c=>c.disabled=true);
    snapshot();status.textContent='Saving and locking your answers…';
    try {
        const state=await request({action:'advance',id:saved.id,token:saved.attempt.token,through,answers:questions.map(answer)});
        applyProgress(state);status.textContent='Earlier answers are locked. You can only move forward.';
    }catch(error){status.textContent=error.message+' Your answers remain here. Try again before continuing.';}
    finally {
        moving=false;
        form.querySelectorAll('#questions > section').forEach((section,i)=>section.querySelectorAll('input,textarea,select').forEach(c=>c.disabled=expired || i<=lockedThrough));
        document.getElementById('confirmCheckpoint').disabled=expired;document.getElementById('reviewEarlier').disabled=expired;
        navigate(forwardOnly?lockedThrough+1:page);tick();if(expired)submitQuiz();
    }
}
function showReceipt() {
    clearInterval(clock); form.hidden = true; status.textContent = '';
    document.getElementById('receipt').hidden = false;
    if(!isClassTeacher)document.getElementById('receiptMessage').textContent=submission.classroom?.turnedIn?'Your answers are saved in Penina and your work is turned in to Classroom. '+(ungraded?'This is a no grade quiz.':'Your teacher will review and return your grade.'):(submission.classroom?.message || 'Your answers are saved in Penina. Open Classroom and mark this assignment as done.');
    if(isClassTeacher) {
        document.getElementById('receiptMessage').textContent='Teacher practice complete. You can take the quiz again. These answers are kept separate from student submissions.';
        document.getElementById('repeatQuiz').hidden=false;
    }
    if(previewQuiz){document.getElementById('receiptMessage').textContent='Preview complete. No student submission was sent.';document.getElementById('newStudent').textContent='Restart preview';}
    document.getElementById('receiptId').textContent = `Receipt: ${submission.id}`;
    const automatic = new Map((ungraded?[]:previewQuiz?QuizScoring.feedback(previewQuiz.questions,submission.answers,true,previewQuiz.gradingMode):(submission.automatic || [])).map(q=>[q.index,q]));
    let number=0;
    document.getElementById('answerFeedback').innerHTML=questions.map((q,i)=>{
        if(q.type==='section')return sectionContent(q);
        number++;
        // Older cached receipts may contain automatic marks for teacher-corrected answers.
        const result=QuizScoring.needsCorrection(q)?undefined:automatic.get(i);
        const key=result?.correctAnswers;
        const review=key && !result.correct?`<div class="response-review">${['match','gaps','order'].includes(q.type)?key.map((expected,j)=>{
            const actual=submission.answers[i][j] || '',right=actual===expected;
            const label=q.type==='match'?q.items[j]:`${q.type==='order'?'Position':'Blank'} ${j+1}`;
            return `<p dir="ltr"><strong><bdi dir="${q.direction==='rtl'?'rtl':'ltr'}">${esc(label)}</bdi></strong>: ${right?'✓ Correct':'✕ Incorrect'}<br>Your answer: <bdi dir="auto">${esc(actual || '(Unanswered)')}</bdi>${right?'':`<br>Correct answer: <bdi dir="auto">${esc(expected || 'Leave unmatched (distractor)')}</bdi>`}</p>`;
        }).join(''):`<p dir="ltr">Correct ${key.length>1?'answers':'answer'}: <span class="answer-values" dir="${q.direction==='rtl'?'rtl':'ltr'}">${key.map(v=>esc(v)).join('<br>')}</span></p>`}</div>`:'';
        return `<section class="${q.extraCredit?'extra-credit':''}">${q.extraCredit?'<p class="number">Extra credit</p>':q.thrownOut?'<p class="number">Optional · Earns base points</p>':''}<h3 dir="${q.direction==='rtl'?'rtl':'ltr'}">${number}. ${esc(q.prompt)}</h3>${q.type==='recording'?QuizRecording.content(q):''}${q.image?QuizPicture.render(q):''}${QuizQuestionAudio.render(q)}${q.type==='recording'?QuizRecording.player(i,submission.answers[i][0]):`<p class="answer" dir="ltr">Your ${submission.answers[i].length > 1 ? 'answers' : 'answer'}: <span class="answer-values" dir="${q.direction==='rtl'?'rtl':'ltr'}">${submission.answers[i].map((a,j)=>esc((q.pictureResponseMode==='markers'?'Marker '+(j+1)+': ':q.type==='match'?q.items[j]+': ':'')+(a||'(Unanswered)'))).join('<br>')}</span></p>`}${ungraded?'':result?`<p class="${result.correct?'correct':result.partial?'partial':'incorrect'}">${result.correct?'Correct':result.partial?'Partial credit':'Incorrect'}</p>`:'<p class="needs-correction">Teacher will correct</p>'}${review}</section>`;
    }).join('');
    loadTeacherAudio(document.getElementById('answerFeedback'));
}
function tick() {
    if(submission || !saved.attempt) return;
    if(saved.attempt.deadline===null){document.getElementById('timer').textContent='No time limit';return;}
    const seconds=Math.max(0,Math.ceil((saved.attempt.deadline-Date.now())/1000));
    document.getElementById('timer').textContent=`Time remaining: ${Math.floor(seconds/3600)}:${String(Math.floor(seconds/60)%60).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
    if(seconds===0 && !expired) {
        snapshot(); expired=true; saved.expiredAnswers=questions.map(answer); store();
        navigate(questions.length);
        form.querySelectorAll('#questions input, #questions textarea, #questions select').forEach(control=>control.disabled=true);
        document.getElementById('reviewed').disabled=true;
        status.textContent='Time has expired. Your answers are locked. Submitting your saved work…';
        submitQuiz();
    }
}
async function enterQuiz() {
    const state=await request({action:'state',id:saved.id,token:saved.attempt.token});
    applyProgress(state);
    form.elements.studentName.readOnly=true; form.elements.studentEmail.readOnly=true;
    document.getElementById('start').hidden=true;
    document.getElementById('exam').hidden=false;
    navigate(Number(saved.page)||0); tick(); clock=setInterval(tick,1000);
}
(async () => {
    try {
        if(!previewQuiz && !/^[a-f0-9]{32}$/.test(classId)) {
            document.getElementById('googleSignIn').hidden=true;
            throw new Error('Open the class-specific quiz link your teacher posted in Google Classroom.');
        }
        const response = previewQuiz?{ok:true,json:async()=>({...previewQuiz,name:'Student preview',email:'',className:'Preview — answers are not submitted',questions:previewQuiz.questions.map(q=>({...q,maxPoints:QuizScoring.maxPoints(q),responseCount:QuizScoring.responseCount(q)}))})}:await fetch(ACCOUNT_API+'&action=student&compactPictures=1&classId='+encodeURIComponent(classId));
        const identity=QuizPicture.unpack(await response.json());
        if(!response.ok)throw new Error(identity.error || 'Sign in with Google to continue.');
        ungraded=identity.gradingMode==='ungraded';
        questions=ungraded?identity.questions.map(q=>({...q,extraCredit:false})):identity.questions;
        if(ungraded){document.getElementById('gradingDescription').textContent='This is a no grade quiz.';document.getElementById('gradingReviewDescription').textContent='After submitting, you can review your answers.';}
        document.querySelector('h1').textContent=identity.title;document.title=identity.title+' | PP Quiz';
        document.getElementById('quizSummary').textContent=questions.filter(q=>q.type!=='section').length+' questions'+(ungraded?' · No grade quiz':' · '+questions.filter(q=>!q.extraCredit && !q.thrownOut).reduce((n,q)=>n+(q.maxPoints ?? q.points),0)+' regular points · '+questions.filter(q=>q.extraCredit).reduce((n,q)=>n+(q.maxPoints ?? q.points),0)+' extra-credit points');
        document.getElementById('durationDescription').textContent=identity.durationMinutes===null?'No time limit.':'Time limit: '+identity.durationMinutes+' minutes. The timer continues if you leave this page.';
        document.getElementById('timedNotice').hidden=identity.durationMinutes===null;
        forwardOnlyFrom=identity.forwardOnlyFrom ?? null;document.getElementById('checkpointText').textContent=identity.checkpointMessage || '';
        isClassTeacher=identity.isClassTeacher===true;
        if(isClassTeacher)document.getElementById('attemptRule').textContent='Teacher practice: you may take this quiz as many times as you want.';
        DRAFT='penina-custom:'+quizId+':'+identity.sub+':'+classId;
        document.getElementById('googleLogin').hidden=true;
        document.getElementById('studentIdentity').textContent=identity.name+' · '+identity.email+' · '+identity.className;
        form.elements.studentName.value=identity.name;form.elements.studentEmail.value=identity.email;
        try { saved = JSON.parse((previewQuiz?sessionStorage:localStorage).getItem(previewQuiz?previewKey+':progress':DRAFT)) || {}; } catch (_) {}
        let number=0;
        document.getElementById('questions').innerHTML=questions.map((q,i)=>q.type==='section'?`<section class="card section-page" data-question="${i}" hidden>${sectionContent(q)}</section>`:`<section class="card ${q.extraCredit?'extra-credit':''}" data-question="${i}" hidden><p class="number">Question ${++number}${ungraded?'':`${q.extraCredit?' · Extra credit (optional)':q.thrownOut?' · Optional · Earns base points':''} · ${q.maxPoints ?? q.points} point${(q.maxPoints ?? q.points)===1?'':'s'}${(q.type==='order' || q.type==='multi') && !q.perResponseCredit?' · All or nothing':q.scoringMode==='response'?' · '+q.points+' per correct response':q.scoringMode==='proportional'?' · Partial credit by correct response':''}`}</p><h2 class="prompt" dir="${q.direction}">${q.type==='gaps'?'Fill in the blanks':esc(q.prompt)}</h2>${q.type==='recording'?QuizRecording.content(q):''}${q.image?QuizPicture.render(q):''}${QuizQuestionAudio.render(q)}${controls(q,i)}</section>`).join('');
        restoreAnswers();
        recorder=QuizRecording.bind({root:form,request,session:()=>({key:previewQuiz?previewKey:DRAFT,id:saved.id,token:saved.attempt?.token,preview:!!previewQuiz,expired}),canEdit:i=>!!saved.attempt && !expired && !moving && !preparing && !sending && !submission && i>lockedThrough,changed:snapshot});
        QuizRecording.bindPlayback(document.getElementById('answerFeedback'),(i,reference)=>recorder.load(i,reference));
        for(const select of form.querySelectorAll('.ordering select'))sizeOrderWord(select);
        form.hidden = false; status.textContent = 'Your work is saved on this browser as you go.';
        if (saved.submission) { submission = saved.submission; showReceipt(); }
        else if(saved.attempt) await enterQuiz();
    } catch (error) { status.textContent = error.message; }
})();
form.addEventListener('input',snapshot);
document.getElementById('start').addEventListener('click',async()=>{
    if(!previewQuiz && (!form.elements.studentName.reportValidity() || !form.elements.studentEmail.reportValidity())) return;
    const button=document.getElementById('start');button.disabled=true;
    saved.id ||= Array.from(crypto.getRandomValues(new Uint8Array(16)), b=>b.toString(16).padStart(2,'0')).join('');snapshot();
    try {
        saved.attempt=await request({action:'start',id:saved.id,email:form.elements.studentEmail.value.trim()});
        saved.id=saved.attempt.id;store();await enterQuiz();
    } catch(error) {status.textContent=error.message;}
    finally {button.disabled=false;}
});
async function submitQuiz() {
    if(sending || submission || !saved.attempt || moving || preparing) return;
    preparing=true;recorder?.refresh();
    try{await recorder?.flush();if(expired){saved.expiredAnswers=questions.map(answer);store();}}
    catch(error){document.getElementById('submissionStatus').textContent=error.message+' Retry saving your recording, then submit again.';return;}
    finally{preparing=false;recorder?.refresh();}
    if(!expired) {
        for(let i=0;i<questions.length;i++) if(incomplete(i)) {
            navigate(i);status.textContent=questions[i].type==='match'?'Make at least '+questions[i].responseCount+' matches before submitting. Leave distractor terms unmatched.':'Complete this question before submitting, and use each ordering item only once.';
            form.querySelector(`[data-question="${i}"] input, [data-question="${i}"] textarea, [data-question="${i}"] select`)?.focus(); return;
        }
        if(!document.getElementById('reviewed').checked) {document.getElementById('reviewed').reportValidity();return;}
    }
    const button = document.getElementById('submit'), message = document.getElementById('submissionStatus');
    sending=true;button.disabled = true; message.textContent = 'Saving your answers…';
    const record = {action:'submit',token:saved.attempt.token,id:saved.id,name:form.elements.studentName.value.trim(),email:form.elements.studentEmail.value.trim(),answers:expired?saved.expiredAnswers:questions.map(answer)};
    try {
        const result=await request(record);if(!result.accepted) throw new Error('Your quiz was not saved.');
        submission = {...record,answers:result.answers,submittedAt:result.submittedAt,automatic:result.automatic,classroom:result.classroom};
        delete submission.token; saved.submission = submission; store(); showReceipt();
    } catch(error) {message.textContent=error.message+' Your answers remain saved here. Try submitting again.';message.className='warning';}
    finally {sending=false;button.disabled = false;}
}
form.addEventListener('submit',event=>{event.preventDefault();submitQuiz();});
async function moveWithRecording(action){
    if(preparing || moving || sending || expired)return;
    preparing=true;recorder?.refresh();
    try{await recorder?.flush();if(!expired)await action();}
    catch(error){status.textContent=error.message+' Save the recording before continuing.';}
    finally{preparing=false;recorder?.refresh();if(expired)submitQuiz();}
}
document.getElementById('previous').addEventListener('click',()=>moveWithRecording(()=>navigate(page-1)));
document.getElementById('next').addEventListener('click',()=>moveWithRecording(()=>forwardOnly?advance(page):navigate(page+1)));
document.getElementById('confirmCheckpoint').addEventListener('click',()=>moveWithRecording(()=>advance(forwardOnlyFrom-1)));
document.getElementById('reviewEarlier').addEventListener('click',()=>moveWithRecording(()=>navigate(0)));
document.getElementById('newStudent').addEventListener('click',async()=>{
    if(previewQuiz){sessionStorage.removeItem(previewKey+':progress');location.reload();return;}
    await fetch(ACCOUNT_API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'logout'})});location.reload();
});
document.getElementById('googleSignIn').addEventListener('click',async()=>{
    const button=document.getElementById('googleSignIn');button.disabled=true;
    try {
        const response=await fetch(ACCOUNT_API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'login',role:'student',classId})});
        const result=await response.json();if(!response.ok)throw new Error(result.error);
        location.assign(result.url);
    }catch(error){status.textContent=error.message;button.disabled=false;}
});

document.getElementById('repeatQuiz').addEventListener('click',()=>{
    if(!isClassTeacher)return;
    localStorage.removeItem(DRAFT);location.reload();
});

function sizeOrderWord(select) {
    if(select.closest('.ordering'))select.parentElement.classList.toggle('long-word',select.value.replace(/[\u0591-\u05bd\u05bf-\u05c7]/g,'').length>12);
}
let draggedWord='';
form.addEventListener('dragstart',event=>{
    if(event.target.matches('.word')){draggedWord=event.target.textContent;event.dataTransfer.setData('text/plain',draggedWord);}
});
form.addEventListener('dragover',event=>{if(event.target.matches('.sentence select') && !expired)event.preventDefault();});
form.addEventListener('drop',event=>{
    if(!event.target.matches('.sentence select') || expired)return;
    event.preventDefault();
    if([...event.target.options].some(option=>option.value===draggedWord)){event.target.value=draggedWord;snapshot();}
    draggedWord='';
});
form.addEventListener('change',event=>{
    const section=event.target.closest('[data-question]');
    if(!section || event.target.tagName!=='SELECT')return;
    for(const other of section.querySelectorAll('.ordering select'))if(other!==event.target && event.target.value && other.value===event.target.value)other.value='';
    for(const select of section.querySelectorAll('select'))sizeOrderWord(select);
    snapshot();
});

QuizInteractions.bind(form,snapshot,i=>!expired && !moving && i>lockedThrough);

const loadTeacherAudio=QuizQuestionAudio.bind(document,async record=>{
    if(!previewQuiz)return request(record);
    const response=await fetch('/api/game-scores?game=quiz-builder',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(record),signal:AbortSignal.timeout(45000)});
    const result=await response.json();if(!response.ok)throw Error(result.error || 'The teacher recording could not be loaded.');return result;
});
