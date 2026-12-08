const test = require('node:test');
const assert = require('node:assert/strict');
const {generateReaderAnalysis} = require('../lib/reader-response');

const profile = {mode:'complete', words:[], verbs:[], nouns:[], adjs:[], forms:[]};
const data = {text:'כותרת\nספר', words:['כותרת','ספר'].map(word => ({
    word, mastered:false, translation:'meaning', match:'', form:''
})), phrases:[]};
const timeout = () => Object.assign(new Error('AI generation took too long.'), {code:'OPENAI_TIMEOUT', retryable:true});

test('a first analysis completing after the old 110-second cutoff is accepted without regeneration', async () => {
    let clock = 0, calls = 0;
    const result = await generateReaderAnalysis('Story', profile, undefined, async (_, options) => {
        calls++;
        assert.equal(options.timeoutMs, 180000);
        clock = 130000;
        return JSON.stringify(data);
    }, undefined, {now:() => clock});
    assert.equal(calls, 1);
    assert.equal(result.text, data.text);
});

test('service retries and content repairs consume only the remaining shared budget', async () => {
    for (const serviceFailure of [true, false]) {
        let clock = 0;
        const limits = [];
        const result = await generateReaderAnalysis('Story', profile, undefined, async (_, options) => {
            limits.push(options.timeoutMs);
            if (limits.length === 1) {
                clock = serviceFailure ? 180000 : 170000;
                if (serviceFailure) throw timeout();
                return JSON.stringify({...data, words:[]});
            }
            return JSON.stringify(data);
        }, undefined, {now:() => clock});
        assert.deepEqual(limits, [180000, serviceFailure ? 40000 : 50000]);
        assert.equal(result.words.length, 2);
    }
});

test('budget exhaustion does not start another provider request', async () => {
    let clock = 0, calls = 0;
    await assert.rejects(generateReaderAnalysis('Story', profile, undefined, async () => {
        calls++;
        clock = 220000;
        throw timeout();
    }, undefined, {now:() => clock}), {code:'OPENAI_TIMEOUT', retryable:false});
    assert.equal(calls, 1);
});

test('retry failures and invalid repaired analysis still fail without a third call', async () => {
    for (const serviceFailure of [true, false]) {
        let calls = 0;
        await assert.rejects(generateReaderAnalysis('Story', profile, undefined, async () => {
            calls++;
            if (serviceFailure) throw timeout();
            return JSON.stringify({...data, words:[]});
        }));
        assert.equal(calls, 2);
    }
});
