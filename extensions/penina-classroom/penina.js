'use strict';
// Isolated content script: only our extension may request these two fixed reads.
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
    if(sender.id!==chrome.runtime.id || message?.type!=='penina-read')return;
    const body=message.body;
    if(!['extension-assignments','extension-grades'].includes(body?.action))return;
    (async()=>{
        try{
            const response=await fetch('/api/game-scores?game=quiz-account',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:body.action,courseId:body.courseId,classId:body.classId}),signal:AbortSignal.timeout(60000)});
            const data=await response.json();
            if(!response.ok)throw Error(data.error || 'Could not load Penina grades.');
            if(data.version!==1)throw Error('The Penina grade-extension update is not available on this site yet.');
            reply({data});
        }catch(e){reply({error:e.message});}
    })();return true;
});
