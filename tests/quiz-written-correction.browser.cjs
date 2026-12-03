const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHANNEL?{channel:process.env.PLAYWRIGHT_CHANNEL}:{})});
 try{
  const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!=='http://local.test')return route.abort();
   if(url.pathname.startsWith('/api/'))return route.fulfill({json:{email:'teacher@example.test',quizzes:[]}});
   let file=path.join(root,url.pathname);if(url.pathname.endsWith('/'))file=path.join(file,'index.html');
   if(!fs.existsSync(file))return route.fulfill({status:404,body:''});
   return route.fulfill({path:file,contentType:file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html'});
  });
  await page.goto('http://local.test/Penina-Quizzes/builder/');
  await page.locator('#type').selectOption('text');await page.locator('#add').click();
  const correction=page.locator('[data-field="correctionMode"]');assert.equal(await correction.inputValue(),'teacher');
  await correction.selectOption('computer');
  await page.locator('[data-field="answer"]').fill('שלום');
  await page.locator('[data-alternate-answers]').fill('peace\nshalom');
  await correction.selectOption('teacher');assert.equal(await page.locator('[data-alternate-answers]').count(),0);
  await correction.selectOption('computer');assert.equal(await page.locator('[data-alternate-answers]').inputValue(),'peace\nshalom');
  const data=await page.evaluate(()=>quiz.questions[0]);assert.equal(data.answer,'שלום');assert.deepEqual(data.alternateAnswers,['peace','shalom']);
  await page.addScriptTag({url:'http://local.test/Penina-Quizzes/custom/interactions.js'});
  await page.evaluate(()=>{document.body.innerHTML=QuizInteractions.controls({type:'text'},0);});
  const answer=page.locator('textarea');
  await answer.fill('שלום');assert.equal(await answer.evaluate(el=>getComputedStyle(el).direction),'rtl');
  await answer.fill('peace');assert.equal(await answer.evaluate(el=>getComputedStyle(el).direction),'ltr');
  assert.deepEqual(errors,[]);
  console.log('Local browser: default, mode switching, Hebrew answer and alternatives passed.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
