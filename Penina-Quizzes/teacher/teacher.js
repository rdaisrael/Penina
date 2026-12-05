'use strict';
const $=id=>document.getElementById(id),API='/api/game-scores?game=quiz-account';
let assignments=[],archivedAssignments=[],archivesLoaded=false;
async function request(action,body){const r=await fetch(API+(body?'':'&action='+action),body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,action})}:{});const data=await r.json();if(!r.ok){const e=Error(data.error||'Please try again.');e.status=r.status;throw e;}return data;}
function assignmentCount(assignment){
    const ungraded=assignment.gradingMode==='ungraded',count=ungraded?assignment.unreviewedCount:assignment.ungradedCount;
    if(assignment.state==='DRAFT' || count===0)return null;
    const badge=document.createElement('span');
    badge.className='assignment-count';
    if(Number.isInteger(count) && count>0){
        badge.textContent=count+(ungraded?' unviewed submission':' ungraded submission')+(count===1?'':'s');
        badge.classList.toggle('needs-grading',count>0);
    }else badge.textContent=(ungraded?'Unviewed':'Ungraded')+' count unavailable';
    return badge;
}
function inArchiveRange(assignment,range,now){
    const posted=Date.parse(assignment.postedAt);
    if(!Number.isFinite(posted))return range==='undated';
    const age=now-posted;
    const day=86400000;
    return range==='older'?age>90*day:age>=0 && age<=Number(range)*day;
}
function render(archived=false){const list=$(archived?'archivedAssignments':'assignments');list.replaceChildren();const selected=$('classFilter').value;const range=archived && $('archiveRange').value;if(archived && !range)return;const now=Date.now();const items=(archived?archivedAssignments:assignments).filter(a=>(!selected||a.courseId===selected) && (!archived || inArchiveRange(a,range,now)));for(const a of items){const link=document.createElement('a');link.className='assignment-review';const url=new URL(a.quiz.startsWith('custom-')?'../custom/teacher.html':'../'+a.quiz+'/teacher.html',location.href);if(a.quiz.startsWith('custom-'))url.searchParams.set('quiz',a.quiz);url.searchParams.set('mode',a.state==='DRAFT'?'assign':'review');url.searchParams.set('course',a.courseId);url.searchParams.set('class',a.classId);link.href=url.href;const title=document.createElement('strong');title.textContent=a.title;const detail=document.createElement('span');detail.textContent=a.className+(a.state==='DRAFT'?' · Classroom draft — not posted yet':a.state==='UNKNOWN'?' · Classroom status unavailable':'')+(a.state==='DRAFT'?' · Review & publish draft →':' · Review student work →');link.append(title,detail);const count=assignmentCount(a);if(count)link.append(count);const card=document.createElement('div');card.className='assignment';card.append(link);if(a.quiz.startsWith('custom-') && a.gradingMode!=='ungraded'){const edit=document.createElement('button');edit.type='button';edit.className='edit-points';edit.textContent='Edit Potential Points';edit.setAttribute('aria-label','Edit Potential Points for '+a.title);edit.onclick=()=>openPoints(a.quiz);card.append(edit);}const archive=document.createElement('button');archive.type='button';archive.className='archive-quiz';archive.textContent=archived?'Restore':'Archive';archive.setAttribute('aria-label',(archived?'Restore ':'Archive ')+a.title+' · '+a.className);archive.onclick=()=>setArchived(a,!archived,archive);card.append(archive);list.append(card);}if(!items.length){const p=document.createElement('p');p.textContent=archived?'No archived quizzes match this date range and class.':'No active quizzes for this class. Archived quizzes are available below.';list.append(p);}}
async function load(){const button=$('refresh');button.disabled=true;$('status').textContent='Loading your assignments…';try{const data=await request('assignments&submissionCounts=true');assignments=data.assignments;const selected=$('classFilter').value;$('classFilter').replaceChildren(new Option('All classes',''));const classes=new Map([...assignments,...(archivesLoaded?archivedAssignments:[])].map(a=>[a.courseId,a.className]));for(const [id,name] of [...classes].sort((a,b)=>a[1].localeCompare(b[1],undefined,{sensitivity:'base',numeric:true})))$('classFilter').add(new Option(name,id));if(classes.has(selected))$('classFilter').value=selected;render();$('status').textContent='';}catch(e){$('status').textContent=e.message;}finally{button.disabled=false;}}
$('logout').onclick=async()=>{try{await request('logout',{});location.replace('./');}catch(e){$('status').textContent=e.message;}};
$('refresh').onclick=async()=>{await load();archivesLoaded=false;if($('archivedQuizzes').open && $('archiveRange').value)await loadArchives();};$('classFilter').onchange=()=>{render();if(archivesLoaded)render(true);};
window.addEventListener('pageshow',event=>{if(event.persisted && !$('correct').hidden)$('refresh').onclick();});
async function loadArchives(){
    $('archiveStatus').textContent='Loading archived quizzes…';
    try{const data=await request('assignments&archived=true&submissionCounts=true');archivedAssignments=data.assignments;archivesLoaded=true;const known=new Set([...$('classFilter').options].map(option=>option.value));for(const a of archivedAssignments){if(!known.has(a.courseId)){$('classFilter').add(new Option(a.className,a.courseId));known.add(a.courseId);}}render(true);$('archiveStatus').textContent='';}
    catch(error){$('archiveStatus').textContent=error.message;}
}
$('archivedQuizzes').addEventListener('toggle',()=>{if($('archivedQuizzes').open && $('archiveRange').value && !archivesLoaded)loadArchives();});
$('archiveRange').onchange=()=>{
    if(!$('archiveRange').value || archivesLoaded)render(true);
    else loadArchives();
};
async function setArchived(assignment,archived,button){
    button.disabled=true;
    try{
        await request('archive-assignment',{classId:assignment.classId,archived});
        assignments=assignments.filter(a=>a.classId!==assignment.classId);
        archivedAssignments=archivedAssignments.filter(a=>a.classId!==assignment.classId);
        (archived?archivedAssignments:assignments).push(assignment);
        render();if(archivesLoaded)render(true);
        $('status').textContent=archived?'Quiz archived. Find it under Show Archived Quizzes.':'Quiz restored to active quizzes.';
    }catch(error){$('status').textContent=error.message;button.disabled=false;}
}

(async()=>{try{const user=await request('teacher');const parts=String(user.name||'').trim().split(/\s+/).filter(Boolean),title=/^(mr|mrs|ms|miss|mx|dr|prof|professor|rabbi|rav|reb|rebbe|rebbetzin|rebbitzen|morah|mora|moreh|chazzan|cantor)\.?$/i;const display=title.test(parts[0]||'')&&parts.length>1?parts[0]+' '+parts[parts.length-1]:(parts[0]||'');$('account-greeting').textContent='Welcome'+(display?' '+display:'');$('teacher-account').hidden=false;$('identity').textContent='USER '+user.userId+' · '+user.email;document.querySelectorAll('[data-app-access]').forEach(el=>{el.hidden=!(user.apps || []).includes(el.dataset.appAccess);});$('status').textContent='';if((user.apps || []).includes('quizzes') && new URLSearchParams(location.search).get('view')==='correct'){$('correct').hidden=false;await load();}else $('home').hidden=false;}catch(e){if(e.status===401||e.status===403){location.replace('/');}else $('status').textContent=e.message;}})();

let pointsQuiz=null,pointsBusy=false;
async function pointsRequest(action,body){const response=await fetch('/api/game-scores?game=quiz-builder',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...body})});const data=await response.json();if(!response.ok)throw Error(data.error || 'Potential points could not be saved.');return data;}
function classroomPointsStatus(result){
    if(!result)return 'Classroom sync status is unavailable. Save again to retry.';
    if(result.warning)return result.warning;
    const count=result.updated+result.unchanged;
    const success=count?'Classroom points possible: '+result.maxPoints+' in '+count+' linked assignment'+(count===1?'':'s')+'.':'No linked Classroom assignments were updated.';
    return success+(result.failures?.length?' Could not update: '+result.failures.map(f=>f.className+': '+f.message).join(' ')+' Save again to retry.':'');
}
function pointsValues(){const modes=[...$('pointsQuestions').querySelectorAll('select.scoring-mode')];return [...$('pointsQuestions').querySelectorAll('input[type=number]')].map((input,i)=>Math.round(Number(input.value)*(modes[i]?.value==='response'?(pointsQuiz.questions[i].responseCount || 1):1)*1e8)/1e8);}
function pointCategories(){
    return [...$('pointsQuestions').querySelectorAll('fieldset.point-category')].map(group=>{
        const checked=group.querySelector('input:checked');
        return checked?.value || 'regular';
    });
}
function pointCategoryControls(q){
    const group=document.createElement('fieldset');
    group.className='point-category';
    const legend=document.createElement('legend');
    legend.textContent='How this question counts';
    group.append(legend);
    for(const [value,text,selected] of [['extra','Make extra credit',q.extraCredit],['out','Eliminate Question',q.thrownOut]]){
        const label=document.createElement('label');
        label.className='extra-credit-option';
        const input=document.createElement('input');
        input.type='checkbox';
        input.value=value;
        input.checked=selected===true;
        input.onchange=()=>{
            if(input.checked){
                for(const other of group.querySelectorAll('input'))if(other!==input)other.checked=false;
            }
            pointsTotal();
        };
        label.append(input,text);
        group.append(label);
    }
    return group;
}
function pointsTotal(){if(!pointsQuiz)return;let regular=0,extra=0;const categories=pointCategories();pointsValues().forEach((n,i)=>{const value=n||0;if(categories[i]==='extra')extra+=value;else if(categories[i]==='regular')regular+=value;});$('pointsTotal').textContent=regular+' regular points possible · '+extra+' extra-credit points';}
function pointsAnswerKey(q){
    const panel=document.createElement('div');panel.className='points-answer-key';
    const heading=document.createElement('h3');heading.textContent=['text','recording'].includes(q.type)?'Model answer':'Correct answers';panel.append(heading);
    const summary=document.createElement('p');summary.className='points-answer-count';panel.append(summary);
    if(q.type==='text' || q.type==='recording'){
        summary.textContent=(q.type==='recording'?'Recorded answer':'Written response')+(q.type==='text' && q.correctionMode==='computer'?' · computer corrected':' · teacher graded');
        const answer=document.createElement('p');answer.className='points-answer-text';answer.dir='auto';answer.textContent=q.answer || 'No model answer provided.';panel.append(answer);return panel;
    }
    const answers=Array.isArray(q.answer)?q.answer:[];
    const entries=answers.map((answer,index)=>({answer,index})).filter(entry=>entry.answer!=='');
    const count=entries.length;
    summary.textContent=q.type==='order'?count+' items in the correct order':q.type==='gaps'?count+' blank'+(count===1?'':'s')+' to complete':q.type==='match'?count+' correct match'+(count===1?'':'es'):count+' correct answer'+(count===1?'':'s');
    if(q.type==='gaps' && q.wordBank===false)summary.textContent+=' · teacher graded';
    if(!count){const empty=document.createElement('p');empty.textContent='No answer key provided.';panel.append(empty);return panel;}
    const list=document.createElement('ol');
    entries.forEach(({answer,index})=>{const item=document.createElement('li');item.dir='auto';item.textContent=q.type==='match'?(q.items?.[index] || 'Item '+(index+1))+': '+answer:answer;list.append(item);});
    panel.append(list);return panel;
}
async function openPoints(id){pointsQuiz=null;$('pointsForm').reset();$('pointsQuestions').replaceChildren();$('pointsTotal').textContent='';$('pointsQuiz').textContent='';$('pointsStatus').textContent='Loading potential points…';$('savePoints').disabled=true;$('closePoints').textContent='Cancel';$('pointsDialog').showModal();pointsBusy=true;
try{const quiz=await pointsRequest('load-points',{id});pointsQuiz=quiz;$('pointsQuiz').textContent=quiz.title;quiz.questions.forEach((q,i)=>{const row=document.createElement('div');row.className='points-question';const label=document.createElement('label');label.textContent='Question '+(i+1)+': '+q.prompt;label.dir='auto';const input=document.createElement('input');input.type='number';input.min='0.00000001';input.max='5000';input.step='any';input.required=true;input.value=q.potentialPoints/(q.scoringMode==='response'?(q.responseCount || 1):1);input.setAttribute('aria-label','Potential points for question '+(i+1));input.oninput=pointsTotal;input.onkeydown=event=>{if(event.key==='ArrowUp'||event.key==='ArrowDown')event.preventDefault();};input.addEventListener('wheel',event=>event.preventDefault(),{passive:false});const settings=document.createElement('div');const modeLabel=document.createElement('label');modeLabel.textContent='Points apply to';const mode=document.createElement('select');mode.className='scoring-mode';mode.setAttribute('aria-label','Scoring mode for question '+(i+1));for(const [value,text] of [['total','Per question'],['response','Per correct answer'],...(q.scoringMode==='proportional'?[['proportional','Total divided across answers']]:[])]){const option=document.createElement('option');option.value=value;option.textContent=text;mode.append(option);}mode.value=q.scoringMode || 'total';mode.onchange=pointsTotal;modeLabel.append(mode);label.append(input);settings.append(label,modeLabel,pointCategoryControls(q));row.append(settings,pointsAnswerKey(q));$('pointsQuestions').append(row);});pointsTotal();$('pointsStatus').textContent='';$('savePoints').disabled=false;}catch(error){$('pointsStatus').textContent=error.message;}finally{pointsBusy=false;}}
$('closePoints').onclick=()=>{if(!pointsBusy)$('pointsDialog').close();};
$('pointsDialog').addEventListener('cancel',event=>{if(pointsBusy)event.preventDefault();});
$('pointsForm').onsubmit=async event=>{event.preventDefault();if(!pointsQuiz || pointsBusy || !$('pointsForm').reportValidity())return;const inputs=[...$('pointsQuestions').querySelectorAll('input'),...$('pointsQuestions').querySelectorAll('select')];const points=pointsValues(),categories=pointCategories(),scoringModes=[...$('pointsQuestions').querySelectorAll('select.scoring-mode')].map(select=>select.value);pointsBusy=true;$('savePoints').disabled=true;inputs.forEach(input=>input.disabled=true);$('pointsStatus').textContent='Saving potential points…';try{pointsQuiz=await pointsRequest('save-points',{id:pointsQuiz.id,revision:pointsQuiz.revision,points,scoringModes,extraCredit:categories.map(value=>value==='extra'),thrownOut:categories.map(value=>value==='out')});$('pointsStatus').textContent='Saved. Scoring-mode changes recalculate automatic scores. Teacher overrides and manual marks are unchanged. Review student work to send revised grades and emails. '+classroomPointsStatus(pointsQuiz.classroom);$('closePoints').textContent='Done';}catch(error){$('pointsStatus').textContent=error.message;}finally{pointsBusy=false;$('savePoints').disabled=false;inputs.forEach(input=>input.disabled=false);}};
