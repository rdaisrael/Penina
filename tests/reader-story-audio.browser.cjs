// Local assets with simulated Azure/storage responses. No external calls.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const repo=path.resolve(__dirname,'..'),output=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'reader-audio-'));
const origin='https://reader.test',id='a'.repeat(64),audioUrl='https://test.public.blob.vercel-storage.com/story.mp3';
const text='הַסֵּפֶר\nהַיֶּלֶד קוֹרֵא סֵפֶר בַּבַּיִת.\nהוּא אוֹהֵב אֶת הַסֵּפֶר.';
const metadata={id,voice:'he-IL-AvriNeural',title:'הַסֵּפֶר',audioUrl,sourceHash:crypto.createHash('sha256').update(text).digest('hex'),durationMs:1000};
const wav=Buffer.from(require('../Penina-Quizzes/question-audio').encode(new Float32Array(16000)));
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
 try {
  const context=await browser.newContext({viewport:{width:1200,height:950}}),page=await context.newPage();
  const errors=[],requests=[];let fail=false,notFound=false,gate=null,release;
  page.on('pageerror',error=>errors.push(error.message));
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin==='https://test.public.blob.vercel-storage.com')return route.fulfill({contentType:'audio/wav',body:wav});
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/api/game-scores') {
    assert.equal(url.searchParams.get('game'),'reader-audio');
    if(route.request().method()==='POST') {
     const request=route.request().postDataJSON();requests.push(request);assert.deepEqual(request,{text});
     assert.equal(route.request().headers().accept,'text/event-stream');
     if(gate)await gate;
     return route.fulfill({contentType:'text/event-stream',body:'data: '+JSON.stringify({type:'progress',stage:'recording'})+'\n\n: keep-alive\n\ndata: '+JSON.stringify({type:'result',status:fail?503:200,data:fail?{error:'Azure Speech has reached its usage limit. Please try again later.'}:metadata})+'\n\n'});
    }
    return route.fulfill({status:notFound?404:200,json:notFound?{error:'This recording could not be found.'}:metadata});
   }
   try{return await route.fulfill({path:path.join(repo,decodeURIComponent(url.pathname))});}catch{return route.abort();}
  });
  await page.goto(origin+'/PeninaPlus-Reader/index.html');
  assert(await page.locator('#create-story-audio').isDisabled());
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
  await seed();fail=true;await page.locator('#create-story-audio').click();
  await page.getByText('Azure Speech has reached its usage limit. Please try again later.',{exact:true}).waitFor();
  assert.equal(await page.locator('.story-listening-qr').count(),0);assert(await page.locator('#create-story-audio').isEnabled());
  fail=false;await page.locator('#create-story-audio').click();await page.locator('#story-audio-links').waitFor({state:'visible'});
  assert.equal(await page.locator('#story-audio-player').getAttribute('src'),audioUrl);
  assert(await page.locator('#create-story-audio').isDisabled());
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
    currentWorksheet.placement=placement;document.querySelector(`input[name="footnote-placement"][value="${footnotes}"]`).checked=true;renderStoryToScreen();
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
  const calls=requests.length;
  await page.locator('#vocab-file-a').setInputFiles({name:'Saved.json',mimeType:'application/json',buffer:backup});
  await page.locator('#story-audio-links').waitFor({state:'visible'});assert.equal(requests.length,calls,'restore loads saved audio without synthesizing');
  assert.equal(await page.locator('.story-listening-qr').count(),1);
  await seed();gate=new Promise(resolve=>release=resolve);await page.locator('#create-story-audio').click();
  await page.waitForFunction(()=>document.getElementById('create-story-audio').textContent.includes('Creating'));
  await page.evaluate(()=>parseAndRenderOutput({text:currentResult.text,readerResult:currentResult}));
  release();gate=null;await page.waitForLoadState('networkidle');assert.equal(await page.locator('.story-listening-qr').count(),0);
  assert(await page.locator('#create-story-audio').isEnabled());
  await page.setViewportSize({width:390,height:844});await page.locator('.story-audio-tools').screenshot({path:path.join(output,'mobile-controls.png')});
  const student=await context.newPage();student.on('pageerror',error=>errors.push(error.message));
  await student.setViewportSize({width:390,height:844});await student.goto(origin+'/PeninaPlus-Reader/listen.html?id='+id);
  await student.locator('#listen-controls').waitFor({state:'visible'});assert.equal(await student.locator('#story-title').textContent(),metadata.title);
  await student.waitForFunction(()=>document.getElementById('story-recording').readyState>=1);
  await student.locator('#listening-speed').selectOption('0.75');assert.equal(await student.locator('audio').evaluate(a=>a.playbackRate),0.75);
  await student.screenshot({path:path.join(output,'student-mobile.png')});
  assert.equal(await student.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  notFound=true;await student.reload();await student.getByText('This recording could not be found.',{exact:true}).waitFor();
  assert.equal(await student.locator('#listen-controls').isVisible(),false);
  notFound=false;await student.locator('#retry-recording').click();await student.locator('#listen-controls').waitFor({state:'visible'});
  await student.goto(origin+'/PeninaPlus-Reader/listen.html?id=bad');await student.getByText(/link is incomplete/).waitFor();
  assert.deepEqual(errors,[]);
  console.log('Passed audio creation/retry, MP3 links, both print layouts, PDF, backup restore, stale responses, and student playback controls. Artifacts: '+output);
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
