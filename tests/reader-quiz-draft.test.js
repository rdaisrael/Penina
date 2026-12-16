const test=require('node:test'),assert=require('node:assert/strict');
const {build,reopen}=require('../PeninaPlus-Reader/quiz-draft'),model=require('../lib/quiz-builder-model');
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

test('Reader footnotes follow section boundaries and the selected placement and display',()=>{
 const sections=['ספר ספר','בית','ספר ילד'];
 const story='כותרת\n'+sections.join('\n');
 const note=(id,word,translation)=>({id,word,translation});
 const footnotes={display:'first',placement:'page',words:[1,2,2,3,2,4].map(noteId=>({noteId})),
  notes:[note(1,'כותרת','title'),note(2,'ספר','book'),note(3,'בית','house'),note(4,'ילד','child')]};
 const worksheet={lang:'Hebrew',placement:'sections',sections,worksheet:{questions:[
  {text:'איפה הספר?',section:2,noteIds:[1,null]},{text:'מי?',section:3}
 ],notes:[note(1,'איפה','where')]}};
 const args={story,worksheet,mode:'section',answerType:'recording',recordings,footnotes};
 const draft=build(args);
 for(const mode of ['section','entire'])for(const placement of ['page','end']){
  const clips=mode==='section'?recordings:recordings.slice(0,1);
  const published=build({...args,mode,recordings:clips,footnotes:{...footnotes,placement}});
  const reopened=reopen({...model.validateQuiz(published,true),published:true});
  assert.equal(reopened.readerResult.text.replace(/\n+/g,'\n'),story);
  assert.deepEqual(reopened.readerResult.notes,[]);
  assert.deepEqual(reopened.recordings,clips);
  assert.deepEqual(reopened.worksheet.worksheet.questions.map(q=>q.text),['איפה הספר?','מי?']);
 }
 const [first,question,last]=model.publicQuestions(model.validateQuiz(draft,true));
 assert.match(first.content,/^ספר\[1\] ספר\n\nבית\[2\]/);
 assert.match(first.content,/1\. ספר — book/);
 assert.match(first.content,/3\. איפה — where/);
 assert.equal(question.prompt,'איפה[3] הספר?');
 assert.doesNotMatch(first.content,/title|child/);
 assert.match(last.content,/^ספר\[1\] ילד\[2\]/);
 assert.match(last.content,/2\. ילד — child/);
 assert.doesNotMatch(last.content,/house|where/);
 const end=build({...args,footnotes:{...footnotes,placement:'end',display:'all'}}).questions;
 assert.match(end[0].content,/^ספר\[1\] ספר\[1\]/);
 assert.doesNotMatch(end[0].content,/Footnotes/);
 assert.match(end[2].content,/^ספר\[1\] ילד\[4\]/);
 assert.match(end[2].content,/2\. בית — house/);
 assert.equal(end[2].content.match(/book/g).length,1);
 const entire=build({...args,mode:'entire',recordings:recordings.slice(0,1)}).questions[0];
 assert.match(entire.content,/^כותרת\[1\]/);
 assert.match(entire.content,/1\. כותרת — title/);
 assert.equal(entire.content.match(/Footnotes/g).length,1);
 const hidden=build({...args,footnotes:{...footnotes,display:'none'}}).questions;
 assert.equal(hidden[0].content,sections.slice(0,2).join('\n\n'));
 assert.equal(hidden[1].prompt,'איפה הספר?');
});

test('six teacher formats support both student answer types and reopen without leaking listening text',()=>{
 const sections=['שלום אבא','בית שלום'];
 const story='כותרת\n'+sections.join('\n\n');
 const worksheet={lang:'English',placement:'sections',sections,worksheet:{questions:[{text:'Who?',section:1},{text:'Where?',section:2}]}};
 const footnotes={words:[null,1,2,3,1].map(noteId=>({noteId})),notes:['שלום','אבא','בית'].map((word,i)=>({id:i+1,word,translation:'meaning'})),display:'first',placement:'end'};
 for(const format of ['read','listen','both'])for(const mode of ['section','entire'])for(const answerType of ['text','recording']){
  const clips=format==='read'?[]:mode==='entire'?recordings.slice(0,1):recordings;
  const draft=build({story,worksheet,answerType,footnotes,format,mode,recordings:clips});
  const valid=model.validateQuiz(draft,true);
  const pages=valid.questions.filter(q=>q.type==='section');
  assert.equal(pages.length,mode==='section'?2:1);
  assert.equal(valid.questions.filter(q=>q.type===answerType).length,2);
  for(const q of valid.questions)assert.equal(!!q.teacherAudio,format!=='read');
  if(format==='listen'){
   assert.doesNotMatch(JSON.stringify(model.publicQuestions(valid)),/שלום אבא|בית שלום|readerSource/);
   assert.match(pages[0].content,/Glossary[\s\S]*אבא[\s\S]*שלום/);
   assert.equal(pages[0].content.split('שלום').length,2);
  }else for(const page of pages)assert.match(page.content,/Footnotes/);
  const copy=reopen({...valid,published:true,readerSource:draft.readerSource});
  assert.equal(copy.readerResult.text,story);
  assert.deepEqual(copy.recordings,clips);
 }
});

test('story and question homographs stay distinct in all six quiz formats',()=>{
 const core=require('../PeninaPlus-Reader/reader-core');
 const analyze=(word,translation,prefix)=>{
  const text='כותרת\n'+word;
  const words=[{word:'כותרת',translation:'title',match:'כותרת',mastered:true,form:''},
   {word,translation,prefix,mastered:false,form:'',match:''}];
  return core.buildResult(text,core.validateAnalysis({text,words},
   {mode:'complete',words:['כותרת'],nouns:[],verbs:[],adjs:[],forms:[]}));
 };
 const reading=analyze('בַּסֵּפֶר','in the book','ב');
 const question=analyze('סִפֵּר','told','');
 const worksheet={lang:'Hebrew',placement:'end',worksheet:{notes:question.notes,
  questions:[{text:'סִפֵּר?',noteIds:[question.words[1].noteId]}]}};
 for(const mode of ['section','entire']) for(const format of ['read','listen','both']){
  const quiz=build({story:reading.text,worksheet,mode,format,answerType:'text',
   recordings:recordings.slice(0,1),footnotes:{...reading,display:'first'}});
  const content=quiz.questions[0].content;
  assert.match(content,/בַּסֵּפֶר — in the book/);
  assert.match(content,/סִפֵּר — told/);
  assert.doesNotMatch(content,/book; told/);
 }
});
