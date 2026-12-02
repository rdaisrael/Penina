'use strict';
const adapter=require('../PeninaPlus-Binyan-Builder/sentence-review');
const reader=require('../PeninaPlus-Reader/reader-core');
const {reviewVocalization,wordChoices}=require('./reader-vocalization');
const {analyze}=require('./binyan-dicta');
const {readDictaResponse}=require('./dicta-nikkud');
async function reviewSentences(result,request,generate,{timeout=ms=>ms,analyzer=analyze}={}){
    const packet=adapter.packet(result);
    if(!packet.targets.length)return result;
    const review=await reviewVocalization(packet.text,packet, (prompt,options)=>generate(prompt,{...options,timeoutMs:timeout(45000)}),{
        storyContext:'This is a Binyan Builder worksheet, not a story. Each numbered line is a complete sentence with its verified target answer inserted. Check EVERY word, full niqqud/dagesh, natural meaning, verb complements, subject agreement, gender, number, person and tense against these targets. Preserve the verified target answers. Correct subject vowel marks when sufficient (e.g. מוֹרָה to מוֹרֶה for a masculine answer). If agreement or meaning requires changing letters, flag a context issue on a supporting word. Never silently accept a conflicting subject or change the required answer. Writing exercises are teacher examples and need the same checks. Targets: '+JSON.stringify(packet.targets)
    });
    let tokens=reader.words(review.text);
    // A second model cannot override a dictionary/Dicta-verified target.
    for(const target of [...packet.targets].reverse()){
        const token=tokens[target.answerIndex];
        if(token[0].normalize('NFD')!==target.answer.normalize('NFD')){
            review.text=review.text.slice(0,token.index)+target.answer+review.text.slice(token.index+token[0].length);
            review.issues.push({wordIndex:target.answerIndex,kind:'context',reason:`Question ${target.number}: the sentence review proposed changing the verified answer. Check the sentence against ${target.person} / ${target.pair}; the verified answer was retained.`});
        }
    }
    const corrected=adapter.apply(result,review.text);
    if(!review.issues.length)return corrected;
    // Dicta sees whole sentences too; suggestions never silently replace the reviewed draft.
    let choices=reader.words(review.text).map(()=>[]);
    const nikud=review.issues.some(issue=>issue.kind==='nikud'&&!packet.targets.some(t=>t.answerIndex===issue.wordIndex));
    if(nikud){
        try{const payload=await analyzer(review.text,{timeoutMs:timeout(15000)});const pointed=readDictaResponse(payload).text;choices=wordChoices(review.text,pointed,payload.data);}
        catch{ /* Retain completed work and manual vowel editing if alternatives are unavailable. */ }
    }
    tokens=reader.words(review.text);
    const items=review.issues.map(issue=>({...issue,kind:packet.targets.some(t=>t.answerIndex===issue.wordIndex)?'context':issue.kind,word:tokens[issue.wordIndex][0],choices:choices[issue.wordIndex]}));
    const words=packet.words.map((w,i)=>({...w,word:tokens[i][0],start:tokens[i].index}));
    corrected.sentenceReview={text:review.text,readerResult:{text:review.text,sourceText:review.text,words,notes:[],vowelChoices:choices},vocalizationReview:{preserveResult:true,contextHelp:'Check this complete sentence against the required answer. If wording needs changing, keep the draft and rebuild the worksheet. Accept only if you have checked that the wording is correct.',analysis:{words},items}};
    return corrected;
}
module.exports={reviewSentences};
