const test=require('node:test'),assert=require('node:assert/strict');
const {build}=require('../PeninaPlus-Reader/quiz-draft'),model=require('../lib/quiz-builder-model');
const story='Title\nFirst paragraph\nSecond paragraph\nThird paragraph';
const worksheet={lang:'English',placement:'sections',sections:story.split('\n').slice(1),worksheet:{questions:[{text:'First question?',section:2},{text:'Second question?',section:3},{text:'Final question?',section:0}]}};
const recordings=[{id:'a'.repeat(64),durationMs:1000},{id:'b'.repeat(64),durationMs:2000}];
test('section drafts preserve reading, question order and relevant audio for typing and recording',()=>{
 for(const answerType of ['text','recording']){
  const quiz=build({story,worksheet,mode:'section',answerType,recordings});
  assert.doesNotThrow(()=>model.validateQuiz(quiz,true));
  assert.deepEqual(quiz.questions.map(q=>q.type),['section',answerType,'section',answerType,answerType]);
  assert.equal(quiz.questions[0].content,'First paragraph\n\nSecond paragraph');
  assert.deepEqual(quiz.questions.map(q=>q.teacherAudio.id),['a','a','b','b','b'].map(c=>c.repeat(64)));
  for(const q of quiz.questions.filter(q=>q.type===answerType)) {
   assert.equal(q.answer,'');assert.equal(q.direction,'ltr');
   if(answerType==='recording')assert.equal(q.recordingMinutes,3);
   else assert.equal(q.correctionMode,'teacher');
  }
 }
});
test('entire-story and end-question drafts keep every question with the recording',()=>{
 for(const placement of ['sections','end'])for(const mode of ['section','entire']){
  const current={...worksheet,lang:'Hebrew',placement};
  const clips=mode==='section' && placement==='sections'?recordings:recordings.slice(0,1);
  const quiz=build({story,worksheet:current,mode,answerType:'text',recordings:clips});
  assert.equal(quiz.questions.filter(q=>q.type==='text').length,3);
  assert(quiz.questions.every(q=>q.direction==='rtl'));
  assert.doesNotThrow(()=>model.validateQuiz(quiz,true));
 }
});
test('drafts reject missing recordings, questions, stale sections and builder size limits',()=>{
 const args={story,worksheet,mode:'section',answerType:'text',recordings};
 assert.throws(()=>build({...args,recordings:recordings.slice(0,1)}),/every section/);
 assert.throws(()=>build({...args,worksheet:null}),/Generate questions/);
 assert.throws(()=>build({...args,story:story+' changed'}),/current reading/);
 assert.throws(()=>build({...args,mode:'entire',recordings:recordings.slice(0,1),story:'X'.repeat(10001),worksheet:{...worksheet,placement:'end'}}),/too long/);
 assert.throws(()=>build({...args,worksheet:{...worksheet,worksheet:{questions:Array.from({length:100},()=>({text:'Question',section:0}))}},recordings:recordings.slice(0,1)}),/up to 100/);
});
