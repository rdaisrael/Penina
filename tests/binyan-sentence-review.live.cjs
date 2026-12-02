// Direct provider test only: no Vercel or deployed website access.
const assert=require('node:assert/strict');
const {reviewSentences}=require('../lib/binyan-sentence-review');
const {generateOpenAIText}=require('../lib/openai-text');
const reader=require('../PeninaPlus-Reader/reader-core');
const examples=[
 ['מוֹרָה ___ יֶלֶד.','מְלַמֵּד','למד','masculine_singular','teach'],
 ['אמָא ___ תַפוּחַ אַדָמָה.','מְבַשֶּׁלֶת','בשל','feminine_singular','cook'],
 ['אַבָא ___ סֶפֶר.','מְקַבֵּל','קבל','masculine_singular','receive'],
 ['יְלָדוֹת ___ כֶּלֶב.','מְצַלֵּם','צלמ','masculine_singular','photograph']
];
const data={lessons:[],questions:examples.map(([sentence,answer,root,person,meaning],i)=>({number:i+1,exercise:i===3?'writing':'sentence',pair:'פיעל שלם|הווה',root,person,meaning,answer,sentence,words:reader.words(sentence).map(([word])=>({word,translation:'',isName:false})),phrases:[]}))};
const canon=s=>s.normalize('NFD').replace(/\u05C7/g,'\u05B8');
(async()=>{
 assert.ok(process.env.OPENAI_API_KEY,'Load OPENAI_API_KEY securely before running.');
 const result=await reviewSentences(data,{},generateOpenAIText);
 for(const [index,expected] of [[0,'מוֹרֶה'],[1,'אִמָּא'],[1,'תַּפּוּחַ'],[1,'אֲדָמָה'],[2,'אַבָּא'],[2,'סֵפֶר']])assert.ok(canon(result.questions[index].sentence).includes(canon(expected)),`Missing ${expected}: ${result.questions[index].sentence}`);
 assert.ok(result.sentenceReview?.vocalizationReview.items.some(item=>item.kind==='context'&&item.wordIndex>=10),'Plural subject with singular target must be flagged');
 assert.deepEqual(result.questions.map(q=>q.answer),data.questions.map(q=>q.answer));
 console.log('PASS: PDF vowel corrections, teacher gender agreement, incompatible plural subject warning, writing example review and locked answers.');
})().catch(error=>{console.error(error.message);process.exitCode=1;});
