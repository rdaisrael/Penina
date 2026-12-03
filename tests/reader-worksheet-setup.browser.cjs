const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const path=require('node:path');
const assert=require('node:assert/strict');
const core=require('../PeninaPlus-Reader/reader-core');
const repo=path.resolve(__dirname,'..');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--unsafely-treat-insecure-origin-as-secure=http://reader.test'],executablePath:process.env.CHROME_EXECUTABLE});
 try {
  const page=await browser.newPage({viewport:{width:1200,height:1000}});
  const errors=[],calls=[];let failStory=false;
  let releaseStory, releaseQuestions;
  const storyGate=new Promise(resolve=>releaseStory=resolve);
  const questionGate=new Promise(resolve=>releaseQuestions=resolve);
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.hostname!=='reader.test')return route.abort();
   if(url.pathname==='/api/generate') {
    const request=route.request().postDataJSON();calls.push(request);
    let data;
    if(request.readerVocabulary) {
     await storyGate;
     const text='ספר\nספר\n\nספר\n\nספר';
     const analysis=core.validateAnalysis({text,words:[0,1,2,3].map(()=>({word:'ספר',mastered:true,translation:'book',match:'ספר',form:''}))},request.readerVocabulary);
     data=failStory?{error:'Test reading failure'}:{text,readerResult:core.buildResult(text,analysis)};
    } else {
     await questionGate;
     const count=Number(request.prompt.match(/exactly (\d+) questions/)[1]);
     const targets=request.prompt.match(/question-number order: (\[[0-9,]+\])/);
     const sections=targets?JSON.parse(targets[1]):null;
     if(request.worksheetVocabulary) {
      const text='ספר\n'+Array.from({length:count},(_,i)=>`${i+1}. ${sections ? '[SECTION '+sections[i]+'] ' : ''}מדוע ספר?\n[LINE]\n[LINE]`).join('\n');
      const words=core.words(text).map(([word])=>({word,mastered:word==='ספר',translation:word==='ספר'?'book':'why',match:word==='ספר'?word:'',form:''}));
      data={text,readerResult:core.buildResult(text,core.validateAnalysis({text,words},request.worksheetVocabulary))};
     } else data={text:'Book\n'+Array.from({length:count},(_,i)=>`${i+1}. ${sections ? '[SECTION '+sections[i]+'] ' : ''}What is the story about?\n[LINE]\n[LINE]`).join('\n')};
    }
    return route.fulfill({json:data});
   }
   try{await route.fulfill({path:path.join(repo,decodeURIComponent(url.pathname))});}catch{await route.abort();}
  });
  await page.goto('http://reader.test/PeninaPlus-Reader/index.html');
  assert.equal(await page.locator('#questions-lang').inputValue(),'Hebrew');
  assert.equal(await page.locator('#question-count').inputValue(),'10');
  for (const [id,value] of [['font-size','16'],['kerning','1'],['line-spacing','1.5'],['paragraph-spacing','2']])
   assert.equal(await page.locator('#'+id).inputValue(),value);
  assert.equal(await page.locator('#theme').evaluate(el=>getComputedStyle(el).textAlign),'left');
  assert.equal((await page.locator('#vocab-upload-a a[download]').textContent()).trim(),'Download Workbook Template');
  assert.ok(await page.evaluate(()=>document.querySelector('#questions-lang').compareDocumentPosition(document.querySelector('#question-count')) & Node.DOCUMENT_POSITION_FOLLOWING));
  assert.ok(await page.evaluate(()=>document.querySelector('#question-count').compareDocumentPosition(document.querySelector('#question-placement')) & Node.DOCUMENT_POSITION_FOLLOWING));
  await page.locator('#comprehension-section').screenshot({path:'/private/tmp/reader-question-options.png'});
  assert.equal(await page.locator('#comprehension-section').isVisible(),true);
  assert.equal(await page.locator('#question-count').isVisible(),true);
  assert.equal(await page.locator('#generate-questions-btn').isDisabled(),true);
  assert.ok(await page.evaluate(()=>!!(document.getElementById('comprehension-section').compareDocumentPosition(document.getElementById('generate-btn')) & Node.DOCUMENT_POSITION_FOLLOWING)));
  await page.locator('#vocab-file-a').setInputFiles(path.join(repo,'PeninaPlus-Reader/David_Mastered_Vocabulary.xlsx'));
  await page.waitForFunction(()=>uploadedVocabA!==null);
  await page.locator('#theme').fill('ספר');
  await page.locator('#include-worksheet').check();
  await page.locator('#question-count').selectOption('2');
  await page.locator('#questions-lang').selectOption('English');
  await page.locator('#generate-btn').click();
  await page.waitForFunction(()=>document.getElementById('generate-btn').disabled);
  for(const selector of ['#include-worksheet','#questions-lang','#question-count','input[name="question-placement"]']) {
   assert.equal(await page.locator(selector).first().isDisabled(),true,'question options locked while reading is generated');
  }
  assert.equal(await page.locator('#story-viewport').isVisible(),false);
  assert.equal(await page.locator('#generate-btn').textContent(),'Generating…');
  releaseStory();
  await page.waitForFunction(()=>document.getElementById('reader-status').textContent==='Generating and checking your worksheet…');
  assert.equal(await page.locator('#include-worksheet').isDisabled(),true,'locked during questions too');
  assert.equal(await page.locator('#story-viewport').isVisible(),false,'reading stays hidden while questions are pending');
  assert.equal(await page.locator('#questions-viewport').isVisible(),false);
  assert.equal(await page.locator('#generate-btn').textContent(),'Generating…','button stays generating while questions are pending');
  releaseQuestions();
  await page.waitForFunction(()=>document.getElementById('reader-status').textContent==='Worksheet ready.');
  assert.equal(calls.length,2);
  assert.equal(await page.locator('#generate-btn').textContent(),'Generate Story and Questions');
  assert.equal(await page.locator('#story-viewport').isVisible(),false,'integrated worksheet replaces story-only preview');
  assert.equal(await page.locator('#questions-viewport').isVisible(),true);
  assert.equal(await page.locator('#include-worksheet').isEnabled(),true);
  assert.match(await page.locator('label[for="include-worksheet"]').innerText(),/Generate Questions/);
  assert.match(calls[1].prompt,/in English with exactly 2 questions/);
  assert.equal(await page.locator('.worksheet-question-gap').count(),2);
  assert.equal(await page.locator('#questions-output .worksheet-reading-section').count(),1);
  assert.equal(await page.locator('#questions-output .section-questions').count(),1);
  assert.equal(await page.locator('#story-output .section-questions').count(),0);
  assert.equal(await page.locator('#print-btn').textContent(),'Print story and questions');
  assert.equal(await page.locator('.print-actions button').count(),3);
  for (const selector of ['#print-story-only-btn','#print-questions-only-btn','#teacher-story-recording-slots button:first-of-type']) {
   const button=page.locator(selector).first();
   assert.equal(await button.isEnabled(),true);
   const background=await button.evaluate(node=>getComputedStyle(node).backgroundColor);
   assert.equal(background,selector.includes('print-')?'rgb(40, 123, 56)':'rgb(0, 86, 179)');
  }
  await page.waitForFunction(()=>{
   const top=document.getElementById('print-controls-container').getBoundingClientRect().top;
   return top>=0 && top<100;
  });
  await page.screenshot({path:'/private/tmp/reader-ready-controls.png'});
  assert.equal(await page.locator('label[for="include-story-audio"]').isVisible(),false);
  assert.equal(await page.locator('#teacher-story-recording-slots section').count(),3);
  await page.locator('[name="teacher-recording-mode"][value="entire"]').check();
  assert.equal(await page.locator('#teacher-story-recording-slots section').count(),1);
  await page.locator('#teacher-story-recording-slots button').filter({hasText:'Record audio'}).click();
  await page.getByRole('button',{name:'Stop recording',exact:true}).waitFor({state:'visible'});
  await page.waitForTimeout(1200);
  await page.getByRole('button',{name:'Stop recording',exact:true}).click();
  await page.locator('#teacher-story-recording-slots audio').waitFor();
  assert.ok(await page.locator('#teacher-story-recording-slots a').getAttribute('download'));
  await page.locator('[name="teacher-recording-mode"][value="paragraph"]').check();
  assert.equal(await page.locator('#teacher-story-recording-slots section').count(),3);
  await page.evaluate(()=>{window.print=()=>window.dispatchEvent(new Event('beforeprint'));});
  await page.locator('#print-questions-only-btn').click();
  assert.equal(await page.locator('#questions-output .worksheet-reading-section').count(),0);
  assert.equal(await page.locator('#questions-output .worksheet-question').count(),2);
  await page.emulateMedia({media:'print'});
  assert.equal(await page.locator('#story-viewport').isVisible(),false);
  assert.equal(await page.locator('#questions-viewport').isVisible(),true);
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  await page.emulateMedia({media:'screen'});
  await page.waitForFunction(()=>document.querySelector('#questions-output .worksheet-reading-section'));
  await page.locator('#print-story-only-btn').click();
  await page.emulateMedia({media:'print'});
  assert.equal(await page.locator('#story-viewport').isVisible(),true);
  assert.equal(await page.locator('#questions-viewport').isVisible(),false);
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  await page.emulateMedia({media:'screen'});
  await page.locator('#print-btn').click();
  assert.equal(await page.locator('#questions-output .worksheet-reading-section').count(),1);
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  assert.ok(!(await page.locator('#questions-output').innerText()).includes('[SECTION'));
  assert.equal(await page.locator('#story-output').evaluate(el=>el.style.fontSize),'16pt');
  assert.equal(await page.locator('#story-output').evaluate(el=>el.style.letterSpacing),'1px');
  assert.equal(await page.locator('#story-output .story-body').first().evaluate(el=>getComputedStyle(el).lineHeight),'32px');
  assert.equal(await page.locator('#questions-output .paragraph-break').first().evaluate(el=>Math.round(el.getBoundingClientRect().height)),43);
  const downloadPromise=page.waitForEvent('download');
  await page.locator('#save-json-btn').click();
  const download=await downloadPromise;
  const backup=JSON.parse(require('node:fs').readFileSync(await download.path(),'utf8'));
  assert.equal(backup.format,'penina-reader-backup');
  assert.equal(backup.worksheet.lang,'English');
  assert.equal(backup.readerResult.words.length,4);
  assert.equal(backup.settings.find(s=>s.id==='font-size').value,'16');
  await page.evaluate(()=>{window.print=()=>{window.capturedPrintMode=document.body.className;};});
  await page.locator('#print-btn').click();
  assert.match(await page.evaluate(()=>window.capturedPrintMode),/print-worksheet-only/);
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  await page.locator('#print-controls-container').screenshot({path:'/private/tmp/reader-export-controls.png'});
  await page.emulateMedia({media:'print'});
  await page.evaluate(()=>document.body.classList.add('print-worksheet-only'));
  assert.equal(await page.locator('#story-viewport').isVisible(),false);
  assert.equal(await page.locator('#questions-viewport').isVisible(),true);
  await page.evaluate(()=>document.body.classList.remove('print-worksheet-only'));
  await page.emulateMedia({media:'screen'});
  await page.locator('#questions-output').screenshot({path:'/tmp/reader-section-questions.png'});
  await page.locator('input[name="question-placement"][value="end"]').check();
  await page.locator('#generate-questions-btn').evaluate(button => button.click());
  await page.waitForFunction(()=>!document.getElementById('generate-questions-btn').disabled);
  assert.equal(await page.locator('#questions-output .worksheet-reading-section').count(),0);
  assert.equal(await page.locator('#print-btn').isVisible(),true);
  await page.locator('#print-btn').click();
  assert.match(await page.evaluate(()=>window.capturedPrintMode),/print-story-worksheet/);
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  await page.locator('input[name="vocab-mode-a"][value="complete"]').evaluate(input => input.click());
  await page.locator('#target-input-a').fill('ספר');
  await page.locator('#include-worksheet').uncheck();
  await page.locator('#generate-btn').click();
  await page.waitForFunction(()=>document.getElementById('reader-status').textContent.startsWith('Reading ready.'));
  assert.equal(calls.length,4,'unchecked option generates only the reading');
  assert.equal(await page.locator('#questions-viewport').isVisible(),false);
  await page.locator('#print-btn').click();
  assert.match(await page.evaluate(()=>window.capturedPrintMode),/print-story-only/);
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  await page.locator('#questions-lang').selectOption('Hebrew');
  for (const placement of ['end','sections']) {
   await page.locator(`input[name="question-placement"][value="${placement}"]`).check();
   await page.locator('#generate-questions-btn').evaluate(button => button.click());
   await page.waitForFunction(()=>document.getElementById('reader-status').textContent==='Worksheet ready.');
   const questionMarkers=page.locator('#questions-output .worksheet-question .footnote-marker');
   assert.equal(await questionMarkers.count(),2);
   assert.equal(await questionMarkers.locator('..').first().textContent(),'מדוע1');
   assert.equal(await questionMarkers.first().isVisible(),true);
   assert.equal(await questionMarkers.last().isVisible(),false);
   assert.match(await page.locator('#questions-output .generated-footnotes').first().textContent(),/מדוע — why/);
  }
  failStory=true;
  await page.locator('#include-worksheet').check();
  await page.locator('#generate-btn').click();
  await page.waitForFunction(()=>document.getElementById('reader-status').textContent.startsWith('Error:'));
  assert.equal(await page.locator('#include-worksheet').isEnabled(),true,'unlocked after failure');
  assert.equal(calls.length,7,'failed reading never starts a worksheet');
  assert.deepEqual(errors,[]);
  console.log('Worksheet setup checks passed: visible before generation, selected count/language, automatic generation, unchecked option, and reading failure.');
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
