// Local UI fixture; all non-local traffic is blocked. Server/storage/authorization
// integration is covered by the paper cases in quiz-builder.test.js.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const model=require('../lib/quiz-builder-model'),paper=require('../lib/quiz-paper');
const root=path.resolve(__dirname,'..'),quizId='custom-'+'a'.repeat(32),classId='b'.repeat(32);
const quiz={id:quizId,title:'Mixed paper and online quiz',questions:[{type:'choice',prompt:'Pick one',points:10,choices:['A','B'],answer:['A']},{type:'text',prompt:'Bonus',points:2,extraCredit:true}]};
const students=[{id:'online',name:'Online Student'},{id:'paper',name:'Paper Student',email:'paper@example.test'},{id:'waiting',name:'Waiting Student'}];
const records=[{id:'c'.repeat(32),sub:'online',name:'Online Student',email:'online@example.test',courseId:'course',classId,className:'Test class',submittedAt:new Date().toISOString(),answers:[['A'],['bonus']],grading:model.grade(quiz,[['A'],['bonus']],{scores:[1],savedAt:new Date().toISOString()})}];
const saved=[];let noGrade=false;
const server=http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname.startsWith('/api/')){
   let raw='';for await(const chunk of req)raw+=chunk;const body=raw?JSON.parse(raw):{},action=body.action || url.searchParams.get('action');let result={};
   if(action==='teacher')result={role:'teacher',apps:['quizzes']};
   else if(action==='config')result={configured:true,gradingMode:noGrade?'ungraded':'graded'};
   else if(action==='courses')result={email:'teacher@example.test',courses:[{id:'course',name:'Test class'}]};
   else if(action==='assignments')result={assignments:[{quiz:quizId,courseId:'course',className:'Test class'}]};
   else if(action==='report')result={title:quiz.title,gradingMode:noGrade?'ungraded':'graded',pointsRevision:0,questions:quiz.questions,submissions:noGrade?[]:records,roster:body.courseId?{classId,className:'Test class',assigned:true,students:model.rosterStatuses({classId,assigned:true,students},records,[])}:null};
   else if(action==='paper-save'){
    assert.equal(body.studentId,'paper');assert.equal(body.courseId,'course');saved.push(body);
    let record=records.find(r=>r.paper);if(!record){record={id:'d'.repeat(32),paper:true,courseId:'course',classId,className:'Test class',sub:'paper',name:'Paper Student',answers:[[],[]],submittedAt:new Date().toISOString()};records.push(record);}
    record.email=students.find(s=>s.id===body.studentId).email;record.grading=paper.grade(quiz,{...body,savedAt:new Date().toISOString(),studentSentAt:body.emailStudent?new Date().toISOString():null,classroomDraft:body.sendToClassroom,lmsSentAt:body.sendToClassroom?new Date().toISOString():null});result={id:record.id,grading:record.grading,...(body.emailStudent?{email:{to:record.email,status:'accepted'}}:{}),...(body.sendToClassroom?{classroom:{score:record.grading.total,maxPoints:10}}:{})};
   }else throw Error('Unexpected action '+action);
   res.setHeader('Content-Type','application/json');return res.end(JSON.stringify(result));
  }
  const file=path.resolve(root,'.'+decodeURIComponent(url.pathname));if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.statusCode=404;return res.end();}
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
 }catch(error){res.statusCode=503;res.end(JSON.stringify({error:error.message}));}
});
(async()=>{let browser;try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true});const context=await browser.newContext({viewport:{width:1100,height:900}});
 await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(origin+'/Penina-Quizzes/custom/teacher.html?quiz='+quizId+'&course=course&mode=review');
 const entry=page.locator('#paperForm');await entry.waitFor({state:'visible'});
 assert.equal(await entry.locator('select option').count(),3);assert(!await entry.locator('select').textContent().then(t=>t.includes('Online Student')));
 await entry.locator('select').selectOption('waiting');assert.equal(await page.locator('#reconnectPaperClassroom').isVisible(),true);assert.match(await entry.locator('.saveStatus').textContent(),/Reconnect Google Classroom/);
 await entry.locator('select').selectOption('paper');assert.equal(await page.locator('#reconnectPaperClassroom').isVisible(),false);assert.equal(await entry.getByLabel('School email').inputValue(),'paper@example.test');assert.equal(await entry.getByLabel('School email').getAttribute('readonly'),'');await entry.getByLabel('Base points earned',{exact:true}).fill('9.5');await entry.getByLabel('Extra-credit points earned',{exact:true}).fill('2');
 await entry.getByRole('button',{name:'Save paper scores',exact:true}).click();
 const card=page.locator('#submission-'+'d'.repeat(32));await card.waitFor();await page.waitForFunction(()=>document.querySelector('#submission-'+ 'd'.repeat(32)+' .saveStatus')?.textContent.includes('Paper scores saved'));
 assert.equal(saved.length,1);assert.equal(saved[0].email,undefined);assert.equal(saved[0].sendToClassroom,false);assert.match(await card.locator('summary').textContent(),/Paper quiz.*Final: 11.5\/10/s);
 assert.match(await page.locator('#rosterRows').textContent(),/Paper quiz/);assert.match(await page.locator('#summaryCaption').textContent(),/1 online quiz/);
 assert.match(await page.locator('#resultsRows').textContent(),/Base: 9.5 · Extra: \+2/);assert.equal(await card.locator('.review-question').count(),0);
 assert.equal(await entry.locator('select option').count(),2);
 await card.getByLabel('Base points earned',{exact:true}).fill('8');await card.getByRole('button',{name:'Save and send draft to Classroom',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#submission-'+ 'd'.repeat(32)+' .saveStatus')?.textContent.includes('Draft grade saved to Classroom: 10/10'));
 assert.equal(saved[1].sendToClassroom,true);assert.equal(saved[1].baseScore,8);
 const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#export').click()]);const csv=fs.readFileSync(await download.path(),'utf8');
 assert.match(csv,/"Method","Base points","Extra-credit points"/);assert.match(csv,/"Paper quiz","8","2"/);
 const lines=csv.trim().split('\r\n').map(line=>line.match(/"(?:[^"]|"")*"/g));assert(lines.every(row=>row.length===lines[0].length),'CSV columns align for paper and online students');
 await page.locator('#reportClass').selectOption('');await page.waitForFunction(()=>document.getElementById('paperEntry').hidden);
 await card.locator('summary').click();await card.getByLabel('Base points earned',{exact:true}).fill('7');await card.getByRole('button',{name:'Save paper scores',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#submission-'+ 'd'.repeat(32)+' .saveStatus')?.textContent.includes('Paper scores saved'));
 assert.equal(saved[2].courseId,'course','all-class edits keep their original assignment');
 await page.screenshot({path:'/tmp/penina-paper-desktop.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'/tmp/penina-paper-mobile.png',fullPage:true});
 await card.getByRole('button',{name:'Save and email scores',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#submission-'+ 'd'.repeat(32)+' .saveStatus')?.textContent.includes('Score email accepted for delivery'));
 assert.equal(saved[3].emailStudent,true);assert.equal(saved[3].sendToClassroom,false);assert.match(await card.locator('summary').textContent(),/Emailed to Student/);
 noGrade=true;await page.reload();await page.waitForFunction(()=>document.getElementById('reportHeading').textContent==='Review responses in Penina');assert.equal(await page.locator('#paperEntry').isVisible(),false);
 assert.deepEqual(errors,[]);console.log('Paper quiz browser checks passed: mixed roster, totals, badges, editing, Classroom request, aligned CSV, all-class editing, paper email action and sent indicator, no grade exclusion.');
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}})().catch(error=>{console.error(error);process.exitCode=1;});
