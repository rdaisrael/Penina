'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const vocab=require('../lib/quiz-vocabulary');
const builder=fs.readFileSync(require.resolve('../Penina-Quizzes/builder/builder.js'),'utf8');
const student=fs.readFileSync(require.resolve('../Penina-Quizzes/custom/quiz.js'),'utf8');
const source={rows:[{kind:'knowledge',word:'Who?',definition:'Hillel',definitionDistractors:['Shammai'],knowledgeLanguage:'english'}],count:1,types:['choice'],direction:'ltr',wordBank:true};
function editor(questions){
    const elements=new Map();
    const document={getElementById(id){
        if(!elements.has(id))elements.set(id,{textContent:'',querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},showModal(){this.open=true;},removeAttribute(k){delete this[k];}});
        return elements.get(id);
    },querySelectorAll:()=>[]};
    const sessionStorage={setItem(k,v){this[k]=v;},removeItem(k){delete this[k];}};
    const window={open(url){this.child={url,storage:{...sessionStorage}};return this.child;},addEventListener(){}};
    const ctx=vm.createContext({document,sessionStorage,window,crypto,structuredClone,TeacherAudio:{ready(){},render:()=>'',refresh(){}},
        QuizScoring:require('../Penina-Quizzes/custom/scoring'),QuizPicture:require('../Penina-Quizzes/picture'),
        QuizQuestionConversion:require('../Penina-Quizzes/builder/question-conversion'),draft:{questions,vocabulary:source}});
    vm.runInContext(builder.slice(0,builder.indexOf('TeacherAudio.bind();'))+'\nquiz=draft;render();',ctx);
    return {ctx,$:document.getElementById,window,sessionStorage};
}
function readPreview(ctx,url,parent,storage){
    const previewKey=new URL(url,'https://example.test').searchParams.get('preview');
    return vm.runInNewContext(student.slice(student.indexOf('function previewSnapshot'),student.indexOf('\n',student.indexOf('const previewQuiz=')))+'\npreviewQuiz',
        {previewKey,window:{parent},sessionStorage:{getItem:k=>storage[k]},QuizPicture:ctx.QuizPicture});
}
test('Source-only draft offers generation for editing and student preview',async()=>{
    const {ctx,$,window}=editor([]);
    assert.match($('summary').textContent,/1 source item/);
    assert.equal($('editQuestions').textContent,'Generate and edit questions');
    assert.equal($('previewTop').hidden,false);
    let calls=0;
    ctx.generateVocabularyQuestions=async()=>{calls++;return false;};
    await $('preview').onclick();
    await $('editQuestions').onclick();
    assert.equal(calls,2);
    assert.ok(!window.child);
    assert.match(ctx.libraryItems([{count:0,sourceCount:9}]),/9 source items/);
});
test('Knowledge-only generation shows editable type and repeated student previews',async()=>{
    const questions=await vocab.questions(source);
    const {ctx,$,window,sessionStorage}=editor(questions);
    assert.match($('questions').innerHTML,/1\. Multiple choice/);
    assert.match($('questions').innerHTML,/data-action="change-type"/);
    assert.equal($('editQuestions').textContent,'Edit questions');
    const written=ctx.QuizQuestionConversion.create(questions[0],'text',source.rows);
    assert.equal(written.answer,'Hillel');
    for(let i=0;i<2;i++){
        $('previewTop').onclick();
        const result=readPreview(ctx,window.child.url,{},window.child.storage);
        assert.equal(result.questions[0].prompt,'Who?');assert.equal(result.vocabulary,undefined);
        assert.ok(!Object.keys(sessionStorage).some(k=>k.startsWith('ppquiz-preview:')));
    }
});
test('Blocked tabs and full storage fall back to the same student quiz',async()=>{
    const {ctx,$,window,sessionStorage}=editor(await vocab.questions(source));
    window.open=()=>null;
    for(const full of [false,true]){
        if(full)sessionStorage.setItem=()=>{throw Object.assign(Error(),{name:'QuotaExceededError'});};
        $('preview').onclick();
        assert.ok($('previewDialog').open);
        const result=readPreview(ctx,$('previewQuestions').src,window,{});
        assert.equal(result.questions[0].answer[0],'Hillel');
        $('previewDialog').onclose();assert.equal(window.inlineQuizPreview,undefined);
    }
});
test('Nine knowledge rows with only four distractor sets generate without inventing choices',async()=>{
    const rows=Array.from({length:9},(_,i)=>({...source.rows[0],word:'Question '+(i+1),definition:'Answer '+i,
        definitionDistractors:[0,1,4,5].includes(i)?['Wrong '+i]:[]}));
    rows[8].definition='Left';
    const config={...source,rows,types:['text','choice','gaps'],autoCount:true};
    const questions=await vocab.questions(config);
    assert.equal(questions.length,9);
    assert.equal(new Set(questions.map(q=>q.vocabularyTerms[0].word)).size,9);
    for(const types of [config.types,['choice'],['choice','match','gaps']]){
        const generated=await vocab.questions({...config,types});
        assert.equal(generated.length,9);
        for(const i of [2,3,6,7]){
            assert.equal(generated[i].type,'text');assert.equal(generated[i].answer,rows[i].definition);
        }
        assert.equal(generated[8].type,'choice');
        assert.deepEqual(new Set(generated[8].choices),new Set(['Left','Right']));
        for(const q of generated.slice(0,8).filter(q=>q.type!=='text')){
            const row=rows.find(row=>row.word===q.vocabularyTerms[0].word);
            assert.deepEqual(new Set(q.choices),new Set([row.definition,...row.definitionDistractors]));
        }
    }
});
test('Binary questions keep exactly two options across languages, batches and formats',async()=>{
    const pairs=[['Yes','No'],['TRUE!','FALSE!'],['left','right'],['Hot','Cold'],['כן','לא'],['אֱמֶת','שֶׁקֶר'],['ימין','שמאל'],['חַם','קַר']];
    const examples=pairs.flatMap(([a,b])=>[[a,b],[b,a]]);
    const rows=examples.map(([definition],i)=>({word:'Question '+i,kind:'knowledge',definition,definitionDistractors:[]}));
    const before=structuredClone(rows);
    for(const type of ['choice','gaps','text','match']){
        const config={rows,types:[type],autoCount:true};
        const coverage=vocab.coverage(config);
        assert.equal(coverage.questionCount,rows.length);
        const questions=[...await vocab.questions(config),...await vocab.questions({...config,offset:10})];
        for(const [i,[answer,opposite]] of examples.entries()){
            const q=questions[i];
            assert.equal(q.type,type==='match'?'choice':type);
            if(type==='text'){
                assert.equal(q.answer,answer);assert.deepEqual(q.conversionDistractors,[opposite]);
            }else{
                assert.deepEqual(q.answer,[answer]);assert.equal(q.choices.length,2);
                assert.deepEqual(new Set(q.choices),new Set([answer,opposite]));
            }
        }
    }
    assert.deepEqual(rows,before);
});
test('Only standalone pairs get automatic choices, and saved banks and correct alternatives take precedence',async()=>{
    const rows=[
        {word:'שמאל',definition:'Left'},
        {word:'Why?',kind:'knowledge',definition:'Yes, because it is hot.'},
        {word:'Direction?',kind:'knowledge',definition:'Left',definitionDistractors:['Up','Down']},
        {word:'Either?',kind:'knowledge',definition:'Yes',additionalAnswers:['No']}
    ];
    const qs=await vocab.questions({rows,types:['choice']});
    assert.deepEqual(new Set(qs[0].choices),new Set(['Left','Right']));
    assert.equal(qs[1].type,'text');assert.deepEqual(new Set(qs[2].choices),new Set(['Left','Up','Down']));
    assert.equal(qs[3].type,'text');assert.deepEqual(qs[3].alternateAnswers,['No']);
});

test('Preview generates the loaded Knowledge draft once and retains teacher edits',async()=>{
    const {ctx,$,window}=editor([]);
    ctx.QuizVocabularyPlan=require('../Penina-Quizzes/builder/vocabulary-plan');
    vm.runInContext(fs.readFileSync(require.resolve('../Penina-Quizzes/builder/vocabulary.js'),'utf8')+'\nconnected=true;render();',ctx);
    let batches=0;
    ctx.api=async(action,config)=>{
        if(action==='vocabulary-coverage')return {coverage:vocab.coverage(config)};
        assert.equal(action,'vocabulary-questions');
        batches++;
        return {questions:await vocab.questions(config)};
    };
    await $('previewTop').onclick();
    assert.equal(readPreview(ctx,window.child.url,{},window.child.storage).questions[0].prompt,'Who?');
    assert.match($('summary').textContent,/^1 question /);
    assert.match($('questions').innerHTML,/change-type/);
    ctx.draft.questions[0].prompt='Edited';
    await $('preview').onclick();
    assert.equal(readPreview(ctx,window.child.url,{},window.child.storage).questions[0].prompt,'Edited');
    assert.equal(batches,1);
});
