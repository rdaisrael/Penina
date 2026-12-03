// Real MV3 worker/content scripts; all web requests are intercepted locally.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=path.resolve(__dirname,'../extensions/penina-classroom'),profile=fs.mkdtempSync(path.join(os.tmpdir(),'penina-extension-'));
const base='https://classroom.google.com/u/2';
const account='<button aria-label="Google Account: Teacher (teacher@school.test)">Account</button>';
const people=`${account}<a href="${base}/c/MTIz/gb/sort-name/default">Grades</a><ul>${[['101','a@school.test'],['102','b@school.test']].map(([id,email])=>`<li role="listitem" data-student-id="${id}"><button aria-label="Options for student Student ${id}" onclick="this.nextElementSibling.hidden=false" onkeydown="if(event.key==='Escape')this.nextElementSibling.hidden=true">Menu</button><div hidden role="menu"><div role="menuitem" aria-label="Email ${email}">Email student</div></div></li>`).join('')}</ul>`;
const grades=`${account}<a href="${base}/r/MTIz/sort-name">People</a><table role="grid"><thead><tr><th>Students</th><th><a href="${base}/c/MTIz/a/NDU2/submissions/by-status/and-sort-name/list">Quiz</a></th></tr></thead><tbody>${['101','102'].map((id,i)=>`<tr><th><a href="${base}/c/MTIz/sp/${Buffer.from(id).toString('base64')}/all/default">Same Name</a></th><td role="gridcell"><div aria-label="${i?12:13} out of 12"><button>${i?12:13}</button>${i?12:13} out of 12</div></td></tr>`).join('')}</tbody></table>`;
(async()=>{
 const context=await chromium.launchPersistentContext(profile,{headless:true,channel:'chromium',args:[`--disable-extensions-except=${root}`,`--load-extension=${root}`]});
 try{
  let calls=[],fail=false;
  await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.hostname==='www.penina-hebrew.org'){
    if(url.pathname.startsWith('/api/')){const body=req.postDataJSON();calls.push(body);assert(['extension-assignments','extension-grades'].includes(body.action));
     const data=body.action==='extension-assignments'?{version:1,email:'teacher@school.test',assignments:[{classId:'a'.repeat(32),courseWorkId:'456'}]}:{version:1,email:'teacher@school.test',courseWorkId:'456',students:[{email:'a@school.test',status:'graded',base:10,extra:3,total:13,max:12},{email:'b@school.test',status:'graded',base:9,extra:3,total:12,max:12}]};
     return route.fulfill({status:fail?403:200,contentType:'application/json',body:JSON.stringify(fail?{error:'Sign in to Penina.'}:data)});
    }
    return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Penina fixture</title><p>Signed in</p>'});
   }
   if(url.hostname==='classroom.google.com')return route.fulfill({contentType:'text/html',body:'<!doctype html><html><body>'+ (url.pathname.includes('/r/')?people:grades)+'</body></html>'});
   return route.abort();
  });
  const penina=await context.newPage();await penina.goto('https://www.penina-hebrew.org/Penina-Quizzes/teacher/');
  const page=await context.newPage();await page.goto(base+'/r/MTIz/sort-name');
  await page.getByRole('button',{name:'Link student emails',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Linked 2 students'}).waitFor();
  await page.getByRole('link',{name:'Back to Grades',exact:true}).click();
  await page.getByRole('button',{name:'Load / refresh breakdown'}).click();
  await page.locator('.penina-grade-detail').filter({hasText:'Base: 10/12 · Extra: +3'}).waitFor();
  assert.deepEqual(await page.locator('.penina-grade-detail').allTextContents(),['Base: 10/12 · Extra: +3','Base: 9/12 · Extra: +3']);
  await page.screenshot({path:'/private/tmp/penina-extension-preview.png',fullPage:true});
  // DOM reorder and a Classroom grade edit must preserve student identity and flag mismatch.
  await page.evaluate(()=>{const body=document.querySelector('tbody');body.prepend(body.lastElementChild);body.lastElementChild.querySelector('[aria-label]').setAttribute('aria-label','11 out of 12');});
  await page.locator('.penina-grade-detail').filter({hasText:'differs from Classroom'}).waitFor();
  assert.equal((await page.locator('.penina-grade-detail').allTextContents())[0],'Base: 9/12 · Extra: +3');
  // Duplicate assignment identity suppresses annotations instead of guessing.
  await page.evaluate(()=>{const tr=document.querySelector('thead tr');tr.append(tr.lastElementChild.cloneNode(true));});
  await page.waitForFunction(()=>!document.querySelector('.penina-grade-detail'));
  await page.reload();await page.getByRole('button',{name:'Load / refresh breakdown'}).click();await page.locator('.penina-grade-detail').first().waitFor();
  fail=true;await page.getByRole('button',{name:'Load / refresh breakdown'}).click();await page.getByRole('status').filter({hasText:'Sign in to Penina.'}).waitFor();assert.equal(await page.locator('.penina-grade-detail').count(),0);
  assert(calls.every(c=>c.courseId==='123'));assert(calls.some(c=>c.action==='extension-grades'));
  console.log('PASS: real Chrome MV3 worker, Penina bridge, roster linking, duplicate names, score rendering, row reorder, grade mismatch, duplicate columns, auth failure. All web traffic intercepted.');
 }finally{await context.close();fs.rmSync(profile,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
