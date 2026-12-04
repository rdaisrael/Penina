const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {breakdown,compact}=require('../lib/quiz-extension');
const M=require('../extensions/penina-classroom/matching');
const g={pending:0,total:13,baseMax:12,automatic:[{index:0,score:10}],manual:[{index:1,score:3,extraCredit:true}]};
test('scores preserve bonus below maximum and teacher overrides',()=>{
 assert.deepEqual(breakdown(g,'custom-test'),{base:10,extra:3,total:13,max:12,savedAt:null});
 assert.equal(breakdown({...g,pending:1},'custom-test'),null);
 assert.equal(breakdown({...g,total:14},'custom-test'),null);
 assert.equal(breakdown({...g,total:11,automatic:[{index:0,score:8}]},'custom-test').extra,3);
 assert.equal(breakdown({...g,manual:[{index:12,score:3}]},'gemara-6-wl-2').extra,3);
});
test('reports exclude other classes/practice, suppress ambiguous attempts and omit answers',()=>{
 const a={quiz:'custom-test'},record={classId:'a',email:'Student@School.test',sub:'id',grading:g,answers:['secret']};
 const output=compact([record,{...record,classId:'b'},{...record,isClassTeacher:true}],a,'a');
 assert.equal(output.length,1);assert.equal(output[0].email,'student@school.test');assert.equal(output[0].base,10);assert.equal(output[0].answers,undefined);
 assert.equal(compact([record,record],a,'a')[0].status,'multiple-attempts');
});
test('matching requires numeric decoded identities, correct origin and course',()=>{
 assert.equal(M.context('https://classroom.google.com/u/2/c/MTIz/gb/sort-name/default').course,'123');
 assert.equal(M.linkId('/u/2/c/MTIz/a/NDU2/submissions','a','123'),'456');
 assert.equal(M.linkId('/u/2/c/MTIz/a/NDU2/submissions','a','999'),null);
 assert.equal(M.linkId('https://evil.test/c/MTIz/a/NDU2/submissions','a','123'),null);
 assert.match(M.label({status:'graded',base:10,extra:3,total:13,max:12},'13 out of 12'),/Base: 10\/12/);
 assert.match(M.label({status:'graded',base:10,extra:3,total:13,max:12},'12 out of 12'),/differs/);
 assert.match(M.label({status:'graded',base:10,extra:3,total:13,max:12},'No grade'),/not verified/);
});
test('Classroom edit-grade labels match column maxima without guessing missing grades',()=>{
 const score={status:'graded',base:18,extra:3,total:21,max:19};
 assert.equal(M.label(score,M.gradeText(['21 Edit grade for Student'],'Quiz title out of 19')),'Base: 18/19 · Extra: +3');
 assert.equal(M.label(score,M.gradeText(['21 Edit grade for Student'],'No due dateQuizmore_vertEditDeleteGrade allMark as completeReturn allout of 19')),'Base: 18/19 · Extra: +3');
 assert.match(M.label(score,M.gradeText(['20 Edit grade for Student'],'Quiz title out of 19')),/differs/);
 assert.equal(M.gradeText(['Add grade for Student'],'Quiz title out of 19'),'');
 assert.equal(M.gradeText(['21 Edit grade for Student'],'Quiz title'),'');
 assert.equal(M.gradeText(['21 Edit grade for Student'],'out of 19 out of 20'),'');
 assert.equal(M.gradeText(['21 out of 19','21 Edit grade for Student'],'out of 19'),'21 out of 19');
});
function harness(){
 const state={active:true,owner:'teacher',course:'123',reportCalls:0};
 const module={exports:{}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../lib/quiz-extension'),'utf8'),{module,require:n=>{
  if(n==='./quiz-teachers')return {registered:async()=>state.active?{userId:1}:null};
  if(n==='./quiz-custom-submissions')return async(req,res)=>{state.reportCalls++;state.reportHeaders=req.headers;assert.equal(req.body.action,'report');res.status(200).json({title:'Existing quiz',gradingMode:'graded',submissions:[{name:'Student',email:'student@school.test',sub:'student',classId:'a'.repeat(32),grading:g}]});};
  throw Error(n);
 }});
 const deps={fail:(status,msg)=>{throw Object.assign(Error(msg),{status});},google:async()=>({userId:'teacher'}),read:async()=>({owner:state.owner,courseId:state.course,courseWorkId:'456',quiz:'custom-test'}),list:async()=>({blobs:[{pathname:'quiz-google/classes/'+ 'a'.repeat(32)+'.txt'}]})};
 const user={sub:'teacher',userId:1,email:'teacher@school.test'};
 const run=(req={})=>{req.body={action:'extension-grades',courseId:'123',classId:'a'.repeat(32)};return module.exports.handle(req,user,deps);};
 return {state,run};
}
test('endpoint rejects wrong owner/class and inactive account before reading grades',async()=>{
 const h=harness(),result=await h.run();assert.equal(result.students[0].base,10);assert.equal(result.students[0].name,'Student');assert.equal(result.title,'Existing quiz');assert.equal(result.gradingMode,'graded');
 h.state.owner='other';await assert.rejects(h.run(),{status:403});assert.equal(h.state.reportCalls,1);
 h.state.owner='teacher';h.state.course='999';await assert.rejects(h.run(),{status:403});
 h.state.course='123';h.state.active=false;await assert.rejects(h.run(),{status:403});assert.equal(h.state.reportCalls,1);
});
test('report forwarding preserves real IncomingMessage origin and session headers',async()=>{
 const {IncomingMessage}=require('node:http');
 const req=new IncomingMessage({});
 req.headers={origin:'https://www.penina-hebrew.org',cookie:'test-session-cookie'};
 assert.equal({...req}.headers,undefined);
 const h=harness();
 await h.run(req);
 assert.strictEqual(h.state.reportHeaders,req.headers);
 assert.equal(req.body.action,'extension-grades');
});
test('Penina custom grades expose base and bonus separately after overrides',()=>{
 const model=require('../lib/quiz-builder-model');
 const quiz=model.validateQuiz({title:'Breakdown',durationMinutes:30,questions:[{type:'choice',prompt:'Base',points:12,choices:['A','B'],answer:['A']},{type:'text',prompt:'Bonus',answer:'Example',points:4,extraCredit:true}]});
 const grade=model.grade(quiz,[['A'],['Example']],{scores:[3],overrides:{0:10}});
 assert.equal(grade.total,13);assert.equal(grade.baseScore,10);assert.equal(grade.extraScore,3);assert.equal(grade.baseMax,12);
 const email=require('../lib/quiz-correction-email').correctedTest({record:{name:'Student',answers:[['A'],['Example']]},questions:quiz.questions,grading:grade,title:'Breakdown'});
 assert.match(email.text,/Base: 10\/12 · Extra credit: \+3/);assert.match(email.html,/Base: 10\/12 · Extra credit: \+3/);
});
