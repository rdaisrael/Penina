const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../PeninaPlus-Reader/reader-core');
const profile = {mode:'complete',words:['ספר'],verbs:[],nouns:[],adjs:[],forms:[]};
const fixture = () => ({lang:'Hebrew',placement:'sections',sections:['ספר'],worksheet:{title:'ספר',titleNoteIds:[null],notes:[{id:1,word:'מדוע',translation:'why'}],questions:[
    {number:1,text:'מדוע ספר?',section:1,lines:2,noteIds:[1,null]},
    {number:2,text:'מדוע ספר?',section:0,lines:4,noteIds:[1,null]}
]}});
function analyze(saved) {
    const text = core.worksheetAnalysisText(saved);
    const words = core.words(text).map(([word]) => ({word,mastered:false,translation:word==='ספר'?'book':'meaning',match:'',form:''}));
    return core.buildResult(text.replaceAll('ספר','סֵפֶר'), core.validateAnalysis({text,words},profile,text));
}
test('edits preserve placement and answer space, never mutate saved output, and clear only obsolete notes', () => {
    const saved=fixture(), before=structuredClone(saved);
    const edited=core.editWorksheetQuestions(saved,['מי קורא ספר?','מדוע ספר?']);
    assert.deepEqual(saved,before);
    assert.deepEqual(edited.worksheet.questions.map(q=>[q.number,q.section,q.lines]),[[1,1,2],[2,0,4]]);
    assert.deepEqual(edited.worksheet.questions[0].noteIds,[null,null,null]);
    assert.deepEqual(edited.worksheet.questions[1].noteIds,[1,null]);
    for(const drafts of [[''],['  ','מדוע ספר?'],['a'.repeat(2001),'מדוע ספר?']]) assert.throws(()=>core.editWorksheetQuestions(saved,drafts));
});
test('supplied-text analysis reapplies pointing and notes while preserving edited wording, line breaks, and assignments', () => {
    const edited=core.editWorksheetQuestions(fixture(),['מי קורא ספר?\nהסבר.','מדוע ספר?']);
    const result=analyze(edited), updated=core.applyWorksheetAnalysis(edited,result);
    assert.equal(updated.worksheet.questions[0].text,'מי קורא סֵפֶר?\nהסבר.');
    assert.deepEqual(updated.worksheet.questions.map(q=>[q.number,q.section,q.lines]),[[1,1,2],[2,0,4]]);
    assert.equal(updated.worksheet.questions[0].noteIds[2],null,'mastered vocabulary gets no note');
    assert.equal(updated.worksheet.notes[0].word,'מי');
    assert.equal(core.worksheetAnalysisText(updated),result.text);
    assert.equal(edited.worksheet.questions[0].text,'מי קורא ספר?\nהסבר.');
});
test('mismatched responses, changed wording, missing words, broken note references and altered layout are rejected', () => {
    const saved=fixture(), result=analyze(saved);
    for(const invalid of [
        {...result,sourceText:'different'},
        {...result,words:result.words.slice(1)},
        {...result,notes:[]},
        {...result,text:result.text.replace('?','!')},
        {...result,text:result.text.replace('מ','ל'),words:result.words.map((w,i)=>i===1?{...w,word:w.word.replace('מ','ל')}:w)}
    ]) assert.throws(()=>core.applyWorksheetAnalysis(saved,invalid),/did not match/);
});
