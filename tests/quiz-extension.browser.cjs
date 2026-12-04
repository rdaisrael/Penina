// Real MV3 worker/content scripts; all web requests are intercepted locally.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=path.resolve(__dirname,'../extensions/penina-classroom'),profile=fs.mkdtempSync(path.join(os.tmpdir(),'penina-extension-'));
const base='https://classroom.google.com/u/2';
const account='<button aria-label="Google Account: Teacher (teacher@school.test)">Account</button>';
const people=`${account}<a href="${base}/c/MTIz/gb/sort-name/default">Grades</a><ul>${[['101','a@school.test'],['102','b@school.test']].map(([id,email])=>`<li role="listitem" data-student-id="${id}"><button aria-label="Options for student Student ${id}" onclick="this.nextElementSibling.hidden=false" onkeydown="if(event.key==='Escape')this.nextElementSibling.hidden=true">Menu</button><div hidden role="menu"><div role="menuitem" aria-label="Email ${email}">Email student</div></div></li>`).join('')}</ul>`;
const grades=`<style>table{border-collapse:collapse}td{padding:0;width:210px;height:90px}td:first-of-type .grade-box,tbody tr:nth-child(2) td{border:1px solid #aaa}.grade-box{box-sizing:border-box;height:90px;padding:18px 12px}tbody tr:nth-child(2) .grade-box{border:0}button{font-size:18px}</style>${account}<a href="${base}/r/MTIz/sort-name">People</a><table role="grid"><thead><tr><th>Students</th><th><a href="${base}/c/MTIz/a/NDU2/submissions/by-status/and-sort-name/list">Quiz</a></th></tr></thead><tbody>${['101','102'].map((id,i)=>`<tr><th><a href="${base}/c/MTIz/sp/${Buffer.from(id).toString('base64')}/all/default">Same Name</a></th><td role="gridcell"><div class="grade-box" aria-label="${i?12:13} out of 12"><button>${i?12:13}</button>${i?12:13} out of 12</div></td></tr>`).join('')}</tbody></table>`;
(async()=>{
 const launch=()=>chromium.launchPersistentContext(profile,{headless:true,channel:'chromium',args:[`--disable-extensions-except=${root}`,`--load-extension=${root}`]});
 let context=await launch();
 try{
  let calls=[],fail=false,failReport=false;
  const routeHandler=async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.protocol==='chrome-extension:')return route.continue();
   if(url.hostname==='www.penina-hebrew.org'){
    if(url.pathname.startsWith('/api/')){const body=req.postDataJSON();calls.push(body);assert(['extension-assignments','extension-grades'].includes(body.action));
     const data=body.action==='extension-assignments'?{version:1,email:'teacher@school.test',assignments:[{classId:'a'.repeat(32),courseWorkId:'456'},{classId:'b'.repeat(32),courseWorkId:'789'}]}:{version:1,email:'teacher@school.test',courseWorkId:body.classId==='b'.repeat(32)?'789':'456',title:body.classId==='b'.repeat(32)?'Offscreen quiz':'Quiz one',className:'Sixth grade',gradingMode:'graded',students:[{email:'a@school.test',status:'graded',base:10,extra:3,total:13,max:12},{email:'b@school.test',status:'graded',base:9,extra:3,total:12,max:12}]};
     const rejected=fail || (failReport && body.classId==='b'.repeat(32));
     return route.fulfill({status:rejected?403:200,contentType:'application/json',body:JSON.stringify(rejected?{error:'Sign in to Penina.'}:data)});
    }
    return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Penina fixture</title><p>Signed in</p>'});
   }
   if(url.hostname==='classroom.google.com')return route.fulfill({contentType:'text/html',body:'<!doctype html><html><body>'+ (url.pathname.includes('/r/')?people:grades)+'</body></html>'});
   return route.abort();
  };
  await context.route('**/*',routeHandler);
  const penina=await context.newPage();await penina.goto('https://www.penina-hebrew.org/Penina-Quizzes/teacher/');
  const page=await context.newPage();await page.goto(base+'/r/MTIz/sort-name');
  await page.getByRole('button',{name:'Link student emails',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Linked 2 students'}).waitFor();
  await page.getByRole('link',{name:'Back to Grades',exact:true}).click();
  await page.getByRole('button',{name:'Load / refresh breakdown'}).click();
  await page.locator('.penina-grade-detail').filter({hasText:'Base: 10/12 · Extra: +3'}).waitFor();
  assert.deepEqual(await page.locator('.penina-grade-detail').allTextContents(),['Base: 10/12 · Extra: +3','Base: 9/12 · Extra: +3']);
  // Both inner-wrapper borders and borders on the td must enclose the note.
  const placement=await page.locator('.penina-grade-detail').evaluateAll(notes=>notes.map(note=>{
   const box=note.getBoundingClientRect(),host=note.parentElement.getBoundingClientRect(),button=note.closest('td').querySelector('button').getBoundingClientRect();
   return {inside:box.top>=host.top && box.bottom<host.bottom && box.left>=host.left && box.right<=host.right,belowGrade:box.top>=button.bottom,tag:note.parentElement.tagName};
  }));
  assert(placement.every(p=>p.inside && p.belowGrade),JSON.stringify(placement));
  assert.deepEqual(placement.map(p=>p.tag),['DIV','TD']);
  await page.screenshot({path:'/private/tmp/penina-extension-preview.png',fullPage:true});
  // Reports fetch every linked quiz, including columns not loaded in the grade grid.
  const downloaded=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download grades',exact:true}).click();
  const download=await downloaded,csv=fs.readFileSync(await download.path(),'utf8');
  assert.equal(download.suggestedFilename(),'Penina-class-123-grades.csv');
  assert(csv.includes('Offscreen quiz'));assert(csv.includes('Base: 10/12'));assert(csv.includes('Student 101'));
  assert(csv.includes('Base: 10/12\nExtra: +3\nFinal: 13/12'));
  assert(csv.startsWith('\uFEFF"Student","Quiz one","Offscreen quiz"'));
  await page.getByRole('button',{name:'Print grades',exact:true}).click();
  const report=page.locator('#penina-grade-report');await report.waitFor();
  assert.equal(await report.locator('.penina-report-matrix tbody tr').count(),2);
  assert.deepEqual(await report.locator('.penina-report-matrix thead th').allTextContents(),['Student','Quiz one','Offscreen quiz']);
  assert.equal(await report.locator('.penina-report-matrix tbody tr').first().locator('td').count(),2);
  assert.match(await report.innerText(),/Offscreen quiz/);assert.match(await report.innerText(),/10\/12/);
  await page.evaluate(()=>{new MutationObserver(records=>{if(records.some(r=>r.oldValue?.includes('penina-printing')))window.printCalledWithReport=true;}).observe(document.body,{attributes:true,attributeFilter:['class'],attributeOldValue:true});});
  await page.getByRole('button',{name:'Print / Save PDF',exact:true}).click();
  assert(await page.evaluate(()=>window.printCalledWithReport));
  await page.emulateMedia({media:'print'});await page.evaluate(()=>document.body.classList.add('penina-printing'));
  assert.equal(await page.locator('#penina-grade-panel').isVisible(),false);
  assert.equal(await report.locator('.penina-report-controls').isVisible(),false);
  assert.equal(await report.evaluate(e=>getComputedStyle(e).position),'static');
  assert.equal(await report.locator('.penina-report-matrix').isVisible(),false);
  assert.equal(await report.locator('.penina-report-print-group').isVisible(),true);
  await page.screenshot({path:'/private/tmp/penina-grade-report-preview.png',fullPage:true});
  await page.emulateMedia({media:'screen'});await page.evaluate(()=>document.body.classList.remove('penina-printing'));
  await page.getByRole('button',{name:'Close report',exact:true}).click();
  failReport=true;await page.getByRole('button',{name:'Print grades',exact:true}).click();
  await page.getByRole('status').filter({hasText:'No partial report was exported'}).waitFor();
  assert.equal(await page.locator('#penina-grade-report').count(),0);failReport=false;
  // DOM reorder and a Classroom grade edit must preserve student identity and flag mismatch.
  await page.evaluate(()=>{const body=document.querySelector('tbody');body.prepend(body.lastElementChild);body.lastElementChild.querySelector('[aria-label]').setAttribute('aria-label','11 out of 12');});
  await page.locator('.penina-grade-detail').filter({hasText:'differs from Classroom'}).waitFor();
  assert.equal((await page.locator('.penina-grade-detail').allTextContents())[0],'Base: 9/12 · Extra: +3');
  // Duplicate assignment identity suppresses annotations instead of guessing.
  await page.evaluate(()=>{const tr=document.querySelector('thead tr');tr.append(tr.lastElementChild.cloneNode(true));});
  await page.waitForFunction(()=>!document.querySelector('.penina-grade-detail'));
  await page.reload();await page.getByRole('button',{name:'Load / refresh breakdown'}).click();await page.locator('.penina-grade-detail').first().waitFor();
  fail=true;await page.getByRole('button',{name:'Load / refresh breakdown'}).click();await page.getByRole('status').filter({hasText:'Sign in to Penina.'}).waitFor();assert.equal(await page.locator('.penina-grade-detail').count(),0);
  assert.equal(await page.locator('.penina-grade-host,.penina-grade-static').count(),0);
  assert(calls.every(c=>c.courseId==='123'));assert(calls.some(c=>c.action==='extension-grades'));
  // Persist the actual linked roster beyond the former expiry and a full browser restart.
  const worker=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await worker.evaluate(async()=>{
   const key='roster:teacher@school.test:123',data=await chrome.storage.local.get(key);
   if(!data[key])throw Error('Roster was not persisted locally');
   data[key].at=Date.now()-7*24*60*60*1000;await chrome.storage.local.set(data);
  });
  await context.close();context=await launch();await context.route('**/*',routeHandler);fail=false;
  const reopenedPenina=await context.newPage();await reopenedPenina.goto('https://www.penina-hebrew.org/Penina-Quizzes/teacher/');
  const reopened=await context.newPage();await reopened.goto(base+'/c/MTIz/gb/sort-name/default');
  await reopened.getByRole('button',{name:'Load / refresh breakdown'}).click();
  await reopened.locator('.penina-grade-detail').filter({hasText:'Base: 10/12 · Extra: +3'}).waitFor();
  const restartedWorker=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const extensionId=new URL(restartedWorker.url()).host;
  const popup=await context.newPage();await popup.goto('chrome-extension://'+extensionId+'/popup.html');
  const isolated=await popup.evaluate(async()=>{
   const sender={id:chrome.runtime.id,tab:{id:1},url:'https://classroom.google.com/'};
   return sender;
  });
  const otherRosters=await restartedWorker.evaluate(async sender=>Promise.all([
   handle({type:'roster',course:'999',email:'teacher@school.test'},sender),
   handle({type:'roster',course:'123',email:'other@school.test'},sender)
  ]),isolated);
  assert(otherRosters.every(r=>r.students.length===0));
  await popup.locator('#clear').click();await popup.locator('#status').filter({hasText:'Cleared.'}).waitFor();
  await reopened.getByRole('button',{name:'Load / refresh breakdown'}).click();
  await reopened.getByRole('status').filter({hasText:'Open People'}).waitFor();
  assert.equal(await reopened.locator('.penina-grade-detail').count(),0);
  console.log('PASS: persistent roster after seven days and Chrome restart, teacher/course isolation, clearing saved links;  real Chrome MV3 worker, Penina bridge, roster linking, duplicate names, score rendering, row reorder, grade mismatch, duplicate columns, auth failure. All web traffic intercepted.');
 }finally{await context.close();fs.rmSync(profile,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
