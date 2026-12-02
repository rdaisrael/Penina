// Explicit provider check; calls OpenAI directly, never the deployed website.
// Run: node --env-file=.dev.vars tests/reader-vocalization.live.cjs
const assert = require('node:assert/strict');
const {reviewVocalization, withoutMarks} = require('../lib/reader-vocalization');
const {generateOpenAIText} = require('../lib/openai-text');
const core = require('../PeninaPlus-Reader/reader-core');
const canonical = text => text.normalize('NFD').replace(/\u05C7/g,'\u05B8');
const story = 'אַחֲרֵי הָאֹכֶל אָרִיק לָבַשׁ חֻלְצָה כְּחֻלָּה, מִכְנָסַיִם חֲדָשִׁים וְגַרְבַּיִם.';
const cases = [
    {name:'meal and socks in the story', text:'אַחֲרֵי הׇאֳכֵל אָרִיק לָבַשׁ חֻלְצָה כְּחֻלָּה, מִכְנָסַיִם חֲדָשִׁים וְגַרְבִים.', expected:['הָאֹכֶל','וְגַרְבַּיִם','אָרִיק']},
    {name:'question interpreted using the story', text:'אֵילוּ בְּגָדִים אָרִיק לָבַשׁ אַחֲרֵי הׇאֳכֵל?', storyContext:story, expected:['הָאֹכֶל','אָרִיק']},
    {name:'valid eating participle is preserved', text:'הַיֶּלֶד הָאֹכֵל תַּפּוּחַ יוֹשֵׁב לְיַד הַשֻּׁלְחָן.', expected:['הָאֹכֵל']},
    {name:'contextual verb beyond the two reported examples', text:'הַיֶּלֶד סֵפֶר לְאִמּוֹ עַל הַטִּיּוּל.', expected:['סִפֵּר']},
    {name:'unsupported question premise is flagged for user review', text:'מַדּוּעַ אָרִיק לָבַשׁ מְעִיל אָדֹם?', storyContext:story, pending:true}
];
(async () => {
    assert.ok(process.env.OPENAI_API_KEY,'OPENAI_API_KEY must be loaded securely before this test.');
    for (const sample of cases) {
        const analysis = {words:core.words(sample.text).map(([word]) => ({word, translation:'',isName:withoutMarks(word)==='אריק'}))};
        const run = () => reviewVocalization(sample.text, analysis, generateOpenAIText, {storyContext:sample.storyContext});
        if (sample.pending) { const result = await run(); assert.ok(result.issues.some(issue=>issue.kind==='context')); }
        else {
            const review = await run();
            const result = review.text;
            assert.equal(withoutMarks(result),withoutMarks(sample.text));
            for (const word of sample.expected) assert.ok(canonical(result).includes(canonical(word)), `${sample.name}: expected ${word}; received ${result}`);
            console.log('Reviewed:',result);
        }
        console.log('PASS:',sample.name);
    }
})().catch(error => {console.error(error.message);process.exitCode=1;});
