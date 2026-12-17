'use strict';
const $=id=>document.getElementById(id),names={section:'Title/Section Page',recording:'Recorded answer',text:'Written answer',choice:'Multiple choice',multi:'Multiple answers',gaps:'Fill in the blanks',order:'Ordering',match:'Matching'};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let quiz={title:'Untitled quiz',durationMinutes:null,questions:[]},dirty=false,busy=false,connected=false;
const status=message=>$('status').textContent=message;
function changed(){if(typeof clearQuestionConversionUndo==='function')clearQuestionConversionUndo();dirty=true;summary();if(typeof refreshVocabularyCoverage==='function')refreshVocabularyCoverage();status('Unsaved changes. Save your draft when ready.');}
function responseCount(q){return QuizScoring.responseCount(q);}
function maxPoints(q){return QuizScoring.maxPoints(q);}
function pointsHint(q){if(q.potentialPoints!==undefined)return `${q.potentialPoints} points possible; original answer-key awards are unchanged. A duplicate will use the revised total for new grading.`;if(q.scoringMode==='proportional')return `${q.points} total points divided across ${responseCount(q)} responses; partial scores rounded to two decimal places.`;return q.scoringMode==='response'?`${q.points} points × ${responseCount(q)} response${responseCount(q)===1?'':'s'} = ${maxPoints(q)} points maximum${q.type==='multi'?'. All correct choices and no incorrect choices are required for credit.':q.type==='order'?'. The entire sequence must be correct for credit.':''}`:`${q.points} points for the whole question`; }
function needsGeneration(){
    return !quiz.published && !!quiz.vocabulary?.rows.length && !quiz.questions.some(q=>q.type!=='section');
}
function sourceLabel(n){return n+' source item'+(n===1?'':'s')+' ready to generate';}
function summary(){
    if(needsGeneration()){
        $('summary').textContent=sourceLabel(quiz.vocabulary.rows.length);
        return;
    }
    const count=quiz.questions.filter(q=>q.type!=='section').length,sections=quiz.questions.length-count;$('summary').textContent=count+' question'+(count===1?'':'s')+(sections?' · '+sections+' title/section page'+(sections===1?'':'s'):'')+(quiz.gradingMode==='ungraded'?' · No grade quiz':' · '+quiz.questions.filter(q=>!q.extraCredit && !q.thrownOut).reduce((n,q)=>n+maxPoints(q),0)+' regular points · '+quiz.questions.filter(q=>q.extraCredit).reduce((n,q)=>n+maxPoints(q),0)+' extra-credit points');for(const article of $('questions').querySelectorAll('[data-index]')){const hint=article.querySelector('.scoring-hint');if(hint && quiz.questions[Number(article.dataset.index)])hint.textContent=pointsHint(quiz.questions[Number(article.dataset.index)]);}}
async function api(action,body={}){
    const payload=body.quiz?{...body,quiz:QuizPicture.pack(body.quiz)}:QuizPicture.pack(body);
    const json=JSON.stringify({...payload,action,compactPictures:true});
    if(new Blob([json]).size>4000000)throw Error('This request is too large. Use smaller pictures or fewer source items before saving or generating. Your current draft is unchanged.');
    const r=await fetch('/api/game-scores?game=quiz-builder',{method:'POST',headers:{'Content-Type':'application/json'},body:json,...(action.startsWith('question-audio-')?{signal:AbortSignal.timeout(45000)}:{})});
    const data=await r.json();
    if(!r.ok)throw Error(data.error || 'The request could not be completed.');
    if(data.quiz)data.quiz=QuizPicture.unpack(data.quiz);
    if(data.pictureRevision)return data;
    return QuizPicture.unpack(data);
}
async function run(fn){if(busy)return;busy=true;renderButtons();try{await fn();}catch(e){status(e.message);}finally{busy=false;renderButtons();}}
function renderQuizTools(){
    const hasQuestions=quiz.questions.length>0,hasSource=!!quiz.vocabulary?.rows.length;
    const empty=$('emptyQuestions');
    if(empty)empty.textContent=needsGeneration()?'Generate and edit questions or open Student preview to use your loaded items.':'Add a question below or load a set.';
    $('quizTools').hidden=!hasQuestions && !hasSource;
    const pending=needsGeneration();
    $('quizStage').textContent=pending?sourceLabel(quiz.vocabulary.rows.length):'Quiz questions';
    $('editQuestions').textContent=pending?'Generate and edit questions':quiz.published?'View questions':'Edit questions';
    $('editQuestions').disabled=busy;
    $('previewTop').hidden=!hasQuestions && !pending;
    $('previewTop').textContent=$('preview').textContent=pending?'Generate and open Student preview':'Student preview';
    $('previewTop').disabled=$('preview').disabled=busy;
    $('generatePreview').hidden=!pending;
    $('generatePreview').disabled=busy;
}
function renderButtons(){
    renderQuizTools();
    $('printQuiz').disabled=busy || !quiz.questions.length;if(typeof renderQuestionConversionUndo==='function')renderQuestionConversionUndo();if(typeof vocabularyButtons==='function')vocabularyButtons();for(const id of ['save','publish','add','new','duplicate','refresh','loadDraft','loadDraftBottom','refreshDrafts'])$(id).disabled=busy || (['save','publish','add'].includes(id) && quiz.published);for(const el of document.querySelectorAll('#library [data-id],#draftLibrary [data-draft-id]'))el.disabled=busy;const previous=quiz.questions.at(-1);$('reuseChoices').disabled=busy || !!quiz.published || !previous || !['choice','multi'].includes(previous.type);$('save').disabled ||= !connected;$('publish').disabled ||= !connected;$('title').disabled=!!quiz.published || busy;$('duration').disabled=!!quiz.published || busy || quiz.durationMinutes===null;for(const id of ['gradingMode','timing','checkpoint','checkpointMessage'])$(id).disabled=!!quiz.published || busy;for(const el of $('questions').querySelectorAll('input,textarea,select,button'))el.disabled=!!quiz.published || busy;for(const el of $('questions').querySelectorAll('[data-action="add-marker"]')){const q=quiz.questions[Number(el.closest('[data-index]').dataset.index)];el.disabled ||= (q.image?.markers?.length || q.image?.targets?.length || 0)>=5;}TeacherAudio.refresh();}
function options(q,value,blank=true){return (blank?'<option value="">Choose an answer</option>':'')+q.choices.map(c=>`<option value="${esc(c)}" ${c===value?'selected':''}>${esc(c || '(Empty choice)')}</option>`).join('');}
function prepareQuestion(q){
    if(q.type==='order' && !q.answer.length)q.answer=[...q.choices];
    if(q.type==='match' && !q.pairs)q.pairs=[...q.items.map((v,j)=>[v,q.answer[j]||'']),...q.choices.filter(v=>v && !q.answer.includes(v)).map(v=>['',v])];
    if(q.type==='gaps'){if(q.sentence===undefined){let j=0;q.sentence=q.prompt.replace(/___/g,()=> '<<'+(q.answer[j++]||'')+'>>');}q.distractors ??= q.choices.filter(v=>!q.answer.includes(v));}
}
function syncQuestion(q){
    if(q.type==='match'){const terms=q.pairs.filter(p=>p[0].trim());q.items=terms.map(p=>p[0]);q.answer=terms.map(p=>p[1]);q.choices=[...new Set(q.pairs.map(p=>p[1]).filter(Boolean))];}
    if(q.type==='gaps'){q.answer=[];q.prompt=q.sentence.replace(/<<([^<>]+)>>/g,(_,v)=>{q.answer.push(v.trim());return '___';});q.choices=[...new Set([...q.answer,...q.distractors])];q.wordBank=true;}
}
const pictureMarkerSelection=new WeakMap();
function selectedPictureMarker(q){return Math.min(pictureMarkerSelection.get(q) ?? q.markerIndex ?? 0,Math.max(0,(QuizPicture.markerLocations(q).length||1)-1));}
function focusPicture(q){
    const frame=$('questions').querySelector(`[data-index="${quiz.questions.indexOf(q)}"] [data-picture-target]`);
    if(frame){frame.focus({preventScroll:true});frame.scrollIntoView({block:'center'});}
}
function renderPictureMarkerActions(q,selected=selectedPictureMarker(q)){
    if(!q.image)return '';
    const markers=QuizPicture.markerLocations(q),numbered=!!q.image.markers;
    return `<div class="picture-actions"><button type="button" data-action="add-marker" ${markers.length>=5?'disabled':''}>＋ Add marker</button>${!q.pictureGroup && markers.length?`<label>Marker to move<select data-picture-marker>${markers.map((_,j)=>`<option value="${j}" ${j===selected?'selected':''}>Marker ${numbered?j+1:'ABCDE'[j]}</option>`).join('')}</select></label><button class="secondary" type="button" data-action="remove-marker">Remove selected marker</button>`:''}</div><p class="hint" data-picture-status role="status">${markers.length} of 5 markers. ${markers.length>=5?'Select a marker to move it.':'Add up to 5 markers to this question. Use Add marker, then click its location on the picture.'}</p>`;
}
function renderPictureTools(q){
    if(q.type==='section')return `<div class="picture-tools"><h3>Picture (optional)</h3><label>Upload / replace picture<input type="file" data-picture-file accept="image/png,image/jpeg,image/webp"></label><p class="hint">JPG, PNG, or WebP, up to 15 MB.</p>${QuizPicture.render(q)}${q.image?`<label>Picture description<input data-picture-alt maxlength="500" value="${esc(q.image.alt)}" placeholder="Describe the picture"></label><button class="secondary" type="button" data-action="remove-picture">Remove picture</button>`:''}</div>`;
    const selected=selectedPictureMarker(q),responseMode=q.pictureResponseMode || (q.image?.targets?'shared':'markers');
    const mode=q.image && q.pictureQuestion && q.type==='text' && !q.pictureGroup?`<label>Student answers<select data-picture-response><option value="markers" ${responseMode==='markers'?'selected':''}>One answer per marker</option><option value="shared" ${responseMode==='shared'?'selected':''}>One answer for the whole picture</option></select></label>${quiz.gradingMode==='ungraded'?'':'<p class="hint">Choose points per total question or per correct response above. Choose teacher or computer correction below.</p>'}`:'';
    return `<div class="picture-tools"><h3>${q.pictureQuestion?'Picture (required) &amp; optional targets':'Picture (optional)'}</h3><label>Upload / replace picture<input type="file" data-picture-file accept="image/png,image/jpeg,image/webp"></label><p class="hint">JPG, PNG, or WebP, up to 15 MB.</p>${mode}${renderPictureMarkerActions(q,selected)}${QuizPicture.render(q,true,selected)}${q.image?`<label>Picture description<input data-picture-alt maxlength="500" value="${esc(q.image.alt)}" placeholder="Describe the picture without giving away the answer"></label>${!q.pictureGroup&&!q.image.markers?'<button class="secondary" type="button" data-action="remove-picture">Remove picture</button>':''}`:''}</div>`;
}
function renderWrittenCorrection(q){
    const computer=q.correctionMode==='computer';
    const alternates=(values,marker)=>`<label>Alternate correct answers (one per line)<textarea data-alternate-answers="${marker}" dir="auto">${esc((values || []).join('\n'))}</textarea></label>`;
    return `<label>Correction<select data-field="correctionMode"><option value="teacher" ${!computer?'selected':''}>Manual correction by teacher</option><option value="computer" ${computer?'selected':''}>Computer correction</option></select></label>${computer?'<p class="hint">Answers must match the correct answer or an alternate. Capitalization and extra spaces are ignored; spelling and punctuation must match.</p>':''}`+(q.pictureResponseMode==='markers' && q.image?.markers?q.image.markers.map((_,j)=>`<label>${computer?'Correct':'Model'} answer for marker ${j+1}<textarea data-picture-answer="${j}" maxlength="5000" dir="auto">${esc(q.pictureAnswers?.[j] || '')}</textarea></label>${computer?alternates(q.pictureAlternateAnswers?.[j],j):''}`).join(''):`<label>${computer?'Correct answer':'Model answer (optional)'}<textarea data-field="answer" maxlength="5000" dir="auto">${esc(q.answer)}</textarea></label>${computer?alternates(q.alternateAnswers,'shared'):''}`);
}
function renderQuestion(q,i){
    if(q.type==='section')return `<article class="question section-page" data-index="${i}"><div class="question-head"><strong>Title/Section Page</strong><button class="quiet" data-action="up" aria-label="Move section page up">↑</button><button class="quiet" data-action="down" aria-label="Move section page down">↓</button><button class="quiet" data-action="copy">Duplicate</button><button class="quiet" data-action="remove">Remove</button></div><div class="question-body"><label>Title (optional)<textarea data-field="prompt" maxlength="5000" dir="${q.direction}" placeholder="Enter a title or section heading…">${esc(q.prompt)}</textarea></label><label>Paragraph (optional)<textarea data-field="content" maxlength="10000" dir="${q.direction}" placeholder="Enter an introduction, passage, or instructions…">${esc(q.content || '')}</textarea></label><label>Reading direction<select data-field="direction"><option value="ltr" ${q.direction!=='rtl'?'selected':''}>Left to right</option><option value="rtl" ${q.direction==='rtl'?'selected':''}>Right to left (Hebrew)</option></select></label><p class="hint">Add text, a picture, or a teacher recording. Students review this page and continue; no answer or points are required.</p>${renderPictureTools(q)}${TeacherAudio.render(q)}</div></article>`;
    prepareQuestion(q);
    const ungraded=quiz.gradingMode==='ungraded';
    const extraCredit=!ungraded && q.extraCredit;
    const number=quiz.questions.slice(0,i+1).filter(q=>q.type!=='section').length;
    const choices=['choice','multi'].includes(q.type)?`<div><label>Choices</label><p class="hint">${ungraded?'Enter the available answers.':q.type==='choice'?'Mark the one correct answer.':'Check every correct answer. Students must select all correct choices and no incorrect choices for credit.'}</p>${q.choices.map((c,j)=>`<div class="choice"><input ${ungraded?'hidden':''} data-correct="${j}" aria-label="Correct choice ${j+1}" type="${q.type==='choice'?'radio':'checkbox'}" name="key${i}" ${q.answer.includes(c)&&c?'checked':''}><input data-choice="${j}" aria-label="Choice ${j+1}" value="${esc(c)}" dir="auto"><button type="button" data-remove-choice="${j}">×</button></div>`).join('')}<button type="button" data-action="choice-add">Add choice</button></div>`:'';
    const key=ungraded && ['text','recording'].includes(q.type)?'':q.type==='text'?renderWrittenCorrection(q):q.type==='recording'?`<label>Model answer<textarea data-field="answer" dir="auto">${esc(q.answer)}</textarea></label>`:q.type==='match'?`<p>Use 4–6 terms per matching question. Enter a term and its definition in each pair. Leave either side empty to make the other side a distractor.</p>${q.pairs.map((pair,j)=>`<div class="choice"><label>Term ${j+1}<input data-pair="${j}" data-side="0" value="${esc(pair[0])}" dir="auto"></label><label>Definition ${j+1}<input data-pair="${j}" data-side="1" value="${esc(pair[1])}" dir="auto"></label><button type="button" data-remove-pair="${j}">Remove pair</button></div>`).join('')}<button type="button" data-action="pair-add">Add term / definition pair</button>`:q.type==='order'?`<p>Enter the items in the correct order. ${ungraded?'Students place these items in order.':'Students must place the entire sequence correctly for credit; no partial credit is awarded.'}</p>${q.answer.map((v,j)=>`<label>Position ${j+1}<input data-position="${j}" value="${esc(v)}" dir="auto"></label><button type="button" data-remove-position="${j}">Remove position ${j+1}</button>`).join('')}<button type="button" data-action="position-add">Add position</button>`:q.type==='gaps'?`<p>Put &lt;&lt;answer&gt;&gt; around each answer in your sentence. Students drag the words below into the blanks.</p><label>Distractor words (one per line)<textarea data-distractors dir="auto">${esc(q.distractors.join('\n'))}</textarea></label>`:'';
    return `<article class="question ${extraCredit?'extra-credit':''}" data-index="${i}"><div class="question-head"><strong>${number}. ${q.pictureQuestion?'Picture question · '+names[q.type]+(q.markerIndex!==undefined?' · Marker '+(q.markerIndex+1):''):names[q.type]} <span class="extra-credit-badge" ${extraCredit?'':'hidden'}>Extra credit</span></strong><button class="quiet" data-action="up" aria-label="Move question ${number} up">↑</button><button class="quiet" data-action="down" aria-label="Move question ${number} down">↓</button><button class="quiet" data-action="copy">Duplicate</button>${QuizQuestionConversion.supported(q)?'<button class="quiet" data-action="change-type">Change type</button>':q.vocabularyGenerated?'<small>'+(q.type==='multi'?'Keep multiple answers together.':'Grouped items stay together. Choose individual formats in quiz settings to regenerate.')+'</small>':'' }${typeof canUndoQuestionConversion==='function' && canUndoQuestionConversion(q)?'<button class="quiet" data-action="undo-type">Undo type change</button>':''}<button class="quiet" data-action="remove">Remove</button></div><div class="question-body"><label>${q.type==='recording'?'Question / instructions':'Question'}<textarea data-field="prompt" maxlength="5000" dir="${q.direction}" placeholder="Write your question here…">${esc(q.type==='gaps'?q.sentence:q.prompt)}</textarea></label>${ungraded?'':`<label class="half-credit"><input type="checkbox" data-field="extraCredit" ${extraCredit?'checked':''}>Extra credit — adds bonus points without increasing the test total</label><label class="half-credit"><input type="checkbox" data-field="thrownOut" ${q.thrownOut?'checked':''}>Throw out — earned points count toward the base score without increasing the test total</label>`}<div class="q-settings">${ungraded?'':`<div class="points-setting">${q.potentialPoints!==undefined?`<label>Current points possible<input type="number" value="${q.potentialPoints}" readonly></label>`:''}<label>${q.potentialPoints!==undefined?'Original scoring points':'Points'}<input type="number" data-field="points" min="${q.allowHalfCredit?0.5:1}" max="5000" step="${q.allowHalfCredit?0.5:1}" value="${q.points}"></label><label class="half-credit"><input type="checkbox" data-field="allowHalfCredit" ${q.allowHalfCredit===true?'checked':''}>Allow half credit</label></div><fieldset class="scoring-mode"><legend>Points apply to</legend><label><input type="radio" name="scoring${i}" data-field="scoringMode" value="total" ${!['response','proportional'].includes(q.scoringMode)?'checked':''}>Pts. per total question</label><label><input type="radio" name="scoring${i}" data-field="scoringMode" value="response" ${q.scoringMode==='response'?'checked':''}>Pts. per correct response</label>${q.scoringMode==='proportional'?`<label><input type="radio" name="scoring${i}" data-field="scoringMode" value="proportional" checked>Total divided across responses</label>`:''}</fieldset>`}<fieldset><legend>Reading direction</legend><label><input type="radio" name="direction${i}" data-field="direction" value="ltr" ${q.direction==='ltr'?'checked':''}>Left to right</label><label><input type="radio" name="direction${i}" data-field="direction" value="rtl" ${q.direction==='rtl'?'checked':''}>Right to left (Hebrew)</label></fieldset></div>${ungraded?'':`<p class="hint scoring-hint">${esc(pointsHint(q))}</p>`}${q.type==='recording'?`<label>Recording time limit<select data-field="recordingMinutes">${QuizRecordingSettings.validMinutes(QuizRecordingSettings.minutes(q))?'':'<option value="" disabled selected>Choose a time limit</option>'}${QuizRecordingSettings.MINUTE_OPTIONS.map(minutes=>`<option value="${minutes}" ${minutes===QuizRecordingSettings.minutes(q)?'selected':''}>${minutes} minutes</option>`).join('')}</select></label><p class="hint">${QuizRecordingSettings.validMinutes(QuizRecordingSettings.minutes(q))?'':`Previously set to ${esc(QuizRecordingSettings.minutes(q))} minutes. ${quiz.published?'Duplicate this quiz to change its time limit.':'Choose 3, 5, or 10 minutes before saving.'} `}The quiz timer still applies.</p><label>Text for the student (optional)<textarea data-field="content" maxlength="10000" dir="${q.direction}" placeholder="Enter a passage to read or text to discuss…">${esc(q.content || '')}</textarea></label><p class="hint">Add text, a picture, or both. Students record an audio answer within your time limit, listen, and can record again before locking or submitting. ${ungraded?'You can review their recording.':'You award points and feedback.'}</p>`:''}${renderPictureTools(q)}${TeacherAudio.render(q)}${choices}${key}</div></article>`;
}
function render(){
    if(typeof renderVocabulary==='function')renderVocabulary();
    $('gradingMode').value=quiz.gradingMode || 'graded';
    $('gradingDescription').textContent=quiz.gradingMode==='ungraded'?'Students submit answers for you to review. This is a no grade quiz.':'Written answers default to teacher correction, with optional computer correction. Recorded answers are marked by you. Choose whether points apply to the whole question or to each correct response.';
    $('title').value=quiz.title;$('duration').value=quiz.durationMinutes ?? 60;$('timing').value=quiz.durationMinutes===null?'none':'timed';$('durationField').hidden=quiz.durationMinutes===null;
    if(quiz.forwardOnlyFrom>=quiz.questions.length)quiz.forwardOnlyFrom=null;
    $('checkpoint').innerHTML='<option value="">No checkpoint — students may go back</option>'+quiz.questions.slice(1).map((q,i)=>`<option value="${i+1}">Before ${q.type==='section'?'section page'+(q.prompt?' — '+esc(q.prompt):''):'question '+quiz.questions.slice(0,i+2).filter(q=>q.type!=='section').length}</option>`).join('');
    $('checkpoint').value=quiz.forwardOnlyFrom ?? '';$('checkpointMessageField').hidden=quiz.forwardOnlyFrom==null;
    $('checkpointMessage').value=quiz.checkpointMessage || 'Review your previous answers now. Beginning with the next question, you cannot return to previous questions. The rest of this quiz goes forward only.';$('badge').textContent=quiz.published?'PUBLISHED':'DRAFT';summary();
    $('questions').innerHTML=quiz.questions.map((q,i)=>(i===quiz.forwardOnlyFrom?'<section class="checkpoint-banner"><strong>Review checkpoint</strong><p>'+esc($('checkpointMessage').value)+'</p></section>':'')+renderQuestion(q,i)).join('') || '<p class="muted" id="emptyQuestions"></p>';
    $('assign').hidden=!quiz.published;if(quiz.published)$('assign').href='/Penina-Quizzes/custom/teacher.html?quiz='+encodeURIComponent(quiz.id)+'&mode=assign';renderButtons();
}
function libraryItems(quizzes,attribute='data-id'){
    return quizzes.map(q=>`<button type="button" class="library-item" ${attribute}="${esc(q.id)}"><span>${esc(q.title || 'Untitled quiz')}</span><small>${q.published?'Published':'Draft'} · ${!q.count && q.sourceCount?sourceLabel(q.sourceCount):q.count+' question'+(q.count===1?'':'s')}</small><strong class="library-action">${q.published?'View quiz':'Load draft'} →</strong></button>`).join('');
}
async function library(){
    const data=await api('list');connected=true;$('connect').hidden=true;$('account').textContent='Connected as '+data.email;
    $('library').innerHTML=libraryItems(data.quizzes) || '<p class="muted">No saved quizzes yet. Choose Save draft to keep your work here.</p>';
    const drafts=data.quizzes.filter(q=>!q.published);
    $('draftLibrary').innerHTML=libraryItems(drafts,'data-draft-id');
    $('draftLibraryStatus').textContent=drafts.length?drafts.length+' saved draft'+(drafts.length===1?'':'s')+' for '+data.email+'.':'No saved drafts for '+data.email+'. Choose Save draft to keep a quiz here.';
    renderButtons();
}
async function refreshDrafts(){
    $('draftLibrary').replaceChildren();$('draftLibraryStatus').textContent='Loading saved drafts…';
    try{await library();}catch(error){$('draftLibraryStatus').textContent=error.message;throw error;}
}
function openDrafts(){if(busy)return;$('draftDialog').showModal();run(refreshDrafts);}
$('loadDraft').onclick=openDrafts;$('loadDraftBottom').onclick=openDrafts;
$('refreshDrafts').onclick=()=>run(refreshDrafts);
$('closeDrafts').onclick=()=>$('draftDialog').close();
function leave(){return !dirty || confirm('Discard unsaved changes to this quiz?');}
async function loadSavedQuiz(id){
    if(busy || !leave())return;
    let loaded=false;
    await run(async()=>{
        try{
            const data=await api('load',{id});quiz=data.quiz;dirty=false;$('vocabularyPanel').open=false;render();
            $('draftDialog').close();status(quiz.published?'Published quiz. Duplicate it to create a revised version.':'Draft loaded.');
            $('title').scrollIntoView({block:'start'});loaded=true;
        }catch(error){if($('draftDialog').open)$('draftLibraryStatus').textContent=error.message;throw error;}
    });
    if(loaded && !quiz.published)$('title').focus({preventScroll:true});
}
$('library').addEventListener('click',e=>{const button=e.target.closest('[data-id]');if(button)loadSavedQuiz(button.dataset.id);});
$('draftLibrary').addEventListener('click',e=>{const button=e.target.closest('[data-draft-id]');if(button)loadSavedQuiz(button.dataset.draftId);});
$('new').onclick=()=>{if(busy || !leave())return;quiz={title:'',durationMinutes:null,questions:[]};for(const key of Object.keys(sessionStorage))if(key.startsWith('ppquiz-preview:'))sessionStorage.removeItem(key);dirty=false;$('vocabularyPaste').value='';$('vocabularyFile').value='';$('vocabularyStatus').textContent='';$('type').selectedIndex=0;render();status('Start by adding your first question.');};
$('duplicate').onclick=()=>{if(busy)return;quiz=structuredClone(quiz);quiz.questions=QuizScoring.duplicateQuestions(quiz.questions);delete quiz.pointsRevision;delete quiz.id;delete quiz.owner;delete quiz.updatedAt;quiz.published=false;quiz.title+=' (copy)';dirty=true;render();status('Copy created. Save it as a new draft.');};
$('title').oninput=e=>{quiz.title=e.target.value;changed();};$('duration').oninput=e=>{quiz.durationMinutes=Number(e.target.value);changed();};
$('gradingMode').onchange=e=>{quiz.gradingMode=e.target.value;if(quiz.gradingMode==='graded')for(const q of quiz.questions)if(q.type!=='section' && !(q.points>0))q.points=1;changed();render();};
$('timing').onchange=e=>{quiz.durationMinutes=e.target.value==='none'?null:60;changed();render();};
$('checkpoint').onchange=e=>{quiz.forwardOnlyFrom=e.target.value===''?null:Number(e.target.value);quiz.checkpointMessage=$('checkpointMessage').value;changed();render();};
$('checkpointMessage').oninput=e=>{quiz.checkpointMessage=e.target.value;changed();};
$('add').onclick=()=>{const pictureQuestion=$('type').value==='picture',type=pictureQuestion?'text':$('type').value;quiz.questions.push(type==='section'?{type,prompt:'',content:'',points:0,scoringMode:'total',direction:'ltr'}:{type,...(pictureQuestion?{pictureQuestion:true}:{}),prompt:'',points:1,scoringMode:'total',allowHalfCredit:false,direction:'ltr',answer:['text','recording'].includes(type)?'':[],...(type==='recording'?{content:'',recordingMinutes:QuizRecordingSettings.DEFAULT_MINUTES}:{}),...(!['text','recording'].includes(type)?{choices:['','']}: {}),...(type==='match'?{items:['','','','']}:{}),...(type==='gaps'?{wordBank:true}:{})});changed();render();$('questions').lastElementChild.querySelector('textarea').focus();};
$('reuseChoices').onclick=()=>{
    const previous=quiz.questions.at(-1);
    if(busy || quiz.published || !previous || !['choice','multi'].includes(previous.type))return;
    const {vocabularyGenerated,vocabularyTerms,...settings}=structuredClone(previous);
    quiz.questions.push({...settings,prompt:'',answer:[]});
    changed();render();$('questions').lastElementChild.querySelector('textarea').focus();
};
$('questions').addEventListener('input',e=>{
    const article=e.target.closest('[data-index]');if(!article || quiz.published)return;const q=quiz.questions[Number(article.dataset.index)],el=e.target;
    if(el.hasAttribute('data-picture-marker')){pictureMarkerSelection.set(q,Number(el.value));render();focusPicture(q);return;}
    if(el.hasAttribute('data-picture-response')){
        q.pictureQuestion=true;q.pictureResponseMode=el.value;delete q.markerIndex;
        if(!q.image.markers && (q.image.targets || q.image.marker)){q.image.markers=q.image.targets || [q.image.marker];q.image.marker=null;delete q.image.targets;}
        if(q.image.markers)q.pictureAnswers ||= q.image.markers.map((_,j)=>j===0?q.answer || '':'');
        changed();render();return;
    }
    if(el.hasAttribute('data-alternate-answers')){const values=el.value.split('\n');if(el.dataset.alternateAnswers==='shared')q.alternateAnswers=values;else{q.pictureAlternateAnswers ||= [];q.pictureAlternateAnswers=Array.from({length:q.image.markers.length},(_,j)=>q.pictureAlternateAnswers[j] || []);q.pictureAlternateAnswers[Number(el.dataset.alternateAnswers)]=values;}changed();return;}
    if(el.dataset.field==='correctionMode'){q.correctionMode=el.value;changed();render();return;}
    if(el.dataset.pictureAnswer!==undefined){q.pictureAnswers[Number(el.dataset.pictureAnswer)]=el.value;changed();return;}

    if(el.hasAttribute('data-picture-alt')){for(const item of QuizPicture.group(quiz.questions,q))item.image.alt=el.value;changed();return;}
    if(el.hasAttribute('data-picture-file') || el.hasAttribute('data-teacher-audio-file'))return;
    if(el.dataset.pair!==undefined){q.pairs[Number(el.dataset.pair)][Number(el.dataset.side)]=el.value;syncQuestion(q);changed();return;}
    if(el.dataset.position!==undefined){q.answer[Number(el.dataset.position)]=el.value;q.choices=[...q.answer];changed();return;}
    if(el.hasAttribute('data-distractors')){q.distractors=el.value.split('\n').map(v=>v.trim()).filter(Boolean);syncQuestion(q);changed();return;}
    if(q.type==='gaps' && el.dataset.field==='prompt'){q.sentence=el.value;syncQuestion(q);changed();return;}
    if(el.dataset.field==='wordBank'){q.wordBank=el.checked;if(q.wordBank)q.choices=[...new Set([...q.choices,...q.answer].filter(v=>v.trim()))];changed();render();return;}
    if(el.dataset.field){q[el.dataset.field]=el.type==='checkbox'?el.checked:['points','recordingMinutes'].includes(el.dataset.field)?Number(el.value):el.value;if(el.dataset.field==='allowHalfCredit'){const points=article.querySelector('[data-field=points]');points.min=el.checked?'0.5':'1';points.step=el.checked?'0.5':'1';}}
    else if(el.dataset.item!==undefined){q.items[Number(el.dataset.item)]=el.value;}
    else if(el.dataset.choice!==undefined){const j=Number(el.dataset.choice),old=q.choices[j];q.choices[j]=el.value;q.answer=q.answer.map(v=>v===old && old!==''?el.value:v);for(const select of article.querySelectorAll('select[data-answer]'))select.innerHTML=options(q,q.answer[Number(select.dataset.answer)]);}
    else if(el.dataset.correct!==undefined){const c=q.choices[Number(el.dataset.correct)];q.answer=q.type==='choice'?[c]:el.checked?[...q.answer.filter(v=>v!==c),c]:q.answer.filter(v=>v!==c);}
    else if(el.dataset.answer!==undefined){q.answer=Array.from({length:q.type==='match'?q.items.length:q.type==='order'?q.choices.length:q.prompt.split('___').length-1},(_,j)=>q.answer[j] || '');q.answer[Number(el.dataset.answer)]=el.value;}
    if(['extraCredit','thrownOut'].includes(el.dataset.field) && el.checked){
        const other=el.dataset.field==='extraCredit'?'thrownOut':'extraCredit';
        q[other]=false;article.querySelector('[data-field='+other+']').checked=false;
    }
    if(el.dataset.field==='direction')for(const field of article.querySelectorAll('[data-field=prompt],[data-field=content]'))field.dir=q.direction;
    const extraCredit=quiz.gradingMode!=='ungraded' && q.extraCredit===true;article.classList.toggle('extra-credit',extraCredit);const badge=article.querySelector('.extra-credit-badge');if(badge)badge.hidden=!extraCredit;
    changed();
});
$('questions').addEventListener('click',e=>{
    const button=e.target.closest('button'),article=e.target.closest('[data-index]');if(!button || !article || quiz.published || busy)return;const i=Number(article.dataset.index),q=quiz.questions[i],action=button.dataset.action;
    if(button.closest('.teacher-audio-tools'))return;
    if(action==='change-type'){openQuestionConversion(i);return;}
    if(action==='undo-type'){$('undoConversion').onclick();return;}
    if(action==='add-marker'){
        try{
            if(q.type==='text'){q.pictureQuestion=true;pictureMarkerSelection.set(q,QuizPicture.addQuestionMarker(q,quiz.questions));}
            else pictureMarkerSelection.set(q,QuizPicture.addTarget(q));
            changed();render();focusPicture(q);
        }catch(error){article.querySelector('[data-picture-status]').textContent=error.message;status(error.message);}return;
    }
    if(action==='remove-marker'){
        const selected=selectedPictureMarker(q);
        if(!confirm('Remove the selected marker'+(q.image.markers?' and its model answer':'')+'? Remaining markers will be relabeled.'))return;
        if(q.image.markers)QuizPicture.removeMarker(q,selected);else QuizPicture.removeTarget(q,selected);pictureMarkerSelection.set(q,Math.max(0,selected-1));changed();render();focusPicture(q);return;
    }
    if(action==='clear-marker'  && q.image)q.image.marker=null;
    if(action==='remove-picture'){delete q.image;delete q.pictureAnswers;delete q.pictureResponseMode;delete q.markerIndex;}
    if(action==='pair-add')q.pairs.push(['','']);
    if(button.dataset.removePair!==undefined)q.pairs.splice(Number(button.dataset.removePair),1);
    if(action==='position-add')q.answer.push('');
    if(button.dataset.removePosition!==undefined)q.answer.splice(Number(button.dataset.removePosition),1);
    if(q.type==='match')syncQuestion(q);
    if(q.type==='order')q.choices=[...q.answer];
    if(action==='remove'){if(!confirm('Remove this question?'))return;QuizPicture.removeQuestion(quiz.questions,q);}
    if(action==='copy')quiz.questions.splice(i+1,0,QuizPicture.copyQuestion(q));
    if(action==='up' && i>0)[quiz.questions[i-1],quiz.questions[i]]=[q,quiz.questions[i-1]];
    if(action==='down' && i<quiz.questions.length-1)[quiz.questions[i+1],quiz.questions[i]]=[q,quiz.questions[i+1]];
    if(action==='choice-add'){if(q.choices.length>=50){status('Use up to 50 choices.');return;}q.choices.push('');}
    if(button.dataset.removeChoice!==undefined){const j=Number(button.dataset.removeChoice),removed=q.choices.splice(j,1)[0];q.answer=['gaps','match','order'].includes(q.type)?q.answer.map(v=>v===removed?'':v):q.answer.filter(v=>v!==removed);}
    if(action==='item-add'){if(q.items.length>=6){status('Use 4–6 matching terms.');return;}q.items.push('');q.answer=Array.from({length:q.items.length},(_,j)=>q.answer[j] || '');}
    if(button.dataset.removeItem!==undefined){const j=Number(button.dataset.removeItem);q.items.splice(j,1);q.answer.splice(j,1);}
    if(action==='blanks')q.answer=Array.from({length:q.prompt.split('___').length-1},(_,j)=>q.answer[j] || '');
    changed();render();
});
$('questions').addEventListener('change',async e=>{
    if(!e.target.hasAttribute('data-picture-file') || busy || quiz.published)return;
    const q=quiz.questions[Number(e.target.closest('[data-index]').dataset.index)],file=e.target.files[0];if(!file)return;
    await run(async()=>{const image=await QuizPicture.read(file);QuizPicture.replaceImage(quiz.questions,q,image);changed();render();});
});
function placePictureMarker(e){
    const frame=e.target.closest('[data-picture-target]');if(!frame || busy || quiz.published)return;
    const q=quiz.questions[Number(frame.closest('[data-index]').dataset.index)];if(!q.image)return;
    let marker=QuizPicture.markerLocations(q)[selectedPictureMarker(q)] || {x:0.5,y:0.5};
    if(e.type==='keydown'){
        const movement={ArrowLeft:[-0.01,0],ArrowRight:[0.01,0],ArrowUp:[0,-0.01],ArrowDown:[0,0.01]}[e.key];if(!movement)return;e.preventDefault();marker={x:marker.x+movement[0],y:marker.y+movement[1]};
    }else{const bounds=frame.getBoundingClientRect();marker={x:(e.clientX-bounds.left)/bounds.width,y:(e.clientY-bounds.top)/bounds.height};}
    QuizPicture.setMarker(quiz.questions,q,{x:Math.max(0,Math.min(1,marker.x)),y:Math.max(0,Math.min(1,marker.y))},selectedPictureMarker(q));
    for(const item of QuizPicture.group(quiz.questions,q)){
        const figure=$('questions').querySelector(`[data-index="${quiz.questions.indexOf(item)}"] .quiz-picture`);if(figure)figure.outerHTML=QuizPicture.render(item,true,selectedPictureMarker(item));
    }
    changed();
    if(e.type==='keydown')$('questions').querySelector(`[data-index="${quiz.questions.indexOf(q)}"] [data-picture-target]`).focus();
}
$('questions').addEventListener('click',placePictureMarker);$('questions').addEventListener('keydown',placePictureMarker);
async function save(){TeacherAudio.ready();status('Saving draft…');const data=await api('save',{id:quiz.id,quiz});quiz=data.quiz;dirty=false;render();status('Draft saved.');await library();}
$('save').onclick=()=>run(save);$('refresh').onclick=()=>run(library);
$('publish').onclick=()=>$('publishDialog').showModal();$('cancelPublish').onclick=()=>$('publishDialog').close();
$('confirmPublish').onclick=()=>{if(busy)return;$('publishDialog').close();run(async()=>{await save();quiz=(await api('publish',{id:quiz.id})).quiz;dirty=false;render();status('Published. Open teacher tools to assign this quiz to a class.');await library();});};
$('connect').onsubmit=async e=>{e.preventDefault();const button=e.target.querySelector('button[type="submit"]');button.disabled=true;try{const r=await fetch('/api/game-scores?game=quiz-account',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'login',role:'teacher',builder:true,password:e.target.elements.password.value})});const data=await r.json();if(!r.ok)throw Error(data.error);if(dirty && !confirm('Connecting will leave this page. Copy any unsaved questions before continuing. Continue?'))return;location.assign(data.url);}catch(err){$('account').textContent=err.message;}finally{button.disabled=false;}};
$('editQuestions').onclick=()=>{
    if(needsGeneration())return generateVocabularyQuestions();
    $('vocabularyPanel').open=false;
    $('questions').focus({preventScroll:true});
    $('questions').scrollIntoView({block:'start'});
};
$('generatePreview').onclick=$('previewTop').onclick=$('preview').onclick=async()=>{
    if(busy)return;
    if(needsGeneration() && !await generateVocabularyQuestions())return;
    if(!quiz.questions.length){
        status('Add a question or load a set before opening Student preview.');
        return;
    }
    try{
        TeacherAudio.ready();
        const key='ppquiz-preview:'+crypto.randomUUID();
        const url='/Penina-Quizzes/custom/?preview='+encodeURIComponent(key);
        const snapshot=JSON.stringify(QuizPicture.pack({...quiz,vocabulary:undefined}));
        // Each new tab inherits a separate copy. Don't accumulate picture data in the builder.
        for(const old of Object.keys(sessionStorage))if(old.startsWith('ppquiz-preview:'))sessionStorage.removeItem(old);
        try{
            sessionStorage.setItem(key,snapshot);
            if(window.open(url,'_blank'))return;
        }catch(error){
            if(error.name!=='QuotaExceededError')throw error;
        }finally{sessionStorage.removeItem(key);}
        // A blocked popup or full storage can still use the student page in this tab.
        window.inlineQuizPreview={key,snapshot};
        $('previewQuestions').src=url;
        $('previewDialog').showModal();
    }catch(error){status(error.message);}
};
$('previewDialog').onclose=()=>{
    $('previewQuestions').removeAttribute('src');
    if(window.inlineQuizPreview)sessionStorage.removeItem(window.inlineQuizPreview.key+':progress');
    delete window.inlineQuizPreview;
};
$('printQuiz').onclick=()=>{if(busy)return;try{QuizPrint.open(quiz);}catch(error){status(error.message);}};
$('closePreview').onclick=()=>$('previewDialog').close();
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
TeacherAudio.bind();render();library().then(async()=>{
    const draft=new URLSearchParams(location.search).get('draft');
    if(draft && /^custom-[a-f0-9]{32}$/.test(draft))await loadSavedQuiz(draft);
}).catch(e=>{$('account').textContent=e.message;renderButtons();});
