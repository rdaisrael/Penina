const test=require('node:test'),assert=require('node:assert/strict');
const core=require('../PeninaPlus-Reader/reader-core');
const {generateReaderAnalysis}=require('../lib/reader-response');
const {providerResult}=require('./helpers/reader-provider');
const profile={mode:'complete',words:['ספר'],verbs:[],nouns:[],adjs:[],forms:[]};
const fixture=(count=120)=>{
 const text='כותרת\n'+'ספר '.repeat(count).trim();
 return {text,words:core.words(text).map(([word],i)=>({word,mastered:false,translation:'meaning '+i,match:'',form:'',prefix:'',isName:false})),phrases:[]};
};
const timeout=()=>Object.assign(new Error('AI generation took too long.'),{code:'OPENAI_TIMEOUT',retryable:true});

test('English transliteration classification survives batched analysis for generated and supplied text',async()=>{
 const text='אינטרנט\nפודקאסט הוט דוג מחשב';
 const data={text,words:core.words(text).map(([word],i)=>({word,mastered:i<2,translation:i===4?'computer':'English word',
  match:i<2?'__english_transliteration__':'',form:''})),
  phrases:[{start:2,end:4,word:'הוט דוג',mastered:true,translation:'hot dog',match:'__english_transliteration__',form:'',isName:false}]};
 for(const source of [undefined,text]) {
  const analysis=await generateReaderAnalysis('Read', {...profile,mode:'upload',words:[]},source,async(prompt,options)=>{
   if(options.textFormat.name==='reader_word_batch') {
    assert.match(prompt,/match=__english_transliteration__/);
    assert.match(prompt,/פנס meaning flashlight is not English fans/);
    assert.match(prompt,/Do not use this exception for Hebrew-derived verb conjugations, proper names, or uncertain cases/);
   }
   return providerResult(data,options);
  });
  const result=core.buildResult(text,analysis);
  assert.deepEqual(result.words.map(w=>w.mastered),[true,true,true,true,false]);
  assert.deepEqual(result.notes.map(n=>n.translation),['computer']);
 }
});

test('long stories are generated once, then every repeated occurrence is analyzed in bounded concurrent groups',async()=>{
 const data=fixture(600),calls=[];let active=0,peak=0;
 const result=await generateReaderAnalysis('Story',profile,undefined,async(prompt,options)=>{
  calls.push(options);assert.equal(options.maxAttempts,1);assert.equal(options.timeoutMs,60000);
  if(options.textFormat.name==='reader_word_batch') {
   assert.ok(options.textFormat.schema.properties.words.required.length<=48);
   assert.ok(!options.textFormat.schema.properties.text);
   peak=Math.max(peak,++active);await new Promise(resolve=>setTimeout(resolve,5));active--;
  }
  return providerResult(data,options);
 },'401-600 words');
 assert.equal(calls.filter(o=>o.textFormat.name==='reader_draft').length,1);
 assert.equal(result.text,data.text);assert.equal(result.words.length,601);
 assert.deepEqual(result.words.map(w=>w.translation),data.words.map(w=>w.translation));
 assert.equal(peak,4);
});

test('only the failed group is retried; a missing or extra word key cannot shift meanings',async()=>{
 for(const failure of ['missing','extra','timeout']) {
  const data=fixture(),counts=new Map();
  const result=await generateReaderAnalysis('Analyze',profile,data.text,async(_,options)=>{
   const first=options.textFormat.schema.properties.words.required[0];counts.set(first,(counts.get(first)||0)+1);
   const value=JSON.parse(providerResult(data,options));
   if(first==='w48' && counts.get(first)===1) {
    if(failure==='timeout')throw timeout();
    if(failure==='missing')delete value.words.w49;else value.words.w999=value.words.w48;
   }
   return JSON.stringify(value);
  });
  assert.deepEqual([...counts],[['w0',1],['w48',2],['w96',1]]);
  assert.deepEqual(result.words.map(w=>w.translation),data.words.map(w=>w.translation));
 }
});

test('fixed text cannot be rewritten or replaced by model word arrays',async()=>{
 const data=fixture(1);
 for(const patch of [value=>({...value,text:'אחר\nלגמרי'}),value=>({...value,words:data.words}),value=>{value.words.w1.word='אחר';return value;}]) {
  let calls=0;
  await assert.rejects(generateReaderAnalysis('Analyze',profile,data.text,async(_,options)=>{
   calls++;return JSON.stringify(patch(JSON.parse(providerResult(data,options))));
  }));assert.equal(calls,2);
 }
});

test('permanent provider errors do not retry; sibling work is cancelled and awaited',async()=>{
 const data=fixture();let calls=0,cancelled=0;
 await assert.rejects(generateReaderAnalysis('Analyze',profile,data.text,async(_,options)=>{
  calls++;if(calls===1)throw Object.assign(new Error('Authentication failed'),{retryable:false});
  await new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>{cancelled++;reject(new Error('Cancelled'));},{once:true}));
 }),/Authentication failed/);
 assert.equal(calls,3);assert.equal(cancelled,2);
});

test('one deadline includes text generation, all batches and retries; exhaustion starts no extra calls',async()=>{
 const data=fixture(1);let clock=0,calls=0;
 await assert.rejects(generateReaderAnalysis('Story',profile,undefined,async(_,options)=>{
  calls++;
  if(calls===1){clock=170000;return providerResult(data,options);}
  assert.equal(options.timeoutMs,50000);clock=220000;throw timeout();
 },undefined,{now:()=>clock}),{code:'OPENAI_TIMEOUT',retryable:false});
 assert.equal(calls,2);
});

test('caller cancellation stops all active groups and prevents queued work',async()=>{
 const controller=new AbortController(),data=fixture(600);let calls=0;
 const pending=generateReaderAnalysis('Analyze',profile,data.text,async(_,options)=>{
  calls++;await new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(Object.assign(new Error('Cancelled'),{code:'OPENAI_CANCELLED'})),{once:true}));
 },undefined,{signal:controller.signal});
 controller.abort();await assert.rejects(pending,{code:'OPENAI_CANCELLED'});assert.equal(calls,4);
});

test('length corrections retry only document text; supplied text is never regenerated',async()=>{
 const valid=fixture(150),short=fixture(20),long=fixture(201);let drafts=0;
 for(const invalid of [short,long]) {
  drafts=0;const result=await generateReaderAnalysis('Story',profile,undefined,async(prompt,options)=>{
   if(options.textFormat.name==='reader_draft') {
    drafts++;if(drafts===2)assert.match(prompt,/previous draft failed validation/);
    return providerResult(drafts===1?invalid:valid,options);
   }
   return providerResult(valid,options);
  },'100-200 words');
  assert.equal(drafts,2);assert.equal(result.text,valid.text);
 }
 await assert.rejects(generateReaderAnalysis('Story',profile,undefined,async(_,options)=>providerResult(short,options),'100-200 words'),/too short/);
 const result=await generateReaderAnalysis('Analyze',profile,short.text,async(_,options)=>{
  assert.equal(options.textFormat.name,'reader_word_batch');return providerResult(short,options);
 },'2-page');assert.equal(result.text,short.text);
});

test('phrase spans across groups retain global positions and malformed semantics are rejected',async()=>{
 const data=fixture(80);data.text='כותרת\n'+'ספר '.repeat(46)+'גן החיות '+'ספר '.repeat(32).trim();
 data.words=core.words(data.text).map(([word])=>({word,mastered:false,translation:'meaning',match:'',form:''}));
 data.phrases=[{start:47,end:49,word:'גן החיות',mastered:false,translation:'zoo',match:'',form:'',isName:false}];
 const result=await generateReaderAnalysis('Analyze',profile,data.text,async(_,options)=>providerResult(data,options));
 assert.equal(result.phrases.length,1);assert.equal(result.phrases[0].translation,'zoo');
 for(const change of [d=>{d.phrases[0].word='בית ספר';},d=>{d.words[5].translation='';}]) {
  const bad=structuredClone(data);change(bad);
  await assert.rejects(generateReaderAnalysis('Analyze',profile,data.text,async(_,options)=>providerResult(bad,options)));
 }
});
