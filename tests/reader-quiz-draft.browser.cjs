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
  const clips=new Map(),answers=new Map();
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/api/generate') {
    const body=route.request().postDataJSON();
    if(body.action==='reader-footnotes'){
     assert.equal(body.readerVocabulary.mode,'upload');
     assert.doesNotMatch(body.sourceText,/Footnotes|\[\d+\]/);
     const data=generationFixture(body.sourceText);
     data.readerResult.notes.forEach(note=>note.translation='new vocabulary');
     return route.fulfill({json:data});
    }
    const targets=core.worksheetPlan(story,2).targets;
    const text=body.worksheetVocabulary ? `ספר\n1. [SECTION ${targets[0]}] מה קרה?\n[LINE]\n[LINE]\n2. [SECTION ${targets[1]}] מה בסוף?\n[LINE]\n[LINE]` : story;
    return route.fulfill({json:generationFixture(text)});
   }
   if(url.pathname==='/api/game-scores'){
    const assigned=drafts.get(url.searchParams.get('quiz'));
    if(assigned && url.searchParams.get('action')==='student')return route.fulfill({json:{...assigned,questions:model.publicQuestions(assigned),name:'Student',email:'student@example.test',sub:'student',className:'Class'}});
    if(assigned && url.searchParams.get('game')==='assessment-custom'){
     const body=route.request().postDataJSON(),key=body.id+':'+body.index+':'+body.reference;
     if(body.action==='start' || body.action==='state')return route.fulfill({json:{id:body.id,token:body.id,deadline:null,lockedThrough:-1,lockedAnswers:[]}});
     if(body.action==='question-audio-load')return route.fulfill({json:clips.get(body.audioId)});
     if(body.action==='recording-save'){
      answers.set(key,require('../lib/quiz-recording').validateRecording(body,assigned.questions[body.index]));
      return route.fulfill({json:{saved:true}});
     }
     if(body.action==='recording-load')return route.fulfill({json:answers.get(key)});
     if(body.action==='submit'){
      assert(model.validAnswers(assigned,body.answers));
      for(const i of [1,3])assert(answers.has(body.id+':'+i+':'+body.answers[i][0]));
      return route.fulfill({json:{accepted:true,answers:body.answers}});
     }
    }
    if(url.searchParams.get('game')==='quiz-account')return route.fulfill({json:{name:'Teacher',role:'teacher'}});
    assert.equal(url.searchParams.get('game'),'quiz-builder');
    const body=route.request().postDataJSON();
    if(body.action==='question-audio-load')return route.fulfill({json:clips.get(body.audioId)});
    if(body.action==='question-audio-save') {
     if(failUpload){failUpload=false;return route.fulfill({status:503,json:{error:'Upload failed.'}});}
     const bytes=Buffer.from(body.audio,'base64');assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),body.audioId);
     clips.set(body.audioId,{...body,id:body.audioId});
     const teacherAudio={id:body.audioId,durationMs:audio.inspect(bytes)};attachments.set(body.audioId,teacherAudio);
     return route.fulfill({json:{saved:true,teacherAudio}});
    }
    if(body.action==='save'){
     saveCount++;
     const quiz={...model.validateQuiz(body.quiz),id:body.id,published:false};
     for(const q of quiz.questions)if(q.teacherAudio)assert.deepEqual(q.teacherAudio,attachments.get(q.teacherAudio.id));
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
  await page.goto(origin+'/Penina-Quizzes/custom/?quiz='+quiz.id+'&class='+'b'.repeat(32));
  await page.locator('#start').click();
  for(const i of [1,3]){
   const passage=page.locator('[data-question="'+(i-1)+'"] .section-paragraph');
   await passage.waitFor();
   const sectionAudio=page.locator('[data-question="'+(i-1)+'"] .question-audio audio:visible');
   assert(await sectionAudio.evaluate(el=>el.paused && el.controls && !!el.src));
   assert.match(await passage.innerText(),/Footnotes[\s\S]*פסקה — meaning/);
   await page.locator('#next').click();
   const question=page.locator('[data-question="'+i+'"]');
   assert(await question.locator('.question-audio audio:visible').evaluate(el=>el.paused));
   await question.locator('.question-audio audio:visible').evaluate(el=>el.play());
   if(i===3)await page.evaluate(()=>{
    // Exercise a browser offering only MP4, when the installed encoder supports it.
    const supports=MediaRecorder.isTypeSupported.bind(MediaRecorder);
    if(supports('audio/mp4'))MediaRecorder.isTypeSupported=type=>type==='audio/mp4';
   });
   await question.locator('[data-recording-start]').click();
   await question.locator('[data-recording-stop]').waitFor();
   await page.waitForTimeout(1200);
   await question.locator('[data-recording-stop]').click();
   await question.getByText(/Recording saved/).waitFor({timeout:5000}).catch(async e=>{throw Error(e.message+await question.innerText())});
   if(i===1){
    const reference=await question.locator('input').inputValue();
    await page.evaluate(async()=>{
     const context=new AudioContext(),dest=context.createMediaStreamDestination(),source=context.createConstantSource();
     source.offset.value=0;source.connect(dest);source.start();await context.resume();
     const original=navigator.mediaDevices.getUserMedia;
     navigator.mediaDevices.getUserMedia=async()=>{
      navigator.mediaDevices.getUserMedia=original;
      return dest.stream;
     };
     window.silentContext=context;
    });
    page.once('dialog',dialog=>dialog.accept());
    await question.locator('[data-recording-start]').click();
    await question.locator('[data-recording-stop]').waitFor();
    await page.waitForTimeout(2000);
    await question.locator('[data-recording-stop]').click();
    await question.getByText(/No sound was detected/).waitFor({timeout:5000});
    await page.evaluate(()=>window.silentContext.close());
    assert.equal(answers.size,1);assert.equal(await question.locator('input').inputValue(),reference);
    await question.locator('[data-recording-previous]').click();
    await question.getByText(/Using your previous/).waitFor();
   }
   await question.locator('[data-recording-play]').click();
   await question.locator('.recording-player audio:visible').evaluate(el=>el.play());
   await page.locator('#next').click();
  }
  await page.locator('#reviewed').check();await page.locator('#submit').click();await page.locator('#receipt').waitFor();
  await page.reload();
  for(const i of [1,3]){
   const player=page.locator('#receipt [data-recording-index="'+i+'"]');
   await player.locator('[data-recording-play]').click();
   await player.locator('audio:visible').evaluate(el=>el.play());
  }
  quiz.published=true;
  await page.goto(origin+'/PeninaPlus-Reader/index.html');
  await page.locator('#published-stories').click();
  await page.locator('#story-list button').click({timeout:5000});
  await page.locator('#published-notes').waitFor({timeout:5000}).catch(async error=>{throw Error(error+' '+await page.locator('#library-status').textContent()+' '+errors);});
  assert.equal(await page.evaluate(()=>uploadedVocabA),null);
  assert.equal(await page.locator('#teacher-story-recording-slots audio').count(),2);
  assert.equal(await page.locator('.worksheet-question').count(),2);
  assert.equal(await page.locator('.footnote-marker').count(),0);
  const original=await page.evaluate(()=>currentRawStory);
  assert.equal(original.replace(/\s+/g,' '),story.trim().replace(/\s+/g,' '));
  await page.locator('#vocab-file-a').setInputFiles(path.join(repo,'PeninaPlus-Reader/David_Mastered_Vocabulary.xlsx'));
  await page.waitForFunction(()=>uploadedVocabA!==null);
  await page.locator('#refresh-notes').click();
  await page.locator('#notes-status').filter({hasText:'Footnotes updated'}).waitFor({timeout:5000}).catch(async error=>{throw Error(error+' '+await page.locator('#notes-status').textContent()+' '+errors);});
  assert.equal(await page.evaluate(()=>currentRawStory),original);
  assert(await page.evaluate(()=>[currentResult,currentWorksheet.worksheet].every(r=>r.notes.some(n=>n.translation==='new vocabulary'))));
  await send.click();await page.locator('#open-quiz-draft').waitFor({timeout:5000});
  const copy=[...drafts.values()].at(-1);
  assert.notEqual(copy.id,quiz.id);
  assert.deepEqual(copy.questions.map(q=>q.teacherAudio),quiz.questions.map(q=>q.teacherAudio));
  assert.match(copy.questions[0].content,/new vocabulary/);
  assert.doesNotMatch(copy.questions[0].content,/meaning/);
  assert.deepEqual(await page.locator('[name="quiz-format"]').evaluateAll(nodes=>nodes.map(n=>n.value)),['read','listen','both']);
  await page.locator('[name="quiz-format"][value="listen"]').check();
  await send.click();await page.locator('#open-quiz-draft').waitFor();
  assert.match([...drafts.values()].at(-1).questions[0].content,/^Glossary/);
  await page.locator('[name="quiz-layout"][value="entire"]').check();
  assert(await send.isDisabled());
  await page.locator('#include-teacher-recording').uncheck();
  assert(await page.locator('[name="quiz-format"][value="read"]').isChecked());
  assert(await send.isEnabled());
  await send.click();await page.locator('#open-quiz-draft').waitFor();
  const read=[...drafts.values()].at(-1);
  assert.deepEqual(read.questions.map(q=>q.type),['section','recording','recording']);
  assert(read.questions.every(q=>!q.teacherAudio));
  assert.match(read.questions[0].content,/Footnotes/);
  assert.deepEqual(errors,[]);
  console.log('Conditional controls, microphone capture, typing/recording drafts, retries, repeat sends, teacher playback, student recording, silent redo recovery, submission and reloaded playback passed.');
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
