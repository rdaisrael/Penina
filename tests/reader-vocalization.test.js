const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../PeninaPlus-Reader/reader-core');
const {reviewVocalization} = require('../lib/reader-vocalization');
const profile = {mode:'complete', words:[], verbs:[], nouns:[], adjs:[], forms:[]};
const source = 'אחרי\nהאכל גרבים';
const wrong = 'אַחֲרֵי\nהׇאֳכֵל גַּרְבִים';
const corrected = 'אַחֲרֵי\nהָאֹכֶל גַּרְבַּיִם';
const analysis = core.validateAnalysis({text:source, words:source.split(/\s+/).map((word,i) => ({word, mastered:false, translation:['after','the food','socks'][i], match:'', form:''}))}, profile);
const provider = (text, needsReview = false) => async () => JSON.stringify({text, needsReview});

test('marks-only corrections reach text, word offsets, and footnotes together', async () => {
    const reviewed = await reviewVocalization(wrong, analysis, provider(corrected));
    const result = core.buildResult(wrong, analysis, [], reviewed);
    assert.equal(result.text, corrected);
    assert.deepEqual(result.notes.map(n => n.word), corrected.split(/\s+/));
    for (const word of result.words) assert.equal(result.text.slice(word.start, word.start + word.word.length), word.word);
});

test('rejects rewritten words, layout changes, uncertain readings, and invalid responses', async () => {
    for (const text of [corrected.replace('ג', 'ס'), corrected + '.', corrected.replaceAll(' ', '\n')]) {
        await assert.rejects(reviewVocalization(wrong, analysis, provider(text)), /preserve the wording/);
    }
    await assert.rejects(reviewVocalization(wrong, analysis, provider(corrected, true)), /needs review/);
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
        return JSON.stringify({text:corrected, needsReview:false});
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
    assert.equal(result,'אָרִיק\nהָאֹכֶל אָרִיק');
});
