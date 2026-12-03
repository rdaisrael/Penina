'use strict';
// Shared by server grading and the isolated teacher preview.
(function(root,factory){if(typeof module==='object' && module.exports)module.exports=factory();else root.QuizScoring=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
    function responseCount(q){return q.type==='section'?0:q.pictureQuestion && q.pictureResponseMode==='markers'?q.image?.markers?.length || 1:q.type==='gaps'?q.prompt.split('___').length-1:q.type==='match'?q.answer.filter(Boolean).length:q.type==='order'?q.choices.length:q.type==='multi'?q.answer.length:1;}
    function modelAnswer(q){return q.pictureResponseMode==='markers' && q.pictureAnswers?q.pictureAnswers.map((answer,i)=>'Marker '+(i+1)+': '+(answer || '(No model answer)')).join('\n'):Array.isArray(q.answer)?q.answer.join('; '):q.answer;}
    function originalMax(q){return q.type==='section'?0:q.points*(q.scoringMode==='response'?responseCount(q):1);}
    function maxPoints(q){return q.type==='section'?0:q.potentialPoints ?? originalMax(q);}
    function needsCorrection(q){return q.type==='text' && q.correctionMode!=='computer' || q.type==='recording' || q.type==='gaps' && q.wordBank===false;}
    function writtenAnswers(q){return q.pictureResponseMode==='markers'?q.pictureAnswers || []:[q.answer];}
    function normalizeAnswer(value){return String(value || '').normalize('NFC').trim().toLowerCase().replace(/\s+/gu,' ');}
    function score(q,a){
        if(q.type==='section')return 0;
        if(q.type==='text'){
            const expected=writtenAnswers(q);
            const matches=expected.map((answer,i)=>[answer,...(q.pictureResponseMode==='markers'?q.pictureAlternateAnswers?.[i] || []:q.alternateAnswers || [])].some(value=>normalizeAnswer(value)!=='' && normalizeAnswer(value)===normalizeAnswer(a[i])));
            return q.scoringMode==='response'?q.points*matches.filter(Boolean).length:a.length===expected.length && matches.length>0 && matches.every(Boolean)?q.points:0;
        }
        const expected=q.answer;
        const correct=a.length===expected.length && (q.type==='multi'?new Set(a).size===a.length && expected.every(v=>a.includes(v)):expected.every((v,i)=>a[i]===v));
        if((q.type==='multi' || q.type==='order') && !q.perResponseCredit)return correct?originalMax(q):0;
        if(q.type==='multi' && q.scoringMode==='response')return q.points*Math.max(0,new Set(a.filter(v=>expected.includes(v))).size-new Set(a.filter(v=>!expected.includes(v))).size);
        if(q.scoringMode==='proportional')return Math.round(q.points*expected.filter((v,i)=>v!=='' && a[i]===v).length/responseCount(q)*100)/100;
        return q.scoringMode==='response'?q.points*expected.filter((v,i)=>v!=='' && a[i]===v).length:correct?q.points:0;
    }
    function duplicateQuestions(questions){return questions.map(question=>{
        const q={...question};
        if(q.potentialPoints!==undefined && q.potentialPoints!==originalMax(q)){
            q.points=q.potentialPoints;
            q.scoringMode=['response','proportional'].includes(q.scoringMode) && ['match','gaps'].includes(q.type) && q.wordBank!==false?'proportional':'total';
            if(!Number.isInteger(q.points))q.allowHalfCredit=true;
        }
        delete q.potentialPoints;
        return q;
    });}
    function feedback(questions,answers,detailed=false,gradingMode='graded'){if(gradingMode==='ungraded')return [];return questions.flatMap((q,index)=>{
        if(q.type==='section' || needsCorrection(q))return [];
        const points=score(q,answers[index]||[]),max=originalMax(q);
        return [{index,correct:points===max,partial:points>0 && points<max,...(detailed?{correctAnswers:q.type==='text'?writtenAnswers(q):[...q.answer]}:{})}];
    });}
    return {needsCorrection,writtenAnswers,responseCount,modelAnswer,originalMax,maxPoints,score,feedback,duplicateQuestions};
});
