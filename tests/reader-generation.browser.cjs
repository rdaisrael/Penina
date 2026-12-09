// Browser -> actual local handler -> deterministic provider fixtures. No live-site requests.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const core=require('../PeninaPlus-Reader/reader-core'),{providerResult}=require('./helpers/reader-provider');
const repo=path.resolve(__dirname,'..');
const story='טיול\n'+('הילד הלך לבית הספר. '.repeat(12))+'\n\n'+('הילד קרא ספר בבית. '.repeat(12)).trim();
const plan=core.worksheetPlan(story,15);
const questions='טיול\n'+Array.from({length:15},(_,i)=>`${i+1}. [SECTION ${plan.targets[i]}] מה קרא הילד?\n[LINE]\n[LINE]`).join('\n');
function data(text){return {text,words:core.words(text).map(([word])=>({word,mastered:false,translation:'meaning',match:'',form:''})),phrases:[]};}
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
 try {
  const page=await browser.newPage(),errors=[];let failQuestions=true,storyDrafts=0,repairs=0;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());if(url.hostname!=='reader.test')return route.abort();
   if(url.pathname==='/api/generate') {
    const body=route.request().postDataJSON(),isQuestions=!!body.worksheetVocabulary,text=isQuestions?questions:story;
    let batches=0;
    const context=vm.createContext({module:{exports:{}},AbortSignal,process:{env:{DICTA_API_KEY:'fixture'}},console,
     require(name){
      if(name==='../lib/openai-text')return {generateOpenAIText:async(_,options)=>{
       if(isQuestions&&failQuestions)throw Object.assign(new Error('AI generation took too long.'),{code:'OPENAI_TIMEOUT',retryable:true});
       if(options.textFormat.name==='reader_draft'){if(!isQuestions)storyDrafts++;return providerResult(data(text),options);}
       if(options.textFormat.name==='reader_vocalization_review')return JSON.stringify({text,needsReview:false,issues:[]});
       if(options.textFormat.name==='reader_halacha_review')return providerResult(data(text),options);
       if(++batches===1){repairs++;return JSON.stringify({words:{},phrases:[]});}
       return providerResult(data(text),options);
      }};
      return require(name);
     },fetch:async()=>Response.json({data:[{str:text,sep:true}]})});
    vm.runInContext(fs.readFileSync(path.join(repo,'api/generate.js'),'utf8'),context);
    const response={status(code){this.code=code;return this;},json(json){this.jsonBody=json;}};
    await context.module.exports({method:'POST',body},response);
    return route.fulfill({status:response.code,json:response.jsonBody});
   }
   try{await route.fulfill({path:path.join(repo,decodeURIComponent(url.pathname))});}catch{await route.abort();}
  });
  await page.goto('https://reader.test/PeninaPlus-Reader/index.html');
  await page.locator('#vocab-file-a').setInputFiles(path.join(repo,'PeninaPlus-Reader/David_Mastered_Vocabulary.xlsx'));
  await page.waitForFunction(()=>uploadedVocabA!==null);
  await page.locator('#theme').fill('טיול');
  await page.locator('#length').selectOption('custom');await page.locator('#custom-length').fill('96');
  await page.locator('#include-worksheet').check();
  await page.locator('#questions-lang').selectOption('Hebrew');await page.locator('#question-count').selectOption('15');
  await page.locator('[name="question-placement"][value="sections"]').check();
  await page.locator('#include-teacher-recording').check();await page.locator('#include-quiz-draft').check();
  await page.locator('[name="quiz-answer-type"][value="recording"]').check();
  await page.locator('#generate-btn').click();
  await page.waitForFunction(()=>document.getElementById('reader-status').textContent.startsWith('Worksheet error:'));
  assert.equal(await page.locator('#story-output').isVisible(),true);
  assert.equal(await page.evaluate(()=>currentRawStory),story);
  assert.equal(await page.locator('#generate-btn').innerText(),'Generate Story and Questions');
  assert.equal(storyDrafts,1);
  failQuestions=false;await page.locator('#generate-questions-btn').click();
  await page.waitForFunction(()=>currentWorksheet?.worksheet.questions.length===15);
  assert.equal(await page.locator('#questions-output').isVisible(),true);
  assert.equal(await page.locator('#teacher-story-recordings').isVisible(),true);
  assert.equal(await page.locator('#teacher-story-recording-slots section').count(),2);
  assert.equal(await page.locator('#send-quiz-draft').isVisible(),true);
  assert.equal(await page.locator('#vowel-review-dialog').isVisible(),false);
  assert.equal(storyDrafts,1,'question retry preserves the original story');assert.equal(repairs,2);
  assert.deepEqual(errors,[]);
  console.log('PASS: real local handler/browser, per-group repair, 15 Hebrew section questions, failed-question recovery without losing story, teacher recording and quiz draft controls.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
