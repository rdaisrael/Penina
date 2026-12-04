'use strict';
const round=n=>Math.round(n*100)/100;
function breakdown(grading,quizId){
    if(grading.pending || !Number.isFinite(grading.total))return null;
    if(grading.paper){
        const {baseScore:base,extraScore:extra,total,baseMax:max}=grading;
        if(![base,extra,total,max].every(Number.isFinite) || base<0 || extra<0 || Math.abs(base+extra-total)>0.011)return null;
        return {base,extra,total,max,savedAt:grading.savedAt || null};
    }
    const items=[...(grading.automatic || []),...(grading.manual || [])];
    if(!items.length || items.some(q=>!Number.isFinite(q.score)))return null;
    const extra=round(items.filter(q=>q.extraCredit===true || (quizId==='gemara-6-wl-2' && q.index>=12)).reduce((n,q)=>n+q.score,0));
    const base=round(items.reduce((n,q)=>n+q.score,0)-extra);
    if(Math.abs(base+extra-grading.total)>0.011)return null;
    return {base,extra,total:grading.total,max:grading.baseMax,savedAt:grading.savedAt || null};
}
async function report(req,assignment){
    const handler=assignment.quiz==='gemara-6-wl-2'?require('./quiz-submissions')
        :assignment.quiz==='gemara-6-intro-retake'?require('./quiz-retake-submissions')
        :assignment.quiz==='gemara-8-intro-retake'?require('./quiz-retake-8-submissions')
        :require('./quiz-custom-submissions');
    let status=200,payload;
    const response={setHeader(){},status(n){status=n;return this;},json(value){payload=value;return this;}};
    // IncomingMessage exposes headers through a non-enumerable prototype getter.
    // Preserve the original origin and session cookie for the report's auth checks.
    await handler({...req,headers:req.headers,method:'POST',query:{...req.query,quiz:assignment.quiz},body:{action:'report'}},response);
    if(status!==200)throw Object.assign(new Error(payload?.error || 'Could not read this quiz.'),{status});
    return payload;
}
function compact(records,assignment,classId){
    const groups=new Map();
    for(const r of records){
        if(r.classId!==classId || r.isClassTeacher || !r.sub || !r.email)continue;
        const email=r.email.trim().toLowerCase();
        if(!groups.has(email))groups.set(email,[]);
        groups.get(email).push(r);
    }
    return [...groups].map(([email,attempts])=>{
        // Multiple attempts can have different sent grades. Do not guess which was intended.
        const name=attempts[0].name || '';
        if(attempts.length!==1)return {email,name,status:'multiple-attempts'};
        const score=breakdown(attempts[0].grading,assignment.quiz);
        return score?{email,name,status:'graded',...score}:{email,name,status:'pending'};
    });
}
async function handle(req,user,deps){
    if(!user.userId || user.sub.startsWith('email:'))deps.fail(403,'Sign in to Penina with your Google teacher account.');
    const teacher=await require('./quiz-teachers').registered(user.email);
    if(!teacher || teacher.userId!==user.userId)deps.fail(403,'This teacher account is not active.');
    const {courseId,classId}=req.body;
    if(typeof courseId!=='string' || !/^[A-Za-z0-9_-]{1,100}$/.test(courseId))deps.fail(400,'Choose a Classroom class.');
    const membership=await deps.google(user.sub,'courses/'+encodeURIComponent(courseId)+'/teachers/'+encodeURIComponent(user.sub));
    if(membership.userId!==user.sub)deps.fail(403,'Teacher membership could not be verified.');
    if(req.body.action==='extension-assignments'){
        const assignments=[];let cursor;
        do {
            const page=await deps.list({prefix:'quiz-google/classes/',cursor,limit:1000});
            for(const blob of page.blobs){
                const id=blob.pathname.split('/').pop().replace('.txt','');
                const a=await deps.read('classes/'+id+'.txt');
                if(a?.owner===user.sub && a.courseId===courseId && a.courseWorkId)assignments.push({classId:id,courseWorkId:a.courseWorkId});
            }
            cursor=page.hasMore?page.cursor:undefined;
        }while(cursor);
        return {version:1,email:user.email,assignments};
    }
    if(typeof classId!=='string' || !/^[a-f0-9]{32}$/.test(classId))deps.fail(400,'Choose a linked assignment.');
    const assignment=await deps.read('classes/'+classId+'.txt');
    if(!assignment || assignment.owner!==user.sub || assignment.courseId!==courseId || !assignment.courseWorkId)deps.fail(403,'This assignment is not linked to your account and class.');
    const data=await report(req,assignment);
    const legacyTitles={'gemara-6-wl-2':'Gemara 6 · Quiz WL #2','gemara-6-intro-retake':'Gemara 6 WL - Intro (Retake)','gemara-8-intro-retake':'Gemara 8 WL - Intro (Retake)'};
    return {version:1,email:user.email,courseWorkId:assignment.courseWorkId,title:data.title || legacyTitles[assignment.quiz] || assignment.quiz,className:assignment.className || '',gradingMode:data.gradingMode || 'graded',students:data.gradingMode==='ungraded'?[]:compact(data.submissions || [],assignment,classId)};
}
module.exports={handle,breakdown,compact};
