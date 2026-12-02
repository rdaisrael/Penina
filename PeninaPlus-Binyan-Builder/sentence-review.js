(function(root,factory){
    if(typeof module==='object'&&module.exports)module.exports=factory(require('../PeninaPlus-Reader/reader-core'));
    else root.BinyanSentenceReview=factory(root.ReaderCore);
})(typeof globalThis!=='undefined'?globalThis:this,function(reader){
    'use strict';
    const bare=s=>s.normalize('NFD').replace(/[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/g,'');
    function packet(result){
        let text='',words=[];const targets=[];
        for(const q of result.questions.filter(q=>['sentence','writing'].includes(q.exercise))){
            const sentence=q.sentence.replace('___',q.answer), offset=text.length;
            const slot=reader.words(q.sentence.slice(0,q.sentence.indexOf('___'))).length;
            const tokens=reader.words(sentence),start=words.length;
            if(tokens.length!==q.words.length+1)throw new Error('Sentence review could not align the answer.');
            text+=`${q.number}. ${sentence}\n`;
            tokens.forEach((token,i)=>words.push({... (i===slot?{translation:q.meaning,isName:false}:q.words[i>slot?i-1:i]),word:token[0],start:offset+String(q.number).length+2+token.index}));
            targets.push({number:q.number,start,count:tokens.length,answerIndex:start+slot,answer:q.answer,pair:q.pair,person:q.person,meaning:q.meaning});
        }
        return {text,words,targets};
    }
    function apply(result,text){
        const original=packet(result),tokens=reader.words(text);
        if(bare(text)!==bare(original.text)||tokens.length!==original.words.length)throw new Error('Sentence review must preserve the wording.');
        const questions=result.questions.map(q=>{
            const target=original.targets.find(t=>t.number===q.number);if(!target)return q;
            const answer=tokens[target.answerIndex];
            if(answer[0].normalize('NFD')!==q.answer.normalize('NFD'))throw new Error('The verified exercise answer cannot be changed in vowel review.');
            let sentence=q.sentence;
            const source=reader.words(sentence),slot=target.answerIndex-target.start;
            for(let i=source.length-1;i>=0;i--){
                const token=source[i],replacement=tokens[target.start+i+(i>=slot?1:0)][0];
                sentence=sentence.slice(0,token.index)+replacement+sentence.slice(token.index+token[0].length);
            }
            const stem=reader.words(sentence),words=q.words.map((w,i)=>({...w,word:stem[i][0]}));
            const phrases=q.phrases.map(p=>({...p,word:sentence.slice(stem[p.start].index,stem[p.end-1].index+stem[p.end-1][0].length)}));
            return {...q,sentence,words,phrases};
        });
        return {...result,questions};
    }
    return {packet,apply,bare};
});
