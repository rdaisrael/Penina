'use strict';
const crypto=require('crypto');
const {list,put}=require('@vercel/blob');
const model=require('./quiz-builder-model');
const pictures=require('../Penina-Quizzes/picture');
// A selection can span several published sets. Keep each response below the
// transport limit, and reject changed selections instead of mixing versions.
function importBatch(result,body){
    const packed=pictures.pack(result,true);
    if(!packed.picturePool)return packed;
    const {picturePool,...metadata}=packed;
    const start=body.pictureOffset ?? 0;
    if(!Number.isInteger(start)||start<0||start>=picturePool.length)fail(400,'Invalid picture offset.');
    const batch=start?{}:metadata;
    let bytes=Buffer.byteLength(JSON.stringify(batch))+256;
    const part=[];
    for(const src of picturePool.slice(start)){
        if(bytes+src.length+3>3900000)break;
        part.push(src);
        bytes+=src.length+3;
    }
    if(!start && part.length===picturePool.length)return packed;
    const hash=crypto.createHash('sha256').update(JSON.stringify(metadata));
    for(const src of picturePool)hash.update(src);
    const revision=hash.digest('hex');
    if(start && body.pictureRevision!==revision)fail(409,'The selected sets changed. Refresh your lists and try again.');
    if(!part.length)fail(413,'Select fewer lists to import these pictures.');
    return {...batch,picturePool:part,pictureRevision:revision,morePictures:start+part.length<picturePool.length};
}
const PREFIX='quiz-builder/';
const validId=id=>typeof id==='string' && /^custom-[a-f0-9]{32}$/.test(id);
function fail(status,message){const e=new Error(message);e.status=status;throw e;}
function account(){return require('./quiz-account');}
function owner(req){const user=account().session(req);if(user.role!=='teacher')fail(403,'Connect your Google teacher account to build quizzes.');if(user.sub.startsWith('email:'))fail(403,'Sign in with Google from Penina Home to use Google Classroom quiz tools. Your other Penina apps support email sign-in.');return user;}
function ownerPath(user){return PREFIX+'teachers/'+crypto.createHash('sha256').update(user.sub).digest('hex')+'/';}
async function read(path){const page=await list({prefix:path,limit:10});const blob=page.blobs.find(b=>b.pathname===path);if(!blob)return null;const response=await fetch(blob.url,{cache:'no-store'});if(!response.ok)fail(503,'The saved quiz could not be loaded. Try again.');return pictures.unpack(account().unseal(await response.text()));}
async function write(path,value,overwrite=true){return put(path,account().seal(pictures.pack(value)),{access:'public',contentType:'text/plain',addRandomSuffix:false,allowOverwrite:overwrite});}
async function published(id){if(!validId(id))fail(400,'Choose a saved quiz.');const quiz=await read(PREFIX+'published/'+id+'.txt');if(!quiz)fail(404,'This quiz is not published yet.');const prefix=PREFIX+'points/'+id+'/';
    let cursor,latest;
    do {const page=await list({prefix,cursor,limit:1000});for(const blob of page.blobs)if(!latest || blob.pathname>latest)latest=blob.pathname;cursor=page.hasMore?page.cursor:undefined;}while(cursor);
    const adjustment=latest?await read(latest):null;
    if(latest && !adjustment)fail(503,'Potential points could not be loaded. Try again.');
    return {...quiz,pointsRevision:adjustment?.revision || 0,questions:quiz.questions.map((q,i)=>adjustment?{...q,...adjustment.scoring?.[i],potentialPoints:adjustment.points[i]}:q)};}
async function info(id){const q=await published(id);return {id:q.id,title:q.title,gradingMode:q.gradingMode || 'graded',durationMinutes:q.durationMinutes,forwardOnlyFrom:q.forwardOnlyFrom ?? null,checkpointMessage:q.checkpointMessage,maxPoints:q.gradingMode==='ungraded'?0:q.questions.filter(q=>!q.extraCredit && !q.thrownOut).reduce((n,q)=>n+model.maxPoints(q),0),description:q.questions.filter(q=>q.type!=='section').length+' questions.',path:'/Penina-Quizzes/custom/?quiz='+q.id,owner:q.owner};}
async function handle(req,res){
    res.setHeader('Cache-Control','no-store');
    try {
        if(req.method!=='POST')return res.status(405).json({error:'Use POST.'});
        if(req.headers?.origin!=='https://www.penina-hebrew.org')fail(403,'Open the quiz builder on Penina.');
        const user=owner(req),body=pictures.unpack(req.body || {}),prefix=ownerPath(user);
        if(body.quiz)body.quiz=pictures.unpack(body.quiz);
        const respond=data=>res.status(200).json(body.compactPictures?pictures.pack(data):data);
        const sendQuiz=quiz=>res.status(200).json({quiz:body.compactPictures?pictures.pack(quiz):quiz});
        if(body.action==='question-audio-save')return res.status(200).json(await require('./quiz-question-audio').save(user.sub,body));
        if(body.action==='question-audio-load')return res.status(200).json(await require('./quiz-question-audio').load(user.sub,body.audioId,body.part));
        if(['vocabulary-library','import-vocabulary-library'].includes(body.action)){
            const result=await require('./quiz-vocabulary-library').handle(user,body);
            return res.status(200).json(body.action==='import-vocabulary-library' && body.optimizePictures===true?importBatch(result,body):result);
        }
        if(body.action==='import-vocabulary')return res.status(200).json({rows:require('./quiz-vocabulary').parseTable(body.text)});
        if(body.action==='vocabulary-distractors')return respond({rows:await require('./quiz-vocabulary').distractors(body)});
        if(body.action==='vocabulary-coverage')return res.status(200).json({coverage:require('./quiz-vocabulary').coverage(body)});
        if(body.action==='vocabulary-questions')return respond({questions:await require('./quiz-vocabulary').questions(body)});
        if(body.action==='list'){
            const quizzes=[];let cursor;
            do{const page=await list({prefix,cursor,limit:1000});for(const blob of page.blobs){const r=await fetch(blob.url,{cache:'no-store'});if(!r.ok)fail(503,'Your quiz library could not be loaded.');const q=account().unseal(await r.text());
                if(body.readerOnly){
                    if(!q.published || q.questions[0]?.type!=='section')continue;
                    const legacy=q.questions[0].content && q.questions.every(item=>['section','text','recording'].includes(item.type) && item.teacherAudio);
                    if(!q.readerSource && !legacy)continue;
                }
                quizzes.push({id:q.id,title:q.title,published:Boolean(q.published),updatedAt:q.updatedAt,...(q.vocabulary?.rows?.length?{sourceCount:q.vocabulary.rows.length}:{}),count:q.questions.filter(q=>q.type!=='section').length});}cursor=page.hasMore?page.cursor:undefined;}while(cursor);
            return res.status(200).json({email:user.email,quizzes:quizzes.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))});
        }
        if(body.action==='save'){
            const value=model.validateQuiz(body.quiz),id=body.id || 'custom-'+crypto.randomBytes(16).toString('hex');
            if(!validId(id))fail(400,'Choose a valid quiz.');
            const old=await read(prefix+id+'.txt');
            if(old?.published)fail(409,'This quiz is published. Duplicate it to make changes for a new assignment.');
            // A publication is immutable, even if the draft status write was interrupted.
            if(await read(PREFIX+'published/'+id+'.txt'))fail(409,'This quiz is published. Duplicate it before editing.');
            await require('./quiz-question-audio').validateQuestions(user.sub,value.questions);
            const vocabulary=body.quiz.vocabulary===undefined?undefined:require('./quiz-vocabulary').source(body.quiz.vocabulary);
            // Keep the listening transcript in the teacher's private library only.
            const source=body.quiz.readerSource;
            let readerSource;
            if(source){
                const {format,mode,passages}=source;
                if(!['read','listen','both'].includes(format) || !['section','entire'].includes(mode))fail(400,'Invalid Reader format.');
                if(format==='listen' && (!Array.isArray(passages) || passages.length>100 || !passages.every(text=>typeof text==='string' && text.trim() && text.length<=10000)))fail(400,'Invalid Reader passages.');
                readerSource={format,mode,...(format==='listen'?{passages}:{})};
            }
            const quiz={...value,...(readerSource?{readerSource}:{}),...(vocabulary?{vocabulary}:{}),id,owner:user.sub,updatedAt:new Date().toISOString(),published:false};
            await write(prefix+id+'.txt',quiz);return sendQuiz(quiz);
        }
        if(!validId(body.id))fail(400,'Choose a saved quiz.');
        const quiz=await read(prefix+body.id+'.txt');if(!quiz)fail(404,'This quiz is not in your library.');
        if(['load-points','save-points'].includes(body.action)) {
            const current=await published(body.id);
            if(current.owner!==user.sub)fail(403,'Only the quiz author can edit potential points.');
            if(current.gradingMode==='ungraded')fail(400,'This is a no grade quiz and has no potential points.');
            const pointQuestions=current.questions.filter(q=>q.type!=='section');
            let classroom;
            if(body.action==='save-points') {
                if(body.revision!==current.pointsRevision)fail(409,'Potential points have changed. Close and reopen the editor before saving.');
                if(!Array.isArray(body.points) || body.points.length!==pointQuestions.length || !body.points.every(n=>typeof n==='number' && Number.isFinite(n) && n>=0.5 && n<=5000 && Number.isInteger(n*2)))fail(400,'Enter 0.5–5,000 potential points per question, in half-point steps.');
                const requestedModes=body.scoringModes ?? pointQuestions.map(q=>q.scoringMode || 'total');
                if(!Array.isArray(requestedModes) || requestedModes.length!==pointQuestions.length || requestedModes.some((mode,i)=>!['total','response'].includes(mode) && !(mode==='proportional' && pointQuestions[i].scoringMode===mode)))fail(400,'Choose per question or per correct answer for every question.');
                const extraCredit=body.extraCredit===undefined?pointQuestions.map(q=>q.extraCredit===true):body.extraCredit;
                if(!Array.isArray(extraCredit) || extraCredit.length!==pointQuestions.length || extraCredit.some(value=>typeof value!=='boolean'))fail(400,'Choose an extra-credit setting for every question.');
                const thrownOut=body.thrownOut===undefined?pointQuestions.map(q=>q.thrownOut===true):body.thrownOut;
                if(!Array.isArray(thrownOut) || thrownOut.length!==pointQuestions.length || thrownOut.some((value,i)=>typeof value!=='boolean' || (value && extraCredit[i])))fail(400,'Choose regular, extra credit, or throw out for each question.');
                if(extraCredit.every((bonus,i)=>bonus || thrownOut[i]))fail(400,'Keep at least one regular question in the quiz.');
                // Keep stored revisions aligned with all pages, while the point editor lists only questions.
                let pointIndex=0,modeIndex=0,creditIndex=0;
                const points=current.questions.map(q=>q.type==='section'?0:body.points[pointIndex++]);
                const modes=current.questions.map(q=>q.type==='section'?'total':requestedModes[modeIndex++]);
                const classification=current.questions.map(q=>{
                    if(q.type==='section')return {extraCredit:false,thrownOut:false};
                    const i=creditIndex++;
                    return {extraCredit:extraCredit[i],thrownOut:thrownOut[i]};
                });
                const scoring=current.questions.map((q,i)=>modes[i]!== (q.scoringMode || 'total')
                    ? {...classification[i],points:points[i]/(modes[i]==='response'?model.responseCount(q):1),scoringMode:modes[i],perResponseCredit:true,allowHalfCredit:true}
                    : {...classification[i],points:q.points,scoringMode:q.scoringMode || 'total',perResponseCredit:q.perResponseCredit===true,allowHalfCredit:q.allowHalfCredit===true});
                if(points.some((n,i)=>classification[i].thrownOut!== (current.questions[i].thrownOut===true) || classification[i].extraCredit!== (current.questions[i].extraCredit===true) || n!==model.maxPoints(current.questions[i]) || modes[i]!== (current.questions[i].scoringMode || 'total'))) {
                    const revision=current.pointsRevision+1;
                    const path=PREFIX+'points/'+body.id+'/'+String(revision).padStart(10,'0')+'.txt';
                    try {await write(path,{revision,points,scoring,updatedAt:new Date().toISOString(),owner:user.sub},false);}
                    catch(error){if(await read(path))fail(409,'Another edit was saved. Close and reopen the editor to review it.');throw error;}
                    current.pointsRevision=revision;
                    current.questions=current.questions.map((q,i)=>({...q,...scoring[i],potentialPoints:points[i]}));
                }
            }
            if(body.action==='save-points') {
                try {classroom=await account().syncPotentialPoints(req,body.id);}
                catch(error){classroom={warning:'Saved in Penina, but Classroom syncing could not finish. '+(error.status?error.message:'Save again to retry.')};}
            }
            return res.status(200).json({classroom,id:current.id,title:current.title,revision:current.pointsRevision,questions:current.questions.filter(q=>q.type!=='section').map(q=>({prompt:q.prompt,type:q.type,answer:q.type==='text'?model.modelAnswer(q):q.answer,scoringMode:q.scoringMode || 'total',responseCount:model.responseCount(q),items:q.type==='match'?q.items:undefined,direction:q.direction,wordBank:q.wordBank,extraCredit:q.extraCredit===true,thrownOut:q.thrownOut===true,potentialPoints:model.maxPoints(q)}))});
        }
        if(body.action==='load')return sendQuiz(quiz.published?{...quiz,...await published(body.id)}:quiz);
        if(body.action==='publish'){
            model.validateQuiz(quiz,true);
            await require('./quiz-question-audio').validateQuestions(user.sub,quiz.questions);
            const {vocabulary,readerSource,...publishable}=quiz;
            const snapshot={...publishable,published:true};
            try{await write(PREFIX+'published/'+quiz.id+'.txt',snapshot,false);}catch(error){const existing=await read(PREFIX+'published/'+quiz.id+'.txt');if(!existing || existing.owner!==user.sub)throw error;Object.assign(snapshot,existing);}
            const saved={...snapshot,...(readerSource?{readerSource}:{}),...(quiz.vocabulary?{vocabulary:quiz.vocabulary}:{})};
            await write(prefix+quiz.id+'.txt',saved);
            return sendQuiz(saved);
        }
        fail(400,'Choose a quiz builder action.');
    }catch(error){return res.status(error.status || 503).json({error:error.status?error.message:'Your quiz could not be saved or loaded. Keep this page open and try again.'});}
}
module.exports={handle,published,info,owner,validId};
