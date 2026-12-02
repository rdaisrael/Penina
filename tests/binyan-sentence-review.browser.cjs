const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const core=require('../PeninaPlus-Binyan-Builder/core'),reader=require('../PeninaPlus-Reader/reader-core');
const {reviewSentences}=require('../lib/binyan-sentence-review'),adapter=require('../PeninaPlus-Binyan-Builder/sentence-review');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
 try{
 const page=await browser.newPage({viewport:{width:1280,height:950}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
 const url=new URL(route.request().url());if(url.hostname!=='binyan.test')return route.abort();
 if(url.pathname==='/api/generate'){
 const req=core.validateRequest(route.request().postDataJSON());
 const root=core.eligibleRoots(req)[req.pairs[0]][0];
 const result={lessons:req.pairs.map(pair=>({pair,root,meaning:'teach',explanation:'Present tense',forms:core.persons(pair).map(person=>({person,answer:core.catalogue.answers(root,pair,person)[0]}))})),questions:core.plan(req).map(q=>({...q,root,meaning:'teach',answer:core.catalogue.answers(root,q.pair,q.person)[0],alternative:'',sentence:'מוֹרָה ___ יֶלֶד.',words:reader.words('מוֹרָה יֶלֶד').map(([word])=>({word,translation:'context',mastered:false,match:'',form:'',prefix:'',isName:false})),phrases:[]}))};
 core.validateResult(result,req);
 const data=await reviewSentences(result,req,async()=>JSON.stringify({text:adapter.packet(result).text,needsReview:true,issues:[{wordIndex:0,kind:'nikud',reason:'Choose teacher vowels.'},{wordIndex:3,kind:'context',reason:'Check this subject against the answer.'}]}),{analyzer:async()=>{throw new Error('no suggestions');}});
 return route.fulfill({json:data});
 }
 try{return await route.fulfill({path:path.join(__dirname,'..',decodeURIComponent(url.pathname),url.pathname.endsWith('/')?'index.html':'')});}catch{return route.abort();}
 });
 await page.goto('http://binyan.test/PeninaPlus-Binyan-Builder/');await page.locator('#sample').click();
 await page.waitForFunction(()=>document.getElementById('upload-status').textContent.includes('6 roots'));
 await page.locator('input[value=learn]').check();await page.locator('#binyan').selectOption('פיעל');await page.locator('#group').selectOption('פיעל שלם');await page.locator('#tense').selectOption('הווה');
 for(const type of ['choice','conjugate','writing'])await page.locator(`input[name=exercise][value=${type}]`).uncheck();
 await page.locator('input[name=exercise][value=sentence]').check();await page.locator('#count').selectOption('6');
 await page.locator('#generate').click();await page.locator('#vowel-review-dialog[open]').waitFor({timeout:10000}).catch(async e=>{console.error(await page.locator('#generation-status').innerText(),errors);throw e;});
 assert.ok(await page.locator('#print').isDisabled());assert.ok(await page.locator('#vowel-review-accept').isDisabled());
 await page.locator('.vowel-review-custom').fill('מוֹרֶה');
 await page.locator('#vowel-review-later').click();await page.locator('#review-sentences').click();
 assert.equal(await page.locator('.vowel-review-custom').inputValue(),'מוֹרֶה');
 await page.locator('#vowel-review-fields input[type=checkbox]').check();
 await page.setViewportSize({width:390,height:844});
 assert.ok(await page.locator('#vowel-review-dialog').evaluate(el=>el.getBoundingClientRect().width<=innerWidth));
 await page.screenshot({path:'/private/tmp/binyan-sentence-review-mobile.png',fullPage:true});
 await page.locator('#vowel-review-accept').click();await page.waitForFunction(()=>!document.getElementById('print').disabled);
 assert.match(await page.locator('#student-sheet').innerText(),/מוֹרֶה/);assert.equal(await page.locator('#review-sentences').isHidden(),true);
 await page.locator('#generate').click();await page.locator('#vowel-review-dialog[open]').waitFor({timeout:10000}).catch(async e=>{console.error(await page.locator('#generation-status').innerText(),errors);throw e;});await page.locator('#vowel-review-later').click();
 await page.emulateMedia({media:'print'});assert.equal(await page.locator('#output').isVisible(),false);await page.emulateMedia({media:'screen'});
 assert.deepEqual(errors,[]);console.log('PASS: review, marks edit, pause/resume, context acknowledgment, mobile, note refresh and print lock.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
