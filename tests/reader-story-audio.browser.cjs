// Local assets with simulated Phonikud/storage responses. No external calls.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const core=require('../PeninaPlus-Reader/reader-core');
const repo=path.resolve(__dirname,'..'),output=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'reader-audio-'));
const origin='https://reader.test',id='a'.repeat(64),audioUrl='https://test.public.blob.vercel-storage.com/story.mp3';
const text='הַסֵּפֶר\nהַיֶּלֶד קוֹרֵא סֵפֶר בַּבַּיִת.\nהוּא אוֹהֵב אֶת הַסֵּפֶר.';
const metadata={id,voice:'phonikud-piper-v1',title:'הַסֵּפֶר',audioUrl,sourceHash:crypto.createHash('sha256').update(text).digest('hex'),durationMs:1000};
const wav=Buffer.from(require('../Penina-Quizzes/question-audio').encode(new Float32Array(16000)));
const profile={mode:'upload',words:[],verbs:[],nouns:['ספר'],adjs:[],forms:[]};
const words=core.words(text).map(([word])=>({word,mastered:false,translation:'meaning',match:'',form:''}));
const readerResult=core.buildResult(text,core.validateAnalysis({text,words},profile));
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
 try {
  const context=await browser.newContext({viewport:{width:1200,height:950}}),page=await context.newPage();
  const errors=[],requests=[],generationRequests=[];let fail=false,failStory=false,notFound=false,gate=null,release,downloadGate=null,releaseDownload,failDownload=false;
  page.on('pageerror',error=>errors.push(error.message));
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin==='https://test.public.blob.vercel-storage.com') {
    if(downloadGate)await downloadGate;
    return route.fulfill({status:failDownload?503:200,contentType:'audio/wav',headers:{'Access-Control-Allow-Origin':'*'},body:wav});
   }
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/api/generate') {
    const request=route.request().postDataJSON();generationRequests.push(request);
    if(request.readerVocabulary && failStory)return route.fulfill({status:503,json:{error:'Story generation failed.'}});
    const data=request.readerVocabulary ? {text,readerResult}
     : {text:'The Book\n1. What does the boy read?\n[LINE]\n[LINE]\n2. Where is the boy?\n[LINE]\n[LINE]'};
    return route.fulfill({contentType:'text/event-stream',body:'data: '+JSON.stringify({type:'result',status:200,data})+'\n\n'});
   }
   if(url.pathname==='/api/game-scores') {
    assert.equal(url.searchParams.get('game'),'reader-audio');
    if(route.request().method()==='POST') {
     const request=route.request().postDataJSON();requests.push(request);assert.deepEqual(request,{text});
     assert.equal(route.request().headers().accept,'text/event-stream');
     if(gate)await gate;
     return route.fulfill({contentType:'text/event-stream',body:'data: '+JSON.stringify({type:'progress',stage:'recording'})+'\n\n: keep-alive\n\ndata: '+JSON.stringify({type:'result',status:fail?503:200,data:fail?{error:'Phonikud is busy. Please try again later.'}:metadata})+'\n\n'});
    }
    return route.fulfill({status:notFound?404:200,json:notFound?{error:'This recording could not be found.'}:metadata});
   }
   try{return await route.fulfill({path:path.join(repo,decodeURIComponent(url.pathname))});}catch{return route.abort();}
  });
  await page.goto(origin+'/PeninaPlus-Reader/index.html');
  assert.equal(await page.locator('.story-audio-tools').isVisible(),false);
  assert.equal(await page.locator('#include-story-audio').isChecked(),false);
  assert.equal(await page.locator('.story-audio-option').isVisible(),false);
  // Keep exercising legacy generated-audio support while its option is hidden in the product.
  await page.locator('.story-audio-option').evaluate(node=>node.style.display='');
  await page.locator('#theme').fill('A boy reading a book');
  await page.locator('#question-count').selectOption('2');
  await page.locator('#questions-lang').selectOption('English');
  await page.locator('input[name="question-placement"][value="end"]').check();
  await page.evaluate(()=>{uploadedVocabA={verbs:[],nouns:['ספר'],adjs:[],binyanim:[]};});
  assert.equal(await page.locator('#generate-btn').textContent(),'Generate Story');
  await page.locator('#generate-btn').click();
  await page.waitForFunction(()=>document.getElementById('reader-status').textContent.startsWith('Reading ready'));
  assert.equal(requests.length,0,'story alone does not create audio');
  await page.locator('#include-worksheet').check();
  assert.equal(await page.locator('#generate-btn').textContent(),'Generate Story and Questions');
  await page.locator('#generate-btn').click();
  await page.getByText('Worksheet ready.',{exact:true}).waitFor();
  assert.equal(requests.length,0,'questions without audio do not create audio');
  async function seed(lang='English',placement='end') {
   await page.evaluate(({text,lang,placement})=>{
    const profile={mode:'complete',words:[],verbs:[],nouns:[],adjs:[],forms:[]};
    const words=ReaderCore.words(text).map(([word])=>({word,mastered:false,translation:'meaning',match:'',form:''}));
    const result=ReaderCore.buildResult(text,ReaderCore.validateAnalysis({text,words},profile));
    parseAndRenderOutput({text,readerResult:result});
    const sections=text.split('\n').slice(1);
    currentWorksheet={lang,placement,sections,worksheet:{title:lang==='Hebrew'?'שאלות':'Questions',
     questions:[{number:1,text:lang==='Hebrew'?'מה קורא הילד?':'What does the boy read?',lines:3,section:1},
      {number:2,text:lang==='Hebrew'?'איפה הילד?':'Where is the boy?',lines:3,section:0}]}};
    document.getElementById('story-viewport').style.display='block';document.getElementById('questions-viewport').style.display='block';
    document.getElementById('generate-questions-btn').disabled=false;renderStoryToScreen();
   },{text,lang,placement});
  }
  await page.locator('#include-worksheet').uncheck();await page.locator('#include-story-audio').check();
  assert.equal(await page.locator('#generate-btn').textContent(),'Generate Story, Audio Recording');
  fail=true;await page.locator('#generate-btn').click();
  await page.getByText('Phonikud is busy. Please try again later.',{exact:true}).waitFor();
  assert.equal(await page.locator('#questions-viewport').isVisible(),false);
  assert.equal(await page.locator('#story-viewport').isVisible(),false,'failed recording keeps reading hidden until retry succeeds');
  assert.equal(await page.locator('.story-listening-qr').count(),0);assert(await page.locator('#create-story-audio').isEnabled());
  const generatedBeforeRetry=generationRequests.length;
  fail=false;await page.locator('#create-story-audio').click();await page.locator('#story-audio-links').waitFor({state:'visible'});
  assert.equal(await page.locator('#story-viewport').isVisible(),true,'successful audio retry reveals reading');
  assert.equal(generationRequests.length,generatedBeforeRetry,'audio retry does not regenerate the story or questions');
  await page.locator('#include-worksheet').check();
  assert.equal(await page.locator('#generate-btn').textContent(),'Generate Story, Questions, Audio Recording');
  await page.locator('.story-generate-controls').screenshot({path:path.join(output,'generate-options.png')});
  gate=new Promise(resolve=>release=resolve);
  await page.locator('#generate-btn').click();await page.getByText('Worksheet ready.',{exact:true}).waitFor();
  assert.equal(await page.locator('#story-viewport').isVisible(),false,'ready story waits for recording');
  assert.equal(await page.locator('#questions-viewport').isVisible(),false,'ready questions wait for recording');
  assert.equal(await page.locator('#generate-btn').textContent(),'Generating…','button stays generating until recording is ready');
  downloadGate=new Promise(resolve=>releaseDownload=resolve);
  release();gate=null;
  await page.getByText('Loading and preparing the full recording…',{exact:true}).waitFor();
  assert.equal(await page.locator('#generate-btn').textContent(),'Generating…','generation waits for full download');
  assert.equal(await page.locator('#questions-viewport').isVisible(),false,'preview waits for full download');
  failDownload=true;releaseDownload();downloadGate=null;
  await page.getByText('The recording could not be downloaded. Please retry.',{exact:true}).waitFor();
  const synthesesBeforeDownloadRetry=requests.length;
  failDownload=false;await page.locator('#create-story-audio').click();
  await page.locator('#story-audio-links').waitFor({state:'visible'});
  assert.equal(requests.length,synthesesBeforeDownloadRetry,'download retry reuses the saved recording');
  assert.equal(await page.locator('#generate-btn').textContent(),'Generate Story, Questions, Audio Recording');
  assert.match(await page.locator('#story-audio-player').getAttribute('src'),/^blob:/);
  assert.equal(await page.locator('#story-audio-speed').isVisible(),true);
  for (const speed of ['0.5','0.6','0.7','0.75','0.8','0.9','1','1.1','1.2','1.25','1.3','1.4','1.5','1.6','1.7','1.75','1.8','1.9','2']) {
   await page.locator('#story-audio-speed').selectOption(speed);
   await page.waitForFunction(speed=>document.getElementById('story-audio-player').dataset.preparedSpeed===speed && !document.getElementById('story-audio-player').hasAttribute('aria-busy'),speed);
   assert.deepEqual(await page.locator('#story-audio-player').evaluate(a=>[a.playbackRate,a.preservesPitch]),[1,true]);
   assert.ok(Math.abs(await page.locator('#story-audio-player').evaluate(a=>a.duration)-1/Number(speed))<0.01);
  }
  await page.locator('#story-audio-speed').selectOption('1');
  assert.equal(await page.locator('#create-story-audio').isVisible(),false);
  assert.equal(requests.length,3,'each selected generation requests audio once, plus one explicit retry');
  failStory=true;await page.locator('#generate-btn').click();
  await page.getByText('Error: Story generation failed.',{exact:true}).waitFor();failStory=false;
  assert.equal(requests.length,3,'failed stories never synthesize old text');
  assert.equal(await page.locator('#include-story-audio').isEnabled(),true);
  assert.equal(await page.locator('#questions-output .story-listening-qr').count(),1);
  assert.equal(await page.locator('#story-output .story-listening-qr').count(),0);
  assert.equal(await page.locator('.story-listening-qr a').getAttribute('href'),origin+'/PeninaPlus-Reader/listen.html?id='+id);
  assert.equal(await page.locator('#story-audio-download').getAttribute('href'),audioUrl+'?download=1');
  await page.locator('.story-listening-code').screenshot({path:path.join(output,'qr.png')});
  const downloadPromise=page.waitForEvent('download');await page.locator('#save-json-btn').click();
  const download=await downloadPromise,backup=fs.readFileSync(await download.path());
  assert.deepEqual(JSON.parse(backup).storyAudio,{id,voice:metadata.voice,sourceText:text});
  await page.evaluate(()=>{window.print=()=>{window.printedQR=document.querySelector('#questions-output .story-listening-qr a')?.href;};});
  await page.locator('#download-pdf-btn').click();assert.equal(await page.evaluate(()=>window.printedQR),origin+'/PeninaPlus-Reader/listen.html?id='+id);
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  for(const placement of ['end','sections'])for(const footnotes of ['end','page']) {
   await page.evaluate(({placement,footnotes})=>{
    currentWorksheet.placement=placement;document.getElementById('footnote-placement').value=footnotes;renderStoryToScreen();
   },{placement,footnotes});
   assert.equal(await page.locator('.story-listening-qr').count(),1);
   const number=await page.locator('#questions-output .reader-page').count();
   if(number)assert.equal(await page.locator('#questions-output .reader-page').first().locator('.story-listening-qr').count(),1);
   await page.emulateMedia({media:'print'});assert(await page.locator('.story-listening-qr').isVisible());
   assert.equal(await page.locator('.story-audio-tools').isVisible(),false);
   await page.pdf({path:path.join(output,placement+'-'+footnotes+'.pdf'),format:'Letter',printBackground:true});
   await page.emulateMedia({media:'screen'});
  }
  await page.locator('#edit-questions-btn').click();await page.locator('#question-edit-1').fill('What is the story about?');
  await page.locator('#save-question-edits').click();assert.equal(await page.locator('.story-listening-qr').count(),1);
  await page.locator('.story-audio-tools').screenshot({path:path.join(output,'saved-controls.png')});
  await page.locator('#questions-output').screenshot({path:path.join(output,'worksheet.png')});
  await seed();assert.equal(await page.locator('.story-listening-qr').count(),0);
  await page.locator('#include-story-audio').uncheck();
  const calls=requests.length;
  await page.locator('#vocab-file-a').setInputFiles({name:'Saved.json',mimeType:'application/json',buffer:backup});
  await page.locator('#story-audio-links').waitFor({state:'visible'});assert.equal(requests.length,calls,'restore loads saved audio without synthesizing');
  assert.equal(await page.locator('#include-story-audio').isChecked(),true);
  assert.equal(await page.locator('#generate-btn').textContent(),'Generate Story, Questions, Audio Recording');
  assert.equal(await page.locator('.story-listening-qr').count(),1);
  await seed();gate=new Promise(resolve=>release=resolve);await page.locator('#generate-btn').click();
  await page.getByText('Creating and saving the Phonikud recording…',{exact:true}).waitFor();
  await page.evaluate(()=>parseAndRenderOutput({text:currentResult.text,readerResult:currentResult}));
  release();gate=null;await page.waitForLoadState('networkidle');assert.equal(await page.locator('.story-listening-qr').count(),0);
  assert.equal(await page.locator('.story-audio-tools').isVisible(),false);
  await page.setViewportSize({width:390,height:844});await page.locator('.story-generate-controls').screenshot({path:path.join(output,'mobile-controls.png')});
  const mobileButton=await page.locator('#generate-btn').boundingBox();assert.ok(mobileButton.x>=0 && mobileButton.x+mobileButton.width<=390);
  const student=await context.newPage();student.on('pageerror',error=>errors.push(error.message));
  await student.setViewportSize({width:390,height:844});await student.goto(origin+'/PeninaPlus-Reader/listen.html?id='+id);
  await student.locator('#listen-controls').waitFor({state:'visible'});assert.equal(await student.locator('#story-title').textContent(),metadata.title);
  await student.waitForFunction(()=>document.getElementById('story-recording').readyState>=1);
  assert.equal(await student.locator('#listening-speed').isVisible(),true);
  for (const speed of ['0.5','0.6','0.7','0.75','0.8','0.9','1','1.1','1.2','1.25','1.3','1.4','1.5','1.6','1.7','1.75','1.8','1.9','2']) {
   await student.locator('#listening-speed').selectOption(speed);
   await student.waitForFunction(speed=>document.getElementById('story-recording').dataset.preparedSpeed===speed && !document.getElementById('story-recording').hasAttribute('aria-busy'),speed);
   assert.deepEqual(await student.locator('audio').evaluate(a=>[a.playbackRate,a.preservesPitch]),[1,true]);
   assert.ok(Math.abs(await student.locator('audio').evaluate(a=>a.duration)-1/Number(speed))<0.01);
  }
  await student.screenshot({path:path.join(output,'student-mobile.png')});
  assert.equal(await student.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  notFound=true;await student.reload();await student.getByText('This recording could not be found.',{exact:true}).waitFor();
  assert.equal(await student.locator('#listen-controls').isVisible(),false);
  notFound=false;await student.locator('#retry-recording').click();await student.locator('#listen-controls').waitFor({state:'visible'});
  await student.goto(origin+'/PeninaPlus-Reader/listen.html?id=bad');await student.getByText(/link is incomplete/).waitFor();
  assert.deepEqual(errors,[]);
  console.log('Passed all Generate combinations, automatic audio/retry, failed stories, MP3 links, print/PDF, backup restore, stale responses, mobile controls, and student playback. Artifacts: '+output);
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
