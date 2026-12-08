// Local handler/browser regression: all provider and browser network calls are fixtures.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const assert = require('node:assert/strict');
const repo = path.resolve(__dirname, '..');
const text = 'ספר\nהילד קורא ספר', pointed = 'סֵפֶר\nהַיֶּלֶד קוֹרֵא סֵפֶר';
const profile = {mode:'complete',words:[],verbs:[],nouns:[],adjs:[],forms:[]};

(async () => {
    const context = vm.createContext({module:{exports:{}}, process:{env:{DICTA_API_KEY:'fixture'}}, AbortSignal,
        console,
        require(name) {
            if (name === '../lib/openai-text') return {generateOpenAIText:async (_, options) => {
                if (options.textFormat.name === 'reader_vocalization_review') {
                    throw Object.assign(new Error('AI generation took too long.'), {code:'OPENAI_TIMEOUT'});
                }
                return JSON.stringify({text, words:text.split(/\s+/).map(word => ({
                    word, mastered:false, translation:'meaning', match:'', form:''
                })), phrases:[]});
            }};
            return require(name);
        },
        fetch:async () => Response.json({data:[{str:text,nakdan:{options:[{w:pointed}]}}]})
    });
    vm.runInContext(fs.readFileSync(path.join(repo,'api/generate.js'),'utf8'), context);
    const response = {status(code) {this.code=code;return this;}, json(body) {this.body=body;}};
    await context.module.exports({method:'POST',body:{prompt:'Story',readerVocabulary:profile}}, response);
    assert.equal(response.code, 200);
    const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
    try {
        const page = await browser.newPage(), errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/*', async route => {
            const url = new URL(route.request().url());
            if (url.hostname !== 'reader.test') return route.abort();
            if (url.pathname === '/api/generate') return route.fulfill({json:response.body});
            try {await route.fulfill({path:path.join(repo,decodeURIComponent(url.pathname))});}
            catch {await route.abort();}
        });
        await page.goto('http://reader.test/PeninaPlus-Reader/index.html');
        await page.locator('#vocab-file-a').setInputFiles(path.join(repo,'PeninaPlus-Reader/David_Mastered_Vocabulary.xlsx'));
        await page.waitForFunction(() => uploadedVocabA !== null);
        await page.locator('#theme').fill('ספר');
        await page.locator('#generate-btn').click();
        const dialog = page.locator('#vowel-review-dialog');
        await dialog.waitFor({state:'visible'});
        assert.equal(await page.evaluate(() => currentRawStory), pointed);
        assert.equal(await page.locator('#download-pdf-btn').isDisabled(), true);
        assert.equal(await page.locator('#save-json-btn').isDisabled(), true);
        const fields = page.locator('#vowel-review-fields fieldset');
        assert.equal(await fields.count(), 4);
        for (let i=0; i<4; i++) {
            assert.equal(await page.locator('#vowel-review-accept').isDisabled(), true);
            assert.match(await fields.nth(i).textContent(), /automatic vowel review timed out/);
            await fields.nth(i).getByRole('radio').first().check();
        }
        await page.locator('#vowel-review-accept').click();
        await dialog.waitFor({state:'hidden'});
        assert.equal(await page.locator('#save-json-btn').isEnabled(), true);
        assert.equal(await page.evaluate(() => currentRawStory), pointed);
        assert.deepEqual(errors, []);
        console.log('PASS: review timeout retains story; export requires explicit review of every word.');
    } finally {await browser.close();}
})().catch(error => {console.error(error); process.exitCode=1;});
