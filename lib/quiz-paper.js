'use strict';
const round=n=>Math.round(n*100)/100;
function validPoints(value){return typeof value==='number' && Number.isFinite(value) && value>=0 && value<=1000000 && Math.abs(value*100-Math.round(value*100))<1e-7;}
function grade(quiz,correction){
    const {maxPoints}=require('./quiz-builder-model');
    const pointsChanged=(correction.pointsRevision || 0)!==(quiz.pointsRevision || 0);
    return {paper:true,baseScore:correction.baseScore,extraScore:correction.extraScore,total:round(correction.baseScore+correction.extraScore),
        baseMax:round(quiz.questions.filter(q=>!q.extraCredit && !q.thrownOut).reduce((n,q)=>n+maxPoints(q),0)),extraMax:round(quiz.questions.filter(q=>q.extraCredit).reduce((n,q)=>n+maxPoints(q),0)),
        automatic:[],manual:[],automaticScore:0,pending:0,feedback:correction.feedback || '',savedAt:correction.savedAt,
        pointsRevision:quiz.pointsRevision || 0,pointsChanged,classroomDraft:!pointsChanged && correction.classroomDraft===true,lmsSentAt:pointsChanged?null:correction.lmsSentAt || null,studentSentAt:pointsChanged?null:correction.studentSentAt || null};
}
module.exports={validPoints,grade};
