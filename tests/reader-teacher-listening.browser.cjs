// Local microphone capture and page flow; upload/storage responses are simulated.
const {chromium}=require('playwright');
const path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const repo=path.resolve(__dirname,'..'),origin='https://reader.test',id='c'.repeat(64);
const text='ספר\nפסקה ראשונה\nפסקה שניה\nפסקה שלישית';
const sections=['פסקה ראשונה\n\nפסקה שניה','פסקה שלישית'];
const wav=Buffer.from(require('../Penina-Quizzes/question-audio').encode(new Float32Array(16000)));
const clips=[1,2].map(n=>({label:'Section '+n,audioUrl:`https://test.public.blob.vercel-storage.com/paragraph-${n}.wav`,durationMs:1000}));
const metadata={id,title:'ספר',voice:'teacher-v1',clips,audioUrl:clips[0].audioUrl,sourceHash:crypto.createHash('sha256').update(text).digest('hex')};
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE,args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']});
 try {
  const page=await browser.newPage(); const errors=[],uploads=[];let failUpload=true;
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.hostname==='test.public.blob.vercel-storage.com')return route.fulfill({contentType:'audio/wav',headers:{'Access-Control-Allow-Origin':'*'},body:wav});
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/api/game-scores') {
    if(route.request().method()==='GET')return route.fulfill({json:metadata});
    const body=route.request().postDataJSON();
    if(body.action==='teacher-upload'){
     if(failUpload){failUpload=false;return route.fulfill({status:503,json:{error:'Temporary storage failure.'}});}
     uploads.push(body); return route.fulfill({json:{saved:true,teacherAudio:{id:body.audioId,durationMs:1000}}});
    }
    assert.equal(body.action,'teacher-publish');assert.equal(body.mode,'section');assert.equal(body.text,text);assert.equal(body.recordings.length,2);assert.deepEqual(body.sections,sections);
    return route.fulfill({json:metadata});
   }
   try{return await route.fulfill({path:path.join(repo,decodeURIComponent(url.pathname))});}catch{return route.abort();}
  });
  await page.goto(origin+'/PeninaPlus-Reader/index.html');
  await page.evaluate(text=>{
   const profile={mode:'complete',words:[],verbs:[],nouns:[],adjs:[],forms:[]};
   const words=ReaderCore.words(text).map(([word])=>({word,mastered:false,translation:'meaning',match:'',form:''}));
   parseAndRenderOutput({text,readerResult:ReaderCore.buildResult(text,ReaderCore.validateAnalysis({text,words},profile))});
   document.getElementById('story-viewport').style.display='block';
   currentWorksheet={worksheet:{title:'Book',questions:[{number:1,text:'What happened?',lines:2,section:2},{number:2,text:'What happened last?',lines:2,section:0}],notes:[]},lang:'English',placement:'sections',sections:text.split('\n').slice(1)};
   document.getElementById('questions-viewport').style.display='block';renderStoryToScreen();
  },text);
  assert.equal(await page.locator('#teacher-story-recordings').isVisible(),false);
  await page.locator('#include-teacher-recording').check();
  assert.deepEqual(await page.locator('#teacher-story-recording-slots section > p[dir=rtl]').allTextContents(),sections);
  const save=page.locator('#save-teacher-recordings');assert(await save.isDisabled());
  for(let index=0;index<2;index++){
   const slot=page.locator('#teacher-story-recording-slots section').nth(index);
   await slot.getByRole('button',{name:'Record audio',exact:true}).click();
   await slot.getByRole('button',{name:'Stop recording',exact:true}).waitFor({state:'visible'});
   await page.waitForTimeout(1100);
   await slot.getByRole('button',{name:'Stop recording',exact:true}).click();await slot.locator('audio').waitFor();
  }
  await save.click();await page.getByText(/Temporary storage failure/).waitFor();
  assert.equal(await page.locator('#teacher-story-recording-slots audio').count(),2);
  await save.click();await page.getByText(/Recordings saved. Use Open Listening Page/).waitFor();
  assert.equal(uploads.length,2);
  for(const upload of uploads){const bytes=Buffer.from(upload.audio,'base64');assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),upload.audioId);}
  assert.equal(await page.locator('#story-audio-listen').getAttribute('href'),'/PeninaPlus-Reader/listen.html?id='+id);
  assert.equal(await page.locator('.story-listening-qr').count(),1);
  assert.equal(await page.evaluate(()=>storyAudio.getSaved().voice),'teacher-v1');
  await page.evaluate(()=>{window.print=()=>window.dispatchEvent(new Event('beforeprint'));});
  for (const button of ['print-story-only-btn','print-btn','print-questions-only-btn']) {
   await page.locator('#'+button).click();
   await page.emulateMedia({media:'print'});
   const qr=page.locator('.story-listening-qr:visible');
   assert.equal(await qr.count(),1,'each printed output has exactly one QR code');
   assert.equal(await qr.locator('a').getAttribute('href'),origin+'/PeninaPlus-Reader/listen.html?id='+id);
   if(button==='print-story-only-btn') {
    assert.equal(await page.locator('#story-output .story-listening-qr').isVisible(),true);
    assert.ok(!(await qr.innerText()).includes('answer the questions'));
   }
   if(button==='print-questions-only-btn') {
    assert.deepEqual(await page.locator('#questions-output .recording-section-label').allTextContents(),['Section 1','Section 2 — Whole-story review']);
    assert.equal(await page.locator('#questions-output .worksheet-reading-section').count(),0);
   }
   await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
   await page.emulateMedia({media:'screen'});
  }
  await page.evaluate(()=>{currentWorksheet=null;renderStoryToScreen();});
  assert.equal(await page.locator('#story-output .story-listening-qr').count(),0,'changed section boundaries invalidate the old recording link');
  assert.equal(await page.locator('#teacher-story-recording-slots audio').count(),0);
  assert.equal(await page.locator('#teacher-story-recording-slots section').count(),1);
  await page.goto(origin+'/PeninaPlus-Reader/listen.html?id='+id);
  await page.locator('#listen-controls').waitFor({state:'visible'});
  assert.equal(await page.locator('#listening-paragraph option').count(),2);
  await page.locator('#listening-paragraph').selectOption('1');
  await page.getByText('Section 2. Read by your teacher. Press Play to listen.',{exact:true}).waitFor();
  assert.equal(await page.locator('#download-recording').getAttribute('href'),clips[1].audioUrl+'?download=1');
  assert(await page.locator('#listening-speed').isVisible());
  await page.reload();await page.locator('#listen-controls').waitFor({state:'visible'});
  assert.deepEqual(errors,[]);
  console.log('Teacher capture, upload retry, ordered listening page, QR, saved reference, section selection, and reload passed.');
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
