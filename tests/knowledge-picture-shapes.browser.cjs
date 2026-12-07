// Local-only browser regression. API responses are fixtures; external requests are blocked.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), os = require('node:os');
const root = path.resolve(__dirname, '..');
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'penina-picture-targets-'));
let studentHtml = '';
const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/student.html') {res.setHeader('Content-Type', 'text/html'); return res.end(studentHtml);}
    if (url.pathname.startsWith('/api/')) {
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify({pages: [], role: 'teacher', userId: 1}));
    }
    let file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.statusCode = 404;
        return res.end();
    }
    res.setHeader('Content-Type', ({'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml'})[path.extname(file)] || 'application/octet-stream');
    res.end(fs.readFileSync(file));
});
(async () => {
    let browser;
    try {
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        const origin = 'http://127.0.0.1:' + server.address().port;
        browser = await chromium.launch({headless: true, executablePath: process.env.CHROME_EXECUTABLE});
        const context = await browser.newContext({viewport: {width: 1200, height: 1000}});
        await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
        const page = await context.newPage(), errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(origin + '/PeninaPlus-knowledge-builder/');
        await page.waitForFunction(() => !document.querySelector('.app').inert);
        assert.equal(await page.locator('#reuse-pictures').isVisible(), false);
        const source = await page.evaluate(() => {
            const canvas = document.createElement('canvas');
            canvas.width = 480; canvas.height = 240;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#f1f6ea'; ctx.fillRect(0, 0, 480, 240);
            ctx.fillStyle = '#30845d'; ctx.fillRect(110, 40, 100, 100);
            ctx.fillStyle = '#ab7437'; ctx.fillRect(290, 100, 90, 100);
            ctx.fillStyle = '#253a2c'; ctx.font = '24px Arial';
            ctx.fillText('Leaf', 135, 175); ctx.fillText('Root', 304, 74);
            return canvas.toDataURL('image/png');
        });
        const upload = {name: 'plant.png', mimeType: 'image/png', buffer: Buffer.from(source.split(',')[1], 'base64')};
        await page.locator('#picture-file').setInputFiles(upload);
        await page.waitForFunction(() => document.querySelector('#editor-message').textContent.startsWith('Picture added.'));
        await page.locator('#picture-alt').fill('Plant diagram');
        await page.locator('#add-target').click();
        await page.locator('#target-surface').press('ArrowLeft');
        await page.locator('#question').fill('Which part collects sunlight?');
        await page.locator('#answer').fill('The leaf');
        await page.getByRole('button', {name:'Add Card', exact:true}).click();
        async function readSaved() {
            return page.evaluate(() => new Promise((resolve, reject) => {
                const request = indexedDB.open('penina-knowledge-builder', 1);
                request.onerror = () => reject(request.error);
                request.onsuccess = () => {
                    const db = request.result, read = db.transaction('drafts').objectStore('drafts').get('current');
                    read.onsuccess = () => {db.close(); resolve(read.result);};
                    read.onerror = () => {db.close(); reject(read.error);};
                };
            }));
        }
        async function dragHandle(direction, dx, dy) {
            const handle = page.locator(`#target-surface [data-resize="${direction}"]`);
            await handle.scrollIntoViewIfNeeded();
            const box = await handle.boundingBox();
            await page.mouse.move(box.x+box.width/2, box.y+box.height/2);
            await page.mouse.down();
            await page.mouse.move(box.x+box.width/2+dx, box.y+box.height/2+dy, {steps:5});
            await page.mouse.up();
        }
        const originalImage = await page.locator('#target-surface img').boundingBox();
        await page.locator('#enlarge-editor-picture').click();
        assert(await page.locator('#picture-editor-dialog').isVisible());
        assert.equal(await page.locator('#picture-editor-dialog #add-rectangle').count(),1);
        const enlargedImage = await page.locator('#target-surface img').boundingBox();
        assert(Math.abs(enlargedImage.width-originalImage.width*2)<1);
        await dragHandle('e', 40, 0);
        const circle = (await readSaved()).editor.picture.target;
        assert(circle.width > .05, JSON.stringify(circle));
        const bounds = await page.locator('#target-surface .target-marker').boundingBox();
        assert(Math.abs(bounds.width-bounds.height)<1, 'circle stays circular');
        await page.locator('#close-picture-editor').click();
        await page.locator('#picture-editor-dialog').waitFor({state:'hidden'});
        await page.locator('#picture-editor #target-surface img').waitFor({state:'visible'});
        const reducedImage = await page.locator('#target-surface img').boundingBox();
        assert(Math.abs(reducedImage.width-originalImage.width)<1);
        assert.deepEqual((await readSaved()).editor.picture.target,circle);
        await page.locator('#add-rectangle').click();
        const before = (await readSaved()).editor.picture.targets[1];
        await dragHandle('e', 25, 0);
        let rectangle = (await readSaved()).editor.picture.targets[1];
        assert(rectangle.width > before.width);
        assert(Math.abs(rectangle.height-before.height)<1e-10);
        await dragHandle('s', 0, 20);
        const taller = (await readSaved()).editor.picture.targets[1];
        assert(taller.height > rectangle.height);
        assert(Math.abs(taller.width-rectangle.width)<1e-10);
        await page.locator('#target-surface [data-resize="se"]').press('ArrowRight');
        rectangle = (await readSaved()).editor.picture.targets[1];
        assert(rectangle.width > taller.width);
        assert.equal(rectangle.type,'rectangle');
        await page.locator('#save-card').click();
        const saved = (await readSaved()).deck;
        assert.deepEqual(saved.cards[0].picture.targets, [circle,rectangle]);
        await page.reload();
        await page.waitForFunction(() => !document.querySelector('.app').inert);
        assert.deepEqual((await readSaved()).deck.cards[0].picture.targets,[circle,rectangle]);
        await page.getByRole('button', {name: 'Resume Last Draft'}).click();
        await page.locator('nav [data-stage="study"]').click();
        assert.equal(await page.locator('#card-content .target-marker').nth(1).evaluate(el=>el.style.borderRadius),'0px');
        await page.locator('#card-content .picture-button').click();
        assert(Math.abs(await page.locator('#enlarged-picture .target-marker').nth(1).evaluate(el=>parseFloat(el.style.width))-rectangle.width*100)<.001);
        await page.keyboard.press('Escape');
        await page.locator('#study-stage [data-stage="print"]').click();
        assert(Math.abs(await page.locator('#print-pages .target-marker').nth(1).evaluate(el=>parseFloat(el.style.height))-rectangle.height*100)<.001);
        studentHtml=require('../lib/knowledge-publication').makeStudentApp(saved);
        const student=await context.newPage();
        student.on('pageerror',error=>errors.push(error.message));
        await student.goto(origin+'/student.html');
        assert.equal(await student.locator('#card-content .target-marker').nth(1).evaluate(el=>el.style.borderRadius),'0px');
        await student.close();
        await page.locator('nav [data-stage="edit"]').click();
        await page.setViewportSize({width:390,height:900});
        await page.locator('#target-select').selectOption('1');
        const mobileImage = await page.locator('#target-surface img').boundingBox();
        await page.locator('#enlarge-editor-picture').click();
        assert(Math.abs((await page.locator('#target-surface img').boundingBox()).width-mobileImage.width*2)<1);
        await dragHandle('se', 10, 10);
        assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
        await page.keyboard.press('Escape');
        await page.locator('#picture-editor-dialog').waitFor({state:'hidden'});
        await page.locator('#picture-editor #target-surface img').waitFor({state:'visible'});
        assert.equal(await page.locator('#picture-editor #add-rectangle').count(),1);
        await page.locator('#enlarge-editor-picture').click();
        assert(await page.locator('#picture-editor-dialog').isVisible());
        await page.locator('#close-picture-editor').click();
        assert.deepEqual(errors,[]);
        console.log('Passed: drag circle sizing, independent rectangle dimensions, keyboard sizing, save/reload, study, enlargement, print, student export and mobile layout.');
    } finally {
        if (browser) await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
})().catch(error => {console.error(error); process.exitCode = 1;});
