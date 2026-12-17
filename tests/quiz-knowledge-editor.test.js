'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const vocab=require('../lib/quiz-vocabulary');
const builder=fs.readFileSync(require.resolve('../Penina-Quizzes/builder/builder.js'),'utf8');
const student=fs.readFileSync(require.resolve('../Penina-Quizzes/custom/quiz.js'),'utf8');
const source={rows:[{kind:'knowledge',word:'Who?',definition:'Hillel',definitionDistractors:['Shammai'],knowledgeLanguage:'english'}],count:1,types:['choice'],direction:'ltr',wordBank:true};
function editor(questions){
    const elements=new Map();
    const document={getElementById(id){
        if(!elements.has(id))elements.set(id,{textContent:'',querySelectorAll:()=>[],addEventListener(){},showModal(){this.open=true;},removeAttribute(k){delete this[k];}});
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
test('Source-only draft guides teachers to generation before preview',()=>{
    const {$,window}=editor([]);
    let settings=false;
    $('openVocabulary').click=()=>{settings=true;};
    assert.equal($('editQuestions').textContent,'Go to quiz settings');
    $('preview').onclick();
    assert.ok(settings);assert.ok(!window.child);
    assert.match($('vocabularyCoverage').textContent,/Generate quiz questions/);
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
