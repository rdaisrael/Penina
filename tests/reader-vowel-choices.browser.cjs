// Local browser fixtures only. Every external request is blocked.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),assert=require('node:assert/strict');
const core=require('../PeninaPlus-Reader/reader-core');
const {createChoiceReview,wordChoices}=require('../lib/reader-vocalization');
const repo=path.resolve(__dirname,'..');
const output=fs.mkdtempSync(path.join(os.tmpdir(),'reader-vowel-choices-'));
const profile={mode:'complete',words:[],verbs:[],nouns:[],adjs:[],forms:[]};
function fixture(source,question=false) {
    const vocabulary={האכל:['הׇאֳכֵל','הָאֹכֶל'],גרבים:['גַּרְבִים','גַּרְבַּיִם']};
    const words=core.words(source).map(([word])=>({word,mastered:false,translation:word==='האכל'?'the meal':word==='גרבים'?'socks':'meaning',match:'',form:''}));
    const analysis=core.validateAnalysis({text:source,words},profile);
    const tokens=[];let cursor=0;
    core.words(source).forEach(word=>{
        if(word.index>cursor)tokens.push({str:source.slice(cursor,word.index),sep:true});
        tokens.push({str:word[0],nakdan:{options:(vocabulary[word[0]]||[word[0]]).map(w=>({w}))}});
        cursor=word.index+word[0].length;
    });
    if(cursor<source.length)tokens.push({str:source.slice(cursor),sep:true});
    const text=tokens.map(t=>t.sep?t.str:t.nakdan.options[0].w).join('');
    const issues=words.flatMap((w,i)=>vocabulary[w.word]&&i===words.findIndex(x=>x.word===w.word)?[{wordIndex:i,kind:'nikud',reason:'Choose the reading that fits this sentence.'}]:[]);
    return {text,readerResult:{...core.buildResult(text,analysis,tokens),vowelChoices:wordChoices(text,text,tokens)},vocalizationReview:createChoiceReview({text,issues},analysis,text,tokens)};
}
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
 try {
  const page=await browser.newPage({viewport:{width:1200,height:950}}),errors=[];let questionCalls=0,storyCalls=0,editCalls=0,failNextStory=false;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());if(url.hostname!=='reader.test')return route.abort();
   if(url.pathname==='/api/generate') {
    const request=route.request().postDataJSON();
    let data;
    if(request.sourceText){editCalls++;data=fixture(request.sourceText);}
    else if(request.worksheetVocabulary){
     questionCalls++; assert.ok(request.storyContext.includes('הָאֹכֶל'));assert.ok(request.storyContext.includes('גַּרְבַּיִם'));
     data=fixture('בגדים\n1. אילו בגדים אחרי האכל?\n[LINE]\n[LINE]\n2. מי לבש בגדים?\n[LINE]\n[LINE]',true);
    }else {storyCalls++;if(failNextStory){failNextStory=false;return route.fulfill({status:503,json:{error:'Simulated service failure'}});}data=fixture('בגדים\nאחרי האכל אריק לבש גרבים. האכל על השלחן.');}
    return route.fulfill({contentType:'text/event-stream',body:'data: '+JSON.stringify({type:'result',status:200,data})+'\n\n'});
   }
   try {await route.fulfill({path:path.join(repo,decodeURIComponent(url.pathname))});}catch{await route.abort();}
  });
  await page.goto('http://reader.test/PeninaPlus-Reader/index.html');
  await page.locator('#vocab-file-a').setInputFiles(path.join(repo,'PeninaPlus-Reader/David_Mastered_Vocabulary.xlsx'));
  await page.waitForFunction(()=>uploadedVocabA!==null);
  await page.locator('#theme').fill('בגדים');
  await page.locator('#questions-lang').selectOption('Hebrew');
  await page.locator('#question-count').selectOption('2');
  await page.locator('input[name=question-placement][value=end]').check();
  await page.locator('#include-worksheet').check();
  await page.locator('#generate-btn').click();
  const dialog=page.locator('#vowel-review-dialog');await dialog.waitFor({state:'visible'});
  assert.equal(questionCalls,0,'questions wait for the user to finish the reading review');
  assert.ok(core.normalizeWord(await page.locator('#story-output').textContent()).includes('גרבים'));
  assert.equal(await page.locator('#download-pdf-btn').isDisabled(),true);
  assert.equal(await page.locator('#vowel-review-accept').isDisabled(),true);
  await page.locator('#vowel-review-fields fieldset').nth(0).getByRole('radio',{name:'הָאֹכֶל Dicta suggestion',exact:true}).check();
  assert.equal(await page.evaluate(()=>currentResult.words[2].word),'הָאֹכֶל');
  assert.equal(await page.evaluate(()=>currentResult.words[6].word),'הׇאֳכֵל','the repeated occurrence is not silently changed');
  assert.ok(await page.evaluate(()=>currentResult.notes.some(note=>note.word==='הָאֹכֶל')));
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  assert.equal(questionCalls,0);assert.equal(await page.locator('#resume-vowel-review').isVisible(),true);
  assert.equal(await page.locator('#save-json-btn').isDisabled(),true);
  await page.locator('#resume-vowel-review').click();await dialog.waitFor({state:'visible'});
  assert.equal(await page.locator('#vowel-review-fields fieldset').nth(0).getByRole('radio',{name:'הָאֹכֶל Keep current',exact:true}).isChecked(),true);
  const custom=page.getByRole('textbox',{name:'Your vocalization for word 2'});
  await custom.fill('כלב');assert.match(await page.locator('#vowel-review-error').textContent(),/same letters/);
  assert.equal(await page.locator('#vowel-review-accept').isDisabled(),true);
  await page.locator('#vowel-review-fields fieldset').nth(1).getByRole('radio',{name:'גַּרְבַּיִם Dicta suggestion',exact:true}).check();
  await page.setViewportSize({width:390,height:844});
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'review fits a phone viewport');
  await dialog.screenshot({path:path.join(output,'mobile-vowel-review.png')});
  await page.locator('#vowel-review-accept').click();
  await page.waitForFunction(()=>pendingVowelReview?.kind==='worksheet');
  assert.equal(questionCalls,1);assert.equal(storyCalls,1);
  await page.locator('#vowel-review-fields fieldset').nth(0).getByRole('radio',{name:'הָאֹכֶל Dicta suggestion',exact:true}).check();
  await page.locator('#vowel-review-accept').click();await dialog.waitFor({state:'hidden'});
  assert.ok(await page.evaluate(()=>currentWorksheet.worksheet.questions[0].text.includes('הָאֹכֶל')));
  assert.ok(await page.evaluate(()=>currentWorksheet.worksheet.notes.some(note=>note.word==='הָאֹכֶל')));
  assert.equal(await page.locator('#save-json-btn').isEnabled(),true);
  const downloadPromise=page.waitForEvent('download');await page.locator('#save-json-btn').click();
  const download=await downloadPromise,backup=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
  assert.ok(backup.readerResult.text.includes('גַּרְבַּיִם'));assert.ok(backup.worksheet.worksheet.questions[0].text.includes('הָאֹכֶל'));
  assert.ok(!backup.settings.some(setting=>setting.name?.startsWith('vowel-choice-')));
  // Edited Hebrew questions use the same review and retain their draft.
  await page.locator('#edit-questions-btn').click();
  await page.locator('#question-edit-1').fill('מה היה אחרי האכל?');
  await page.locator('#save-question-edits').click();
  await page.locator('#question-save-with-nikud').click();
  await dialog.waitFor({state:'visible'});
  assert.equal(editCalls,1);assert.equal(await page.locator('#question-editor').isVisible(),false);
  await page.locator('#vowel-review-fields fieldset').nth(0).getByRole('radio',{name:'הָאֹכֶל Dicta suggestion',exact:true}).check();
  await page.locator('#vowel-review-accept').click();await dialog.waitFor({state:'hidden'});
  assert.ok(await page.evaluate(()=>currentWorksheet.worksheet.questions[0].text.includes('הָאֹכֶל')));
  // A completed story can be opened by clicking any occurrence; edits are transactional.
  const apiCallsBefore=storyCalls+questionCalls+editCalls;
  const socks=page.locator('#story-output [data-vowel-index="5"]');
  const originalStory=await page.evaluate(()=>currentRawStory);
  await socks.click();await dialog.waitFor({state:'visible'});
  assert.equal(await page.locator('#vowel-review-title').textContent(),'Edit word nikkud');
  assert.ok(await page.getByRole('radio',{name:'גַּרְבַּיִם Dicta suggestion',exact:true}).isVisible());
  const editor=page.getByRole('textbox',{name:'Your vocalization for word 1'});
  await editor.evaluate(input=>{const position=input.value.indexOf('ב')+1;input.focus();input.setSelectionRange(position,position);input.dispatchEvent(new Event('select'));});
  assert.ok((await page.locator('.vowel-selected-letter').textContent()).includes('ב'));
  await page.getByRole('button',{name:'Hiriq',exact:true}).click();
  assert.ok((await editor.inputValue()).normalize('NFD').includes('בִּ'.normalize('NFD')));
  assert.equal(await page.evaluate(()=>currentRawStory),originalStory,'manual changes remain a draft before Save');
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.equal(await page.evaluate(()=>currentRawStory),originalStory);
  await socks.focus();await page.keyboard.press('Enter');await dialog.waitFor({state:'visible'});
  await page.getByRole('button',{name:'Letter 3: ב',exact:true}).click();
  await page.getByRole('button',{name:'Hiriq',exact:true}).click();
  await dialog.getByRole('button',{name:'Save changes',exact:true}).click();await dialog.waitFor({state:'hidden'});
  assert.ok(await page.evaluate(()=>currentResult.words[5].word.normalize('NFD').includes('בִּ'.normalize('NFD'))));
  assert.equal(await page.evaluate(()=>currentResult.words[6].word),'הׇאֳכֵל');
  assert.ok(await page.evaluate(()=>currentResult.notes.some(note=>note.word.normalize('NFD').includes('בִּ'.normalize('NFD')))));
  // Reopen the saved word and restore the actual Dicta alternative without an API request.
  await socks.click();await dialog.waitFor({state:'visible'});
  await page.getByRole('radio',{name:'גַּרְבַּיִם Dicta suggestion',exact:true}).check();
  await dialog.getByRole('button',{name:'Save changes',exact:true}).click();await dialog.waitFor({state:'hidden'});
  // Hebrew questions use the same palette and retain their own footnotes.
  await page.locator('#questions-output [data-vowel-part="1"][data-vowel-index="3"]').click();
  await dialog.waitFor({state:'visible'});
  await page.getByRole('button',{name:'Letter 3: כ',exact:true}).click();
  await page.getByRole('button',{name:'Tsere',exact:true}).click();
  await dialog.screenshot({path:path.join(output,'mobile-letter-palette.png')});
  await dialog.getByRole('button',{name:'Save changes',exact:true}).click();await dialog.waitFor({state:'hidden'});
  assert.ok(await page.evaluate(()=>currentWorksheet.worksheet.questions[0].text.normalize('NFD').includes('הָאֹכֵל'.normalize('NFD'))));
  assert.ok(await page.evaluate(()=>currentWorksheet.worksheet.notes.some(note=>note.word.normalize('NFD')==='הָאֹכֵל'.normalize('NFD'))));
  assert.equal(storyCalls+questionCalls+editCalls,apiCallsBefore,'manual editing uses saved Dicta choices, not another AI request');
  const secondDownload=page.waitForEvent('download');await page.locator('#save-json-btn').click();
  const savedEdit=await secondDownload, savedFile=await savedEdit.path();
  const savedBackup=JSON.parse(fs.readFileSync(savedFile,'utf8'));
  assert.ok(savedBackup.worksheet.worksheet.questions[0].vowelChoices[3].includes('הָאֹכֶל'));
  await page.locator('#vocab-file-a').setInputFiles({name:'Edited-vowels.json',mimeType:'application/json',buffer:fs.readFileSync(savedFile)});
  await page.waitForFunction(()=>document.getElementById('vocab-upload-status-a').textContent.startsWith('Restored'));
  await page.locator('#questions-output [data-vowel-part="1"][data-vowel-index="3"]').click();await dialog.waitFor({state:'visible'});
  assert.ok(await page.getByRole('radio',{name:'הָאֹכֶל Dicta suggestion',exact:true}).isVisible());
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  // Integrated worksheets retain their section alignment after editing a story word.
  await page.evaluate(()=>{currentWorksheet={...currentWorksheet,placement:'sections',sections:ReaderCore.readingSections(currentRawStory),worksheet:{...currentWorksheet.worksheet,questions:currentWorksheet.worksheet.questions.map(q=>({...q,section:0}))}};renderStoryToScreen();});
  await page.locator('#questions-output [data-vowel-scope="story"][data-vowel-index="5"]').click();await dialog.waitFor({state:'visible'});
  await page.getByRole('button',{name:'Letter 3: ב',exact:true}).click();
  await page.getByRole('button',{name:'Hiriq',exact:true}).click();
  await dialog.getByRole('button',{name:'Save changes',exact:true}).click();await dialog.waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>currentWorksheet.sections.join(' ').replace(/\s+/g,' ').trim()),await page.evaluate(()=>currentRawStory.split('\n').slice(1).join(' ').replace(/\s+/g,' ').trim()));
  assert.ok(await page.evaluate(()=>currentWorksheet.worksheet.questions[0].text.normalize('NFD').includes('הָאֹכֵל'.normalize('NFD'))),'story edits preserve questions');
  // A failed replacement request must not strand the previous unfinished draft.
  await page.locator('#include-worksheet').uncheck();
  await page.locator('#generate-btn').click();await dialog.waitFor({state:'visible'});
  await page.locator('#vowel-review-fields fieldset').nth(0).getByRole('radio',{name:'הָאֹכֶל Dicta suggestion',exact:true}).check();
  await page.locator('#vowel-review-later').click();await dialog.waitFor({state:'hidden'});
  const kept=await page.evaluate(()=>currentRawStory);failNextStory=true;
  await page.locator('#generate-btn').click();
  await page.waitForFunction(()=>document.getElementById('reader-status').textContent.includes('Simulated service failure'));
  assert.equal(await page.evaluate(()=>currentRawStory),kept);
  await page.locator('#resume-vowel-review').click();await dialog.waitFor({state:'visible'});
  assert.equal(await page.locator('#vowel-review-fields fieldset').nth(0).getByRole('radio',{name:'הָאֹכֶל Keep current',exact:true}).isChecked(),true);
  await page.locator('#vowel-review-fields fieldset').nth(1).getByRole('radio',{name:'גַּרְבַּיִם Dicta suggestion',exact:true}).check();
  await page.locator('#vowel-review-accept').click();await dialog.waitFor({state:'hidden'});
  // Non-vowel concerns require an explicit acknowledgement, not a fake Dicta fix.
  const contextData=fixture('בגדים\nאחרי האכל');contextData.vocalizationReview.items[0].kind='context';
  await page.evaluate(data=>{window.contextReview=resolveVowelReview(data,()=>{},()=>true);},contextData);
  await dialog.waitFor({state:'visible'});
  assert.equal(await page.locator('#vowel-review-accept').isDisabled(),true);
  assert.equal(await page.locator('#vowel-review-fields input[type=radio]').count(),0);
  await page.getByRole('checkbox',{name:'I have checked the meaning and want to keep this wording.'}).check();
  await page.locator('#vowel-review-accept').click();await dialog.waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>window.contextReview),true);
  assert.deepEqual(errors,[]);
  console.log('PASS: completed drafts, occurrence-specific Dicta choices, footnotes, pause/resume, invalid custom vowels, mobile layout, automatic question continuation, question review, cursor/letter palette, finished-word save/cancel, integrated layout, saved alternatives, failed replacement recovery and backup. Artifacts: '+output);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
