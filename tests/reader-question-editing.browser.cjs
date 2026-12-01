// Local files and mocked API only; all external requests are blocked.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const path=require('node:path');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const core=require('../PeninaPlus-Reader/reader-core');
const repo=path.resolve(__dirname,'..');
const output=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'reader-editing-'));
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
 try {
  const page=await browser.newPage({viewport:{width:1200,height:950}});
  const errors=[],calls=[]; let failure=false,release,pendingGate;
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.hostname!=='reader.test')return route.abort();
   if(url.pathname==='/api/generate') {
    const request=route.request().postDataJSON();calls.push(request);
    assert.ok(request.sourceText);assert.ok(request.readerVocabulary);
    assert.equal(request.worksheetVocabulary,undefined,'analyze supplied text without generating replacement questions');
    assert.equal(route.request().headers().accept,'text/event-stream');
    if(pendingGate)await pendingGate;
    if(failure)return route.fulfill({status:503,json:{error:'The Hebrew vowel service is temporarily unavailable.'}});
    const text=request.sourceText;
    const words=core.words(text).map(([word])=>({word,mastered:false,translation:word==='ספר'?'book':'meaning',match:'',form:''}));
    const result=core.buildResult(text.replaceAll('ספר','סֵפֶר'),core.validateAnalysis({text,words},request.readerVocabulary,text));
    return route.fulfill({contentType:'text/event-stream',body:'data: '+JSON.stringify({type:'result',status:200,data:{text:result.text,readerResult:result}})+'\n\n'});
   }
   try{await route.fulfill({path:path.join(repo,decodeURIComponent(url.pathname))});}catch{await route.abort();}
  });
  await page.goto('http://reader.test/PeninaPlus-Reader/index.html');
  assert.equal(await page.locator('#generate-questions-btn').isVisible(),false);
  assert.equal(await page.locator('#edit-questions-btn').isVisible(),false);
  async function seed(lang,placement) {
   await page.evaluate(({lang,placement})=>{
    const text='ספר\nספר.',profile={mode:'complete',words:['ספר'],verbs:[],nouns:[],adjs:[],forms:[]};
    const words=ReaderCore.words(text).map(([word])=>({word,mastered:true,translation:'book',match:'ספר',form:''}));
    const result=ReaderCore.buildResult(text,ReaderCore.validateAnalysis({text,words},profile));
    parseAndRenderOutput({text,readerResult:result});
    currentWorksheet={lang,placement,sections:['ספר.'],worksheet:{title:lang==='Hebrew'?'ספר':'Book',
     questions:[{number:1,text:lang==='Hebrew'?'מדוע ספר?':'What is the book?',section:1,lines:2},
      {number:2,text:lang==='Hebrew'?'מי קורא ספר?':'Who reads the book?',section:0,lines:4}]}};
    document.getElementById('questions-viewport').style.display='block';
    document.getElementById('generate-questions-btn').disabled=false;
    renderStoryToScreen();
   },{lang,placement});
  }
  const saved=()=>page.evaluate(()=>structuredClone(currentWorksheet));
  async function open(){await page.locator('#edit-questions-btn').click();await page.locator('#question-editor').waitFor({state:'visible'});}
  async function ask(){await page.locator('#save-question-edits').click();await page.locator('#question-save-choice').waitFor({state:'visible'});}
  for(const placement of ['end','sections']) {
   await seed('English',placement);const before=await saved();
   await open();await page.locator('#question-edit-1').fill('Unsaved');
   await page.locator('#cancel-question-edits').click();assert.deepEqual(await saved(),before);
   await open();await page.locator('#question-edit-1').fill('Also unsaved');await page.keyboard.press('Escape');
   assert.deepEqual(await saved(),before);
   await open();await page.locator('#question-edit-1').fill('   ');await page.locator('#save-question-edits').click();
   assert.match(await page.locator('#question-editor-error').textContent(),/Question 1/);assert.deepEqual(await saved(),before);
   const text='What does <b>the book</b> describe?\nExplain your answer.';
   await page.locator('#question-edit-1').fill(text);await page.locator('#save-question-edits').click();
   assert.equal(await page.locator('#question-editor').isVisible(),false);
   assert.equal((await saved()).worksheet.questions[0].text,text);
   assert.deepEqual((await saved()).worksheet.questions.map(q=>[q.number,q.section,q.lines]),[[1,1,2],[2,0,4]]);
   assert.equal(await page.locator('.worksheet-question b').count(),0,'edited markup is plain text');
   assert.ok((await page.locator('#questions-output').textContent()).includes(text));
   await page.locator('#font-size').evaluate(input=>{input.value='20';input.dispatchEvent(new Event('input'));});
   assert.ok((await page.locator('#questions-output').textContent()).includes(text),'format changes preserve edits');
   await page.evaluate(()=>{window.print=()=>{window.printedQuestions=document.getElementById('questions-output').textContent;};});
   await page.locator('#download-pdf-btn').click();assert.ok((await page.evaluate(()=>window.printedQuestions)).includes(text));
   await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
   await page.emulateMedia({media:'print'});assert.equal(await page.locator('.question-toolbar').isVisible(),false);
   await page.emulateMedia({media:'screen'});
   const downloadPromise=page.waitForEvent('download');await page.locator('#save-json-btn').click();
   const download=await downloadPromise, file=await download.path();
   const backup=JSON.parse(fs.readFileSync(file,'utf8'));
   assert.equal(backup.worksheet.worksheet.questions[0].text,text);
   assert.ok(backup.settings.every(setting=>!setting.id.startsWith('question-edit-')));
   await seed('English','end');
   await page.locator('#vocab-file-a').setInputFiles({name:'Edited.json',mimeType:'application/json',buffer:fs.readFileSync(file)});
   await page.waitForFunction(()=>document.getElementById('vocab-upload-status-a').textContent.startsWith('Restored'));
   assert.equal((await saved()).worksheet.questions[0].text,text);assert.equal((await saved()).placement,placement);
  }
  assert.equal(calls.length,0,'English saves make no API calls');
  await seed('Hebrew','sections');
  const original=await saved();
  await open();await page.locator('#question-edit-1').fill('מי קורא ספר?\nהסבר.');await ask();
  assert.equal(await page.locator('#question-save-choice-title').textContent(),'Apply nikud and generate footnotes?');
  assert.equal(calls.length,0,'the question is asked before requesting analysis');
  await page.locator('#question-editor').screenshot({path:path.join(output,'hebrew-save-choice.png')});
  await page.locator('#question-save-as-typed').click();
  assert.equal((await saved()).worksheet.questions[0].text,'מי קורא ספר?\nהסבר.');assert.equal(calls.length,0);
  await open();await page.locator('#question-edit-1').fill('מדוע קורא ספר?');await ask();
  failure=true;await page.locator('#question-save-with-nikud').click();
  await page.waitForFunction(()=>document.getElementById('question-editor-error').textContent.includes('temporarily unavailable'));
  assert.equal(await page.locator('#question-edit-1').inputValue(),'מדוע קורא ספר?');
  assert.equal((await saved()).worksheet.questions[0].text,'מי קורא ספר?\nהסבר.');
  failure=false;await ask();await page.locator('#question-save-with-nikud').click();
  await page.locator('#question-editor').waitFor({state:'hidden'});
  const analyzed=await saved();
  assert.equal(analyzed.worksheet.questions[0].text,'מדוע קורא סֵפֶר?');
  assert.ok(analyzed.worksheet.notes.some(note=>note.word==='מדוע'));
  assert.equal(analyzed.worksheet.questions[0].noteIds[2],null,'mastered book has no footnote');
  assert.equal(await page.locator('#questions-output .worksheet-question .footnote-marker').count(),4);
  assert.deepEqual(analyzed.sections,original.sections);
  await open();await page.locator('#question-edit-1').fill('מי ספר?');await ask();
  await page.locator('#question-save-as-typed').click();
  assert.deepEqual((await saved()).worksheet.questions[0].noteIds,[null,null]);
  assert.deepEqual((await saved()).worksheet.questions[1],analyzed.worksheet.questions[1]);
  const beforeCancel=await saved();
  pendingGate=new Promise(resolve=>release=resolve);
  await open();await page.locator('#question-edit-1').fill('למה ספר?');await ask();
  const previousCalls=calls.length;await page.locator('#question-save-with-nikud').click();
  await page.waitForFunction(()=>document.getElementById('save-question-edits').disabled);
  assert.equal(await page.locator('#question-edit-1').isDisabled(),true);
  while(calls.length===previousCalls)await new Promise(resolve=>setTimeout(resolve,10));
  await page.locator('#cancel-question-edits').click();release();pendingGate=null;
  assert.deepEqual(await saved(),beforeCancel);
  await open();assert.equal(await page.locator('#question-edit-1').inputValue(),beforeCancel.worksheet.questions[0].text);
  await page.setViewportSize({width:390,height:844});
  const rect=await page.locator('#question-editor').boundingBox();assert.ok(rect.x>=0 && rect.x+rect.width<=390);
  await page.locator('#question-editor').screenshot({path:path.join(output,'mobile-editor.png')});
  await page.keyboard.press('Escape');
  await page.evaluate(()=>parseAndRenderOutput({text:currentResult.text,readerResult:currentResult}));
  assert.equal(await page.locator('#edit-questions-btn').isVisible(),false);
  assert.equal(await page.locator('#generate-questions-btn').isVisible(),false);
  assert.deepEqual(errors,[]);
  console.log('Question editing passed: save/cancel, both placements, print/PDF, backup restore, nikud choice, retry, canceled requests, and mobile layout. Artifacts: '+output);
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
