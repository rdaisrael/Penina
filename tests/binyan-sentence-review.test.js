const test=require('node:test'),assert=require('node:assert/strict');
const {reviewSentences}=require('../lib/binyan-sentence-review');
const adapter=require('../PeninaPlus-Binyan-Builder/sentence-review');
const vocabulary=require('../PeninaPlus-Binyan-Builder/vocabulary');
const core=require('../PeninaPlus-Binyan-Builder/core');
const {generateWorksheet}=require('../lib/binyan-worksheet');
const word=word=>({word,translation:'context word',mastered:false,match:'',form:'',prefix:'',isName:false});
const request=core.validateRequest({mode:'practice',pairs:['פיעל שלם|הווה'],count:6,exercises:['sentence'],vocabulary:{verbs:['למד'],binyanim:['פיעל שלם|הווה']}});
const fixture=()=>({lessons:[],questions:core.plan(request).map(q=>({...q,root:'למד',meaning:'teach',answer:core.catalogue.answers('למד',q.pair,q.person)[0],sentence:'מוֹרָה ___ יֶלֶד.',alternative:'',words:['מוֹרָה','יֶלֶד'].map(word),phrases:[]}))});
const response=(text,issues=[])=>JSON.stringify({text,needsReview:!!issues.length,issues});
test('whole sentences and target agreement reach the actual reviewer; corrections rebuild notes without leaking answers',async()=>{
 const data=fixture();let seen;
 const output=await reviewSentences(data,request,async prompt=>{seen=prompt;return response(adapter.packet(data).text.replace('מוֹרָה','מוֹרֶה'));});
 assert.match(seen,/subject agreement/);assert.match(seen,/masculine_singular/);assert.match(seen,/מוֹרָה מְלַמ/);
 assert.equal(output.questions[0].sentence,'מוֹרֶה ___ יֶלֶד.');
 const prepared=vocabulary.prepare(output,request);
 assert.equal(prepared.questions[0].words[0].word,'מוֹרֶה');assert.equal(prepared.questions[0].notes[0].word,'מוֹרֶה');
 assert.ok(prepared.questions[0].sentenceWords.every(w=>w.word!==data.questions[0].answer));
});
test('uncertain vowels retain completed draft and real Dicta alternatives; unavailable alternatives allow manual review',async()=>{
 for(const fail of [false,true]){
 const data=fixture(),packet=adapter.packet(data);let called=false;
 const out=await reviewSentences(data,request,async()=>response(packet.text,[{wordIndex:0,kind:'nikud',reason:'Teacher gender is ambiguous.'}]),{analyzer:async text=>{
 called=true;assert.equal(text,packet.text);if(fail)throw new Error('offline');
 return {data:require('../PeninaPlus-Reader/reader-core').words(text).flatMap((w,i,all)=>[{str:w[0],nakdan:{options:[{w:w[0]},{w:i===0?'מוֹרֶה':w[0]}]}},{str:' ',sep:true}])};
 }});
 assert.ok(called);assert.equal(out.sentenceReview.vocalizationReview.items[0].kind,'nikud');
 if(!fail)assert.ok(out.sentenceReview.vocalizationReview.items[0].choices.includes('מוֹרֶה'));
 }
});
test('target answers are locked; proposed changes become context review, including writing examples',async()=>{
 const data=fixture();data.questions[0].exercise='writing';const packet=adapter.packet(data);
 const out=await reviewSentences(data,request,async()=>response(packet.text.replace(data.questions[0].answer,'מַלַמֵּד')));
 assert.equal(out.questions[0].answer,data.questions[0].answer);
 assert.equal(out.sentenceReview.vocalizationReview.items[0].kind,'context');
 assert.throws(()=>adapter.apply(data,packet.text.replace(data.questions[0].answer,'מַלַמֵּד')),/verified/);
});
test('context issues are preserved and unsupported consonant rewrites retain a reviewable draft',async()=>{
 const data=fixture(),text=adapter.packet(data).text;
 const out=await reviewSentences(data,request,async()=>response(text,[{wordIndex:0,kind:'context',reason:'Plural answer does not agree with singular subject.'}]));
 assert.equal(out.sentenceReview.vocalizationReview.items[0].kind,'context');
 const retained=await reviewSentences(data,request,async()=>response(text.replace('מוֹרָה','ילדים')),{analyzer:async()=>{throw new Error('offline');}});
 assert.equal(retained.questions[0].sentence,data.questions[0].sentence);
 assert.equal(retained.questions[0].answer,data.questions[0].answer);
 assert.equal(retained.sentenceReview.vocalizationReview.items.length,adapter.packet(data).words.length);
 await assert.rejects(reviewSentences(data,request,async()=>response(text,[{wordIndex:999,kind:'nikud',reason:'bad index'}])),/locations/);
});
test('production generation calls sentence review after form verification and rejects review failures',async()=>{
 let verified=false,calls=0;const data=fixture();
 const out=await generateWorksheet(request,async(prompt,options)=>{
 if(++calls===1)return JSON.stringify(data);
 assert.ok(verified);assert.equal(options.textFormat.name,'reader_vocalization_review');
 return response(adapter.packet(data).text.replace('מוֹרָה','מוֹרֶה'));
 },async()=>{verified=true;});
 assert.equal(calls,2);assert.equal(out.questions[0].sentence,'מוֹרֶה ___ יֶלֶד.');
 calls=0;
 await assert.rejects(generateWorksheet(request,async()=>++calls===1?JSON.stringify(data):'{}',async()=>{}),error=>error.worksheetStage==='sentence-review');
});
test('phrase notes and multiline punctuation remain aligned when vowel lengths change',()=>{
 const data=fixture();data.questions[0]={...data.questions[0],sentence:'אַבָא ___\nבֵּית סֶפֶר!',words:['אַבָא','בֵּית','סֶפֶר'].map(word),phrases:[{...word('בֵּית סֶפֶר'),start:1,end:3,translation:'school'}]};
 const text=adapter.packet(data).text.replace('אַבָא','אַבָּא').replace('סֶפֶר','סֵפֶר');
 const out=adapter.apply(data,text);
 assert.equal(out.questions[0].sentence,'אַבָּא ___\nבֵּית סֵפֶר!');
 assert.equal(out.questions[0].phrases[0].word,'בֵּית סֵפֶר');
 const prepared=vocabulary.prepare(out,request);
 assert.ok(prepared.questions[0].notes.some(note=>note.word==='בֵּית סֵפֶר'));
 for(const token of prepared.questions[0].sentenceWords)assert.equal(prepared.questions[0].sentence.slice(token.start,token.start+token.word.length),token.word);
});
