// Local browser and real microphone encoding; server responses are simulated.
const {chromium}=require('playwright');
const path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const model=require('../lib/quiz-builder-model'),audio=require('../Penina-Quizzes/question-audio');
const core=require('../PeninaPlus-Reader/reader-core');
const story='ספר\n'+'פסקה ראשונה כאן. '.repeat(14)+'\n\n'+'פסקה שניה כאן. '.repeat(14);
function generationFixture(text) {
 text=text.trim();
 const profile={mode:'complete',words:[],verbs:[],nouns:[],adjs:[],forms:[]};
 const words=core.words(text).map(([word])=>({word,mastered:false,translation:'meaning',match:'',form:''}));
 const readerResult=core.buildResult(text,core.validateAnalysis({text,words},profile));
 readerResult.vowelChoices=words.map(({word})=>[word]);
 return {text,readerResult,vocalizationReview:{items:[{wordIndex:0,kind:'nikud',word:'ספר',choices:['סֵפֶר']}]}};
}
const repo=path.resolve(__dirname,'..'),origin='https://reader.test';
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE,args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']});
 try {
  const page=await browser.newPage(),errors=[],drafts=new Map(),attachments=new Map();let failUpload=true,failSave=true,saveCount=0;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/api/generate') {
    const body=route.request().postDataJSON();
    const targets=core.worksheetPlan(story,2).targets;
    const text=body.worksheetVocabulary ? `ספר\n1. [SECTION ${targets[0]}] מה קרה?\n[LINE]\n[LINE]\n2. [SECTION ${targets[1]}] מה בסוף?\n[LINE]\n[LINE]` : story;
    return route.fulfill({json:generationFixture(text)});
   }
   if(url.pathname==='/api/game-scores'){
    if(url.searchParams.get('game')==='quiz-account')return route.fulfill({json:{name:'Teacher',role:'teacher'}});
    assert.equal(url.searchParams.get('game'),'quiz-builder');
    const body=route.request().postDataJSON();
    if(body.action==='question-audio-save') {
     if(failUpload){failUpload=false;return route.fulfill({status:503,json:{error:'Upload failed.'}});}
     const bytes=Buffer.from(body.audio,'base64');assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),body.audioId);
     const teacherAudio={id:body.audioId,durationMs:audio.inspect(bytes)};attachments.set(body.audioId,teacherAudio);
     return route.fulfill({json:{saved:true,teacherAudio}});
    }
    if(body.action==='save'){
     saveCount++;
     const quiz={...model.validateQuiz(body.quiz),id:body.id,published:false};
     for(const q of quiz.questions)assert.deepEqual(q.teacherAudio,attachments.get(q.teacherAudio.id));
     drafts.set(body.id,quiz);
     if(failSave){failSave=false;return route.fulfill({status:503,json:{error:'Response interrupted.'}});}
     return route.fulfill({json:{quiz}});
    }
    if(body.action==='list')return route.fulfill({json:{email:'teacher@example.test',quizzes:[...drafts.values()].map(q=>({...q,count:2}))}});
    if(body.action==='load')return route.fulfill({json:{quiz:drafts.get(body.id)}});
    throw Error('Unexpected action '+body.action);
   }
   try{return await route.fulfill({path:path.join(repo,decodeURIComponent(url.pathname).replace(/\/$/,'/index.html'))});}catch{return route.abort();}
  });
  await page.goto(origin+'/PeninaPlus-Reader/index.html');
  assert.equal(await page.locator('#quiz-draft-section').isVisible(),false);
  await page.locator('#include-teacher-recording').check();assert.equal(await page.locator('#quiz-draft-section').isVisible(),false);
  await page.locator('#include-worksheet').check();assert(await page.locator('#quiz-draft-section').isVisible());
  assert.equal(await page.locator('#quiz-draft-options').isVisible(),false);
  await page.locator('#include-quiz-draft').check();assert(await page.locator('#quiz-draft-options').isVisible());
  await page.locator('#vocab-file-a').setInputFiles(path.join(repo,'PeninaPlus-Reader/David_Mastered_Vocabulary.xlsx'));
  await page.waitForFunction(()=>uploadedVocabA!==null);
  await page.locator('#theme').fill('ספר');
  await page.locator('#questions-lang').selectOption('Hebrew');
  await page.locator('#question-count').selectOption('2');
  await page.locator('input[name="question-placement"][value="sections"]').check();
  await page.locator('#generate-btn').click();
  await page.waitForFunction(()=>currentWorksheet && !storyPending && !document.body.classList.contains('preview-pending')).catch(async error=>{throw new Error(error.message+'; '+await page.locator('#reader-status').textContent()+'; '+errors.join('; '));});
  assert.equal(await page.locator('#vowel-review-dialog').isVisible(),false);
  assert.equal(await page.locator('#questions-output').isVisible(),true);
  assert.equal(await page.locator('#teacher-story-recordings').isVisible(),true);
  assert.equal(await page.locator('#teacher-story-recording-slots section').count(),2);
  const send=page.locator('#send-quiz-draft');assert(await send.isDisabled());
  for(let i=0;i<2;i++) {
   const slot=page.locator('#teacher-story-recording-slots section').nth(i);
   await slot.getByRole('button',{name:'Record audio',exact:true}).click();
   await slot.getByRole('button',{name:'Stop recording',exact:true}).waitFor();
   assert(await send.isDisabled());await page.waitForTimeout(1100);
   await slot.getByRole('button',{name:'Stop recording',exact:true}).click();await slot.locator('audio').waitFor();
  }
  assert(await send.isEnabled());
  await send.click();await page.locator('#quiz-draft-status').filter({hasText:'Upload failed.'}).waitFor();assert.equal(drafts.size,0);
  await send.click();await page.locator('#quiz-draft-status').filter({hasText:'Response interrupted.'}).waitFor();assert.equal(drafts.size,1);
  await send.click();await page.locator('#open-quiz-draft').waitFor();assert.equal(drafts.size,1,'retry updates the same draft after an uncertain save');
  assert.equal(saveCount,2);
  await send.click();await page.locator('#open-quiz-draft').waitFor();assert.equal(saveCount,2,'repeated sends do not overwrite a saved draft');
  let quiz=[...drafts.values()][0];assert.deepEqual(quiz.questions.map(q=>q.type),['section','text','section','text']);
  await page.locator('[name="quiz-answer-type"][value="recording"]').check();
  await send.click();await page.locator('#open-quiz-draft').waitFor();assert.equal(drafts.size,2);
  quiz=[...drafts.values()][1];assert.deepEqual(quiz.questions.map(q=>q.type),['section','recording','section','recording']);
  await page.locator('#include-worksheet').uncheck();assert.equal(await page.locator('#quiz-draft-section').isVisible(),false);assert.equal(await send.isVisible(),false);
  await page.locator('#include-worksheet').check();assert(await send.isVisible());
  const href=await page.locator('#open-quiz-draft').getAttribute('href');
  await page.setViewportSize({width:390,height:844});await page.locator('#send-quiz-draft-controls').scrollIntoViewIfNeeded();
  await page.screenshot({path:'/private/tmp/reader-quiz-draft-mobile.png'});
  await page.goto(origin+href);await page.locator('#status').filter({hasText:'Draft loaded.'}).waitFor();
  assert.equal(await page.locator('#title').inputValue(),quiz.title);
  assert.equal(await page.locator('[data-teacher-audio-remove]').count(),4);
  assert.deepEqual(errors,[]);
  console.log('Conditional controls, microphone capture, typing/recording drafts, retries, repeat sends, audio attachments and draft opening passed.');
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
