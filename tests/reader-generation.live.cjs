// Explicit provider check through the local handler; never accesses the deployed site.
// node --env-file=.dev.vars tests/reader-generation.live.cjs
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const handler=require('../api/generate'),core=require('../PeninaPlus-Reader/reader-core');
const upload=require('../PeninaPlus-Reader/vocabulary-upload'),ExcelJS=require('../PeninaPlus-Reader/vendor/exceljs-4.4.0.min.js');
(async()=>{
 assert.ok(process.env.OPENAI_API_KEY && process.env.DICTA_API_KEY,'Both OPENAI_API_KEY and DICTA_API_KEY must be loaded securely for the complete generation test.');
 const vocab=await upload.readExcel(fs.readFileSync(require.resolve('../PeninaPlus-Reader/David_Mastered_Vocabulary.xlsx')),ExcelJS);
 const profile={mode:'upload',words:[],verbs:vocab.verbs,nouns:vocab.nouns,adjs:vocab.adjs,forms:vocab.binyanim};
 const options={keepqq:true,addmorph:true,nodageshdefmem:false,patachma:false};
 const run=async body=>{
  const started=Date.now(),res={status(code){this.code=code;return this;},json(data){this.data=data;}};
  await handler({method:'POST',body:{...body,dictaOptions:options,dictaGenre:'modern'}},res);
  assert.equal(res.code,200,res.data?.error);
  assert.equal(res.data.text,res.data.readerResult.text);
  assert.equal(core.words(res.data.text).length,res.data.readerResult.words.length);
  return {data:res.data,elapsedMs:Date.now()-started};
 };
 const story=await run({prompt:'Write an intermediate everyday Modern Hebrew story about a child preparing for a school trip. Include a title on the first line and paragraphs separated by blank lines. Prefer the supplied mastered vocabulary and selected verb forms. No questions or answers.',readerVocabulary:profile,storyLength:'401-600 words'});
 core.validateStoryLength(story.data.text,'401-600 words');
 console.log(JSON.stringify({phase:'story',elapsedMs:story.elapsedMs,words:core.words(story.data.text).length,notes:story.data.readerResult.notes.length}));
 const plan=core.worksheetPlan(story.data.text,15);
 const worksheet=await run({prompt:`Create exactly 15 numbered Hebrew comprehension questions based only on this story. First line: the story title. No answers. Include exactly two [LINE] tokens on separate lines after every question. After each number start with [SECTION n], using these section numbers in question order: ${JSON.stringify(plan.targets)}. Questions with section 0 review the whole story; other questions must be answerable from that section or earlier. Sections: ${JSON.stringify(plan.sections)}. Preserve the exact format, for example: 1. [SECTION 1] מה קרה?\n[LINE]\n[LINE]\nStory:\n${story.data.text}`,worksheetVocabulary:profile,storyContext:story.data.text});
 const checked=core.validateWorksheet(worksheet.data.text,15,plan.targets);
 const filename=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'reader-generation-')),'result.json');
 fs.writeFileSync(filename,JSON.stringify({story,worksheet},null,2));
 console.log(JSON.stringify({phase:'questions',elapsedMs:worksheet.elapsedMs,questions:checked.questions.length,words:core.words(worksheet.data.text).length,artifact:filename}));
})().catch(error=>{console.error(error.message);process.exitCode=1;});
