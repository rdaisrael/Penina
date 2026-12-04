const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../PeninaPlus-Reader/reader-core');
const {reviewVocalization} = require('../lib/reader-vocalization');
const profile = {mode:'complete', words:[], verbs:[], nouns:[], adjs:[], forms:[]};
const source = 'אחרי\nהאכל גרבים';
const wrong = 'אַחֲרֵי\nהׇאֳכֵל גַּרְבִים';
const corrected = 'אַחֲרֵי\nהָאֹכֶל גַּרְבַּיִם';
const analysis = core.validateAnalysis({text:source, words:source.split(/\s+/).map((word,i) => ({word, mastered:false, translation:['after','the food','socks'][i], match:'', form:''}))}, profile);
const provider = (text, needsReview = false) => async () => JSON.stringify({text, needsReview,issues:needsReview?[{wordIndex:1,kind:'nikud',reason:'Two possible readings.'}]:[]});

test('marks-only corrections reach text, word offsets, and footnotes together', async () => {
    const reviewed = await reviewVocalization(wrong, analysis, provider(corrected));
    const result = core.buildResult(wrong, analysis, [], reviewed.text);
    assert.equal(result.text, corrected);
    assert.deepEqual(result.notes.map(n => n.word), corrected.split(/\s+/));
    for (const word of result.words) assert.equal(result.text.slice(word.start, word.start + word.word.length), word.word);
});

test('preserves the draft for manual review when generated words cannot be aligned', async () => {
    for (const text of [corrected.replace('ג', 'ס'), corrected + ' ספר', 'אחרי', '']) {
        const pending = await reviewVocalization(wrong, analysis, provider(text));
        assert.equal(pending.text, wrong);
        assert.deepEqual(pending.issues.map(issue => issue.wordIndex), [0,1,2]);
        const review = createChoiceReview(pending, analysis, wrong, []);
        assert.deepEqual(review.items.map(item => item.word), core.words(wrong).map(word => word[0]));
    }
});

test('copies aligned vowels into original layout without generated formatting', async () => {
    for (const text of [corrected + '.', corrected.replaceAll(' ', '\n'), '```\n' + corrected + '\n```']) {
        const result = await reviewVocalization(wrong, analysis, provider(text));
        assert.equal(result.text, corrected);
        assert.deepEqual(result.issues, []);
    }
    const layout = '1. ' + wrong + '\r\n___ <br> English!';
    const result = await reviewVocalization(layout, analysis, provider(corrected));
    assert.equal(result.text, '1. ' + corrected + '\r\n___ <br> English!');
});

test('retains uncertain readings and rejects malformed responses and provider failures', async () => {
    const pending = await reviewVocalization(wrong, analysis, provider(corrected, true));
    assert.equal(pending.text,corrected);
    assert.equal(pending.issues[0].wordIndex,1);
    await assert.rejects(reviewVocalization(wrong, analysis, async () => 'invalid'), /unreadable/);
    await assert.rejects(reviewVocalization(wrong, analysis, async () => JSON.stringify({text:corrected})), /preserve/);
    await assert.rejects(reviewVocalization(wrong, analysis, async () => {throw new Error('timeout');}), /timeout/);
});

test('review receives story context, word meanings, cancellation and a bounded request', async () => {
    const signal = new AbortController().signal;
    const storyContext = 'Arik dressed after eating.';
    await reviewVocalization(wrong, analysis, async (prompt, options) => {
        assert.ok(prompt.includes(storyContext));
        assert.ok(prompt.includes('socks'));
        assert.ok(prompt.includes('never blanket substitutions'));
        assert.equal(options.signal, signal);
        assert.equal(options.maxAttempts, 1);
        assert.equal(options.timeoutMs, 45000);
        return JSON.stringify({text:corrected, needsReview:false,issues:[]});
    }, {signal, storyContext});
});

test('Dicta spelling changes remain validated and reflect reviewed vowels', () => {
    const fullSource = 'האוכל\nהאוכל';
    const a = core.validateAnalysis({text:fullSource,words:fullSource.split('\n').map(word => ({word,mastered:false,translation:'the food',match:'',form:''}))}, profile);
    const tokens = [{str:fullSource,nakdan:{options:[{w:'הׇאֳכֵל\nהׇאֳכֵל'}]}}];
    const result = core.buildResult('הׇאֳכֵל\nהׇאֳכֵל', a, tokens, 'הָאֹכֶל\nהָאֹכֶל');
    assert.deepEqual(result.spellingChanges, [{source:'האוכל', pointed:'הָאֹכֶל'},{source:'האוכל', pointed:'הָאֹכֶל'}]);
    assert.throws(() => core.buildResult('הׇאֳכֵל\nהׇאֳכֵל', a, [], 'הָאֹכֶל'), /changed the source/);
    assert.throws(() => core.buildResult('הׇאֳכֵל\nהׇאֳכֵל', a, tokens, 'הַכֶּלֶב'), /changed the source/);
});

test('preserves a proper name when review attempts a different pronunciation', async () => {
    const text = 'אָרִיק\nהׇאֳכֵל אָרִיק';
    const a = {words:[{word:'אריק',translation:'Arik',isName:true},{word:'האכל',translation:'the food'},{word:'אריק',translation:'Arik',isName:true}]};
    const result = await reviewVocalization(text,a,provider('אֵרִיק\nהָאֹכֶל אֵרִיק'));
    assert.equal(result.text,'אָרִיק\nהָאֹכֶל אָרִיק');
});

const {createChoiceReview} = require('../lib/reader-vocalization');
const {applyChoice} = require('../PeninaPlus-Reader/vowel-review');
test('Dicta choices are aligned by occurrence, deduplicated, and preserve consonants', () => {
    const tokens=[{str:'אחרי',nakdan:{options:[{w:'אַחֲרֵי'}]}},{str:'\n',sep:true},
        {str:'האכל',nakdan:{options:[{w:'הׇאֳכֵל'},{w:'הָ|אֹכֶל'},{w:'הָאֹכֶל'},{w:'הַכֶּלֶב'}]}},
        {str:' ',sep:true},{str:'גרבים',nakdan:{options:[{w:'גַּרְבִים'},{w:'גַּרְבַּיִם'}]}}];
    const review=createChoiceReview({text:wrong,issues:[{wordIndex:1,kind:'nikud',reason:'meal or eating'},{wordIndex:2,kind:'nikud',reason:'socks'}]},analysis,wrong,tokens);
    assert.deepEqual(review.items.map(i=>i.choices),[['הׇאֳכֵל','הָאֹכֶל'],['גַּרְבִים','גַּרְבַּיִם']]);
    const data={text:wrong,readerResult:core.buildResult(wrong,analysis,tokens),vocalizationReview:review};
    applyChoice(data,review.items[0],'הָאֹכֶל');
    assert.equal(data.readerResult.notes[1].word,'הָאֹכֶל');
    assert.equal(data.readerResult.words[2].word,'גַּרְבִים');
    applyChoice(data,review.items[1],'גַּרְבַּיִם');
    assert.equal(data.text,corrected);
    for(const word of data.readerResult.words)assert.equal(data.text.slice(word.start,word.start+word.word.length),word.word);
    assert.throws(()=>applyChoice(data,review.items[0],'הַכֶּלֶב'),/same letters/);
    assert.throws(()=>applyChoice(data,review.items[0],'האכל האכל'),/same letters/);
    assert.equal(data.text,corrected);
});

test('missing or misaligned Dicta alternatives are not invented', () => {
    const review={text:wrong,issues:[{wordIndex:1,kind:'nikud',reason:'uncertain'}]};
    assert.deepEqual(createChoiceReview(review,analysis,wrong,[]).items[0].choices,[]);
    assert.deepEqual(createChoiceReview(review,analysis,wrong,[{str:'אחר',nakdan:{options:[{w:'אַחֵר'}]}}]).items[0].choices,[]);
});

test('invalid review locations cannot select an unrelated word', async () => {
    for(const wordIndex of [-1,99,1.5]) {
        await assert.rejects(reviewVocalization(wrong,analysis,async()=>JSON.stringify({text:wrong,needsReview:true,issues:[{wordIndex,kind:'nikud',reason:'uncertain'}]})),/review locations/);
    }
});

const {setMark,letterAtCaret,repointResult,manualData,worksheetResult} = require('../PeninaPlus-Reader/vowel-review');
test('letter palette changes only the selected marks and preserves other marks', () => {
    const word='שָׁבַּת';
    assert.equal(setMark(word,1,'vowel','ִ').normalize('NFD'),'שָׁבִּת'.normalize('NFD'));
    assert.equal(setMark(word,0,'shin','\u05C2').normalize('NFD'),'שָׂבַּת'.normalize('NFD'));
    assert.equal(setMark(word,1,'dot','\u05BC').normalize('NFD'),'שָׁבַת'.normalize('NFD'));
    assert.equal(setMark(word,1,'vowel','').normalize('NFD'),'שָׁבּת'.normalize('NFD'));
    assert.equal(setMark('ךָ',0,'vowel','\u05C7').normalize('NFD'),'ךׇ'.normalize('NFD'));
    assert.equal(setMark('ו',0,'dot','\u05BC'),'וּ');
    assert.equal(setMark('מָֽה',0,'vowel','\u05B7').normalize('NFD'),'מַֽה'.normalize('NFD'));
    assert.throws(()=>setMark(word,1,'shin','\u05C1'),/does not apply/);
    assert.equal(letterAtCaret(word,word.indexOf('ב')+1),1);
    assert.equal(letterAtCaret(word,word.indexOf('ב')+3),1);
    assert.equal(letterAtCaret(word,word.length),2);
});

test('manual edits preserve other occurrences, source spelling and phrase footnotes', () => {
    const text='גַּן הַחַיּוֹת\nגַּן הַחַיּוֹת';
    const result={text,sourceText:'גן החיות\nגן החיות',words:core.words(text).map((word,i)=>({word:word[0],start:word.index,noteId:i%2?1:null,mastered:false})),notes:[{id:1,word:'גַּן הַחַיּוֹת',translation:'zoo'}]};
    const data=manualData(result,0);
    applyChoice(data,data.vocalizationReview.items[0],'גֵּן');
    assert.equal(result.text,text,'canceling cannot alter the original object');
    assert.equal(data.text,'גֵּן הַחַיּוֹת\nגַּן הַחַיּוֹת');
    assert.equal(data.readerResult.notes[0].word,'גֵּן הַחַיּוֹת');
    assert.equal(data.readerResult.sourceText,result.sourceText);
    assert.throws(()=>repointResult(result,text.replace('ג','ב')),/changed/);
    assert.deepEqual(data.vocalizationReview.items[0].choices,[],'older backups still support manual editing');
});

test('saved worksheet alternatives stay aligned through manual edits and are cleared for rewritten questions', () => {
    const saved={lang:'Hebrew',placement:'end',worksheet:{title:'ספר',titleNoteIds:[null],titleVowelChoices:[['סֵפֶר']],notes:[{id:1,word:'הָאֹכֶל',translation:'the food'}],questions:[{number:1,text:'מי הָאֹכֶל?',lines:2,noteIds:[null,1],vowelChoices:[[],['הָאֹכֶל','הָאֹכֵל']]}]}};
    const result=worksheetResult(saved),data=manualData(result,2);
    assert.deepEqual(data.vocalizationReview.items[0].choices,['הָאֹכֶל','הָאֹכֵל']);
    applyChoice(data,data.vocalizationReview.items[0],'הָאֹכֵל');
    const edited=core.applyWorksheetAnalysis(saved,data.readerResult);
    assert.equal(edited.worksheet.questions[0].text,'מי הָאֹכֵל?');
    assert.equal(edited.worksheet.notes[0].word,'הָאֹכֵל');
    assert.deepEqual(edited.worksheet.questions[0].vowelChoices,saved.worksheet.questions[0].vowelChoices);
    assert.equal(core.editWorksheetQuestions(edited,['מה עכשיו?']).worksheet.questions[0].vowelChoices,undefined);
});
