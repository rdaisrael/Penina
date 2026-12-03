const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHANNEL?{channel:process.env.PLAYWRIGHT_CHANNEL}:{})});
 try{
  const page=await browser.newPage();
  await page.route('**/*',route=>route.abort());
  await page.setContent('<main><form><section class="card" data-question="0"></section><section class="card" data-question="1"></section></form></main>');
  await page.addStyleTag({content:fs.readFileSync(path.join(root,'Penina-Quizzes/custom/quiz.css'),'utf8')});
  await page.addScriptTag({content:fs.readFileSync(path.join(root,'Penina-Quizzes/custom/interactions.js'),'utf8')});
  await page.evaluate(()=>{
   document.querySelector('[data-question="0"]').innerHTML=QuizInteractions.controls({type:'text'},0);
   document.querySelector('[data-question="1"]').innerHTML=QuizInteractions.controls({type:'text',pictureResponseMode:'markers',image:{markers:[{},{}]}},1);
   window.locked=false;window.saved={};window.changes=0;
   document.querySelector('form').addEventListener('input',e=>{window.saved[e.target.name]=e.target.value;window.changes++;});
   QuizInteractions.bind(document.querySelector('form'),()=>{},()=>!window.locked);
  });
  const first=page.locator('[data-question="0"]'),answer=first.locator('textarea'),toggle=first.locator('[data-hebrew-toggle]');
  assert.equal(await first.locator('.hebrew-keyboard').isVisible(),false);
  await toggle.click();assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  assert.equal(await first.locator('.hebrew-keyboard-row').nth(1).locator('button').allTextContents().then(a=>a.join('')),"/'קראטוןםפ");
  for(const letter of 'שלום')await first.locator(`[data-hebrew-key="${letter}"]`).click();
  assert.equal(await answer.inputValue(),'שלום');assert.equal(await page.evaluate(()=>saved['q0-0']),'שלום');
  await first.getByRole('button',{name:'Space',exact:true}).click();
  for(const letter of 'ספר')await first.locator(`[data-hebrew-key="${letter}"]`).click();
  assert.equal(await answer.inputValue(),'שלום ספר');
  await first.getByRole('button',{name:'Backspace',exact:true}).click();assert.equal(await answer.inputValue(),'שלום ספ');
  await answer.evaluate(el=>el.setSelectionRange(5,7));await first.locator('[data-hebrew-key="א"]').click();assert.equal(await answer.inputValue(),'שלום א');
  await first.getByRole('button',{name:'New line',exact:true}).click();assert.equal(await answer.inputValue(),'שלום א\n');
  await answer.evaluate(el=>{el.maxLength=el.value.length;});await first.locator('[data-hebrew-key="ב"]').click();assert.equal(await answer.inputValue(),'שלום א\n');
  await page.evaluate(()=>window.locked=true);await first.getByRole('button',{name:'Backspace',exact:true}).click();assert.equal(await answer.inputValue(),'שלום א\n');
  await page.evaluate(()=>window.locked=false);await answer.evaluate(el=>el.disabled=true);await first.getByRole('button',{name:'Backspace',exact:true}).click();assert.equal(await answer.inputValue(),'שלום א\n');
  const marker=page.locator('[data-question="1"] .written-control').nth(1);await marker.getByRole('button',{name:'Open Virtual Hebrew Keyboard'}).click();await marker.locator('[data-hebrew-key="ך"]').click();
  assert.equal(await marker.locator('textarea').inputValue(),'ך');assert.equal(await page.locator('[name="q1-0"]').inputValue(),'');
  // Buttons also work by tab focus and Enter, without submitting the quiz.
  await marker.locator('[data-hebrew-key="ם"]').focus();await page.keyboard.press('Enter');assert.equal(await marker.locator('textarea').inputValue(),'ךם');
  await page.setViewportSize({width:375,height:812});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await marker.getByRole('button',{name:'Close Virtual Hebrew Keyboard'}).click();assert.equal(await marker.locator('.hebrew-keyboard').isVisible(),false);
  console.log('Hebrew keyboard: standard rows, typing, saving, selection replacement, backspace, new line, limits, locked answers, marker targets, keyboard access, and mobile width passed.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
