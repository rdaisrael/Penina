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
        const option = page.getByRole('checkbox', {name:'Show Picture', exact:true});
        assert(await page.locator('#include-answer-picture').isHidden());
        async function checkAnswerLine() {
            const label = await page.locator('#answer-label').boundingBox();
            const box = await option.boundingBox();
            const gap = box.x - label.x - label.width;
            assert(Math.abs(gap - Math.min(48, page.viewportSize().width * .08)) < 1);
            assert(Math.abs(box.y+box.height/2-label.y-label.height/2)<2);
        }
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
        const padded = (await readSaved()).editor.picture;
        assert.equal(padded.hasMarkerMargin,true);
        const pixels = await page.locator('#target-surface img').evaluate(img => {
            const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;
            const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
            return [[1,c.height/2],[c.width-2,c.height/2],[c.width/2,1],[c.width/2,c.height-2]].map(([x,y])=>Array.from(ctx.getImageData(x,y,1,1).data));
        });
        assert.deepEqual(pixels,Array(4).fill([255,255,255,255]));
        async function dragMarker(selector, x, y) {
            const handle=page.locator(selector);await handle.scrollIntoViewIfNeeded();
            const h=await handle.boundingBox(), image=await handle.evaluate(el=>el.closest('.target-surface').querySelector('img').getBoundingClientRect().toJSON());
            await page.mouse.move(h.x+h.width/2,h.y+h.height/2);await page.mouse.down();
            await page.mouse.move(image.x+image.width*x,image.y+image.height*y,{steps:8});await page.mouse.up();
        }
        const originalTarget=(await readSaved()).editor.picture.target;
        await page.locator('#target-surface img').click({position:{x:15,y:15}});
        assert.deepEqual((await readSaved()).editor.picture.target,originalTarget,'empty clicks do not relocate targets');
        await dragMarker('#target-surface .movable-marker',.6,.45);
        assert(Math.abs((await readSaved()).editor.picture.target.x-.6)<.01);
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
        await dragMarker('#target-surface .movable-marker[data-move="1"]',.65,.45);
        assert(Math.abs((await readSaved()).editor.picture.targets[1].x-.65)<.01);
        const before = (await readSaved()).editor.picture.targets[1];
        await dragHandle('e', 25, 0);
        let rectangle = (await readSaved()).editor.picture.targets[1];
        assert.equal(await page.locator('#target-surface [data-resize]').count(),12);
        assert(Math.abs(rectangle.x-rectangle.width/2-before.x+before.width/2)<1e-10);
        assert(Math.abs((rectangle.width-before.width)*reducedImage.width-25)<1);
        assert(rectangle.width > before.width);
        assert(Math.abs(rectangle.height-before.height)<1e-10);
        await dragHandle('s', 0, 20);
        const taller = (await readSaved()).editor.picture.targets[1];
        assert(Math.abs(taller.y-taller.height/2-rectangle.y+rectangle.height/2)<1e-10);
        assert(taller.height > rectangle.height);
        assert(Math.abs(taller.width-rectangle.width)<1e-10);
        await page.locator('#target-surface [data-resize="e"]').press('ArrowRight');
        rectangle = (await readSaved()).editor.picture.targets[1];
        assert(rectangle.width > taller.width);
        assert.equal(rectangle.type,'rectangle');
        await dragHandle('w', -14, 0);
        await dragHandle('n', 0, -16);
        const expanded = (await readSaved()).editor.picture.targets[1];
        assert(expanded.width > rectangle.width && expanded.height > rectangle.height);
        assert(Math.abs(expanded.x+expanded.width/2-rectangle.x-rectangle.width/2)<1e-10);
        assert(Math.abs(expanded.y+expanded.height/2-rectangle.y-rectangle.height/2)<1e-10);
        await dragHandle('sw', 0, -25);
        assert((await readSaved()).editor.picture.targets[1].cuts[3][1] > 0);
        await dragHandle('sw', 0, 30);
        assert.deepEqual((await readSaved()).editor.picture.targets[1],expanded);
        await dragHandle('en', -32, 0);
        const shaped = (await readSaved()).editor.picture.targets[1];
        assert(shaped.cuts[1][0] > 0 && shaped.cuts[1][1] === .5);
        await dragHandle('ne', 0, 12);
        rectangle = (await readSaved()).editor.picture.targets[1];
        assert(rectangle.cuts[1][1] > .5);
        assert.equal(rectangle.cuts[1][0],shaped.cuts[1][0]);
        const outline = await page.locator('#target-surface .cut-marker polygon').first().getAttribute('points');
        assert(outline.includes('100,'));

        await page.locator('#add-arrow').click();
        const initialArrow=(await readSaved()).editor.picture.targets[2];
        for (const [x,y] of [[.96,.5],[.5,.04],[.5,.96]]) {
            await dragMarker('#target-surface [data-move="2"][data-end="tail"]',x,y);
            const endpoint=(await readSaved()).editor.picture.targets[2].tail;
            assert(Math.abs(endpoint.x-x)<.01 && Math.abs(endpoint.y-y)<.01,'each margin accepts the arrow tail');
        }
        await dragMarker('#target-surface [data-move="2"][data-end="tail"]',.04,.5);
        let arrow=(await readSaved()).editor.picture.targets[2];
        assert(Math.abs(arrow.tail.x-.04)<.01,'tail can move into the white margin');
        assert.equal(arrow.x,initialArrow.x);assert.equal(arrow.y,initialArrow.y);
        const tail={...arrow.tail};
        await dragMarker('#target-surface [data-move="2"][data-end="tip"]',.7,.6);
        arrow=(await readSaved()).editor.picture.targets[2];
        assert(Math.abs(arrow.x-.7)<.01);assert.deepEqual(arrow.tail,tail);
        const vector={x:arrow.x-arrow.tail.x,y:arrow.y-arrow.tail.y};
        const center=page.locator('#target-surface [data-move="2"][data-end="whole"]');
        assert.equal(await center.evaluate(el=>getComputedStyle(el).cursor),'grab');
        assert.equal(await center.evaluate(el=>el.tagName),'line');
        assert.equal(await center.getAttribute('stroke'),'transparent');
        assert.equal(await page.locator('#target-surface .arrow-drag-handle[data-end="whole"]').count(),0);
        assert.equal(await center.evaluate(el=>{const r=el.getBoundingClientRect();return document.elementFromPoint(r.x+r.width*.3,r.y+r.height*.3)===el;}),true,'arrow line is draggable away from its midpoint');
        await dragMarker('#target-surface [data-move="2"][data-end="whole"]',.47,.45);
        let moved=(await readSaved()).editor.picture.targets[2];
        assert(Math.abs(moved.x-arrow.x-.1)<.01 && Math.abs(moved.y-arrow.y+.1)<.01);
        assert(Math.abs(moved.x-moved.tail.x-vector.x)<1e-10);
        assert(Math.abs(moved.y-moved.tail.y-vector.y)<1e-10);
        await center.press('ArrowRight');
        let nudged=(await readSaved()).editor.picture.targets[2];
        assert(Math.abs(nudged.x-moved.x-.005)<1e-10);
        assert(Math.abs(nudged.tail.x-moved.tail.x-.005)<1e-10);
        await dragMarker('#target-surface [data-move="2"][data-end="whole"]',.97,.45);
        arrow=(await readSaved()).editor.picture.targets[2];
        assert.equal(arrow.x,1,'whole arrow stops at picture edge');
        assert(Math.abs(arrow.x-arrow.tail.x-vector.x)<1e-10);
        assert(Math.abs(arrow.y-arrow.tail.y-vector.y)<1e-10);

        await checkAnswerLine();
        await option.check();
        const answerEditor = page.locator('#answer-picture-editor');
        const answerSurface = page.locator('#answer-target-surface');
        assert(await answerEditor.isVisible());
        assert((await answerEditor.boundingBox()).y > (await page.locator('#question').boundingBox()).y);
        assert((await answerEditor.boundingBox()).y < (await page.locator('#answer-label').boundingBox()).y);
        assert.equal(await answerSurface.locator('[data-move],[data-resize]').count(),0);
        assert.equal(await answerSurface.locator('.target-marker').first().evaluate(el=>el.style.borderColor),'rgb(0, 86, 179)');
        assert.equal(await answerSurface.locator('polygon[stroke="#0056b3"]').count(),1);
        assert.equal(await answerSurface.locator('line[stroke="#0056b3"]').count(),1);
        assert(await page.locator('#answer-remove-target').isHidden());
        await page.locator('#answer-add-arrow').click();
        await dragMarker('#answer-target-surface [data-end="tip"]',.6,.7);
        const answerTargets = (await readSaved()).editor.picture.answerTargets;
        assert.equal(answerTargets.length,1);
        assert(Math.abs(answerTargets[0].x-.6)<.01);
        assert.deepEqual((await readSaved()).editor.picture.targets,[circle,rectangle,arrow]);
        await page.locator('#answer-enlarge-editor-picture').click();
        await page.locator('#picture-editor-dialog #answer-add-rectangle').click();
        assert.equal(await answerSurface.locator('[data-resize]').count(),12);
        await page.locator('#answer-remove-target').click();
        await page.locator('#close-picture-editor').click();
        await answerEditor.locator('#answer-add-arrow').waitFor({state:'visible'});
        // Question edits propagate to the blue layer without touching the answer arrow.
        await page.locator('#add-target').click();
        assert.equal(await answerSurface.locator('.target-marker').count(),3);
        await page.locator('#remove-target').click();
        assert.equal(await answerSurface.locator('.target-marker').count(),2);
        assert.deepEqual((await readSaved()).editor.picture.answerTargets,answerTargets);
        assert.equal(await page.locator('#target-surface .picture-arrow').count(),1);
        await page.locator('#save-card').click();
        const saved = (await readSaved()).deck;
        assert.deepEqual(saved.cards[0].picture.targets, [circle,rectangle,arrow]);
        await page.reload();
        await page.waitForFunction(() => !document.querySelector('.app').inert);
        assert.deepEqual((await readSaved()).deck.cards[0].picture.targets,[circle,rectangle,arrow]);
        assert.equal((await readSaved()).deck.cards[0].picture.src,padded.src,'reopening does not add margins again');
        await page.getByRole('button', {name: 'Resume Last Draft'}).click();
        async function checkCaption(view) {
            await view.locator('#card-content img').evaluate(img=>img.decode());
            const picture = await view.locator('#card-content .card-picture-group').boundingBox();
            const text = await view.locator('#card-content .card-text').boundingBox();
            const image = await view.locator('#card-content img').boundingBox();
            // The original 240px picture ends at row 272 of the padded 304px file.
            const contentGap = text.y - image.y - image.height * 272 / 304;
            assert(contentGap >= 7 && contentGap <= 10, 'Gap after original picture was '+contentGap);
            const gap = text.y - picture.y - picture.height;
            assert(Math.abs(gap-6)<1, 'Caption gap was '+gap);
        }
        await page.locator('nav [data-stage="study"]').click();
        await checkCaption(page);
        assert.equal(await page.locator('#card-content .target-marker').nth(1).evaluate(el=>el.style.borderRadius),'0px');
        await page.locator('#card-content .picture-button').click();
        assert(Math.abs(await page.locator('#enlarged-picture .target-marker').nth(1).evaluate(el=>parseFloat(el.style.width))-rectangle.width*100)<.001);
        await page.keyboard.press('Escape');
        await page.locator('#flashcard').press('Space');
        await checkCaption(page);
        assert.equal(await page.locator('#card-content .picture-arrow').count(),2);
        await page.locator('#card-content img').evaluate(img=>img.decode());
        assert((await page.locator('#card-content img').boundingBox()).width>450);
        await page.locator('#study-stage [data-stage="print"]').click();
        assert.equal(await page.locator('#print-pages .paper-sheet').last().locator('.picture-arrow').count(),2);
        assert(Math.abs(await page.locator('#print-pages .target-marker').nth(1).evaluate(el=>parseFloat(el.style.height))-rectangle.height*100)<.001);
        assert.equal(await page.locator('#print-pages .cut-marker polygon').first().getAttribute('points'),outline);
        studentHtml=require('../lib/knowledge-publication').makeStudentApp(saved);
        const student=await context.newPage();
        student.on('pageerror',error=>errors.push(error.message));
        await student.goto(origin+'/student.html');
        assert.equal(await student.locator('#card-content .target-marker').nth(1).evaluate(el=>el.style.borderRadius),'0px');
        assert.equal(await student.locator('#card-content .arrow-label').textContent(),'C');
        assert(Math.abs(await student.locator('#card-content .arrow-label').evaluate(el=>parseFloat(el.style.left))-arrow.tail.x*100)<.001);
        assert.equal(await student.locator('#card-content .cut-marker polygon').first().getAttribute('points'),outline);
        await checkCaption(student);
        await student.locator('#flashcard').press('Space');
        await student.locator('#card-content img').evaluate(img=>img.decode());
        assert.equal(await student.locator('#card-content .picture-arrow').count(),2);
        assert.equal(await student.locator('#card-content line[stroke="#0056b3"]').count(),1);
        assert.equal(await student.locator('#card-content line[stroke="#d92323"]').count(),1);
        assert.deepEqual(await student.locator('#card-content .arrow-label').allTextContents(),['C','D']);
        for (const width of [1200,390]) {
            await student.setViewportSize({width,height:900});
            await student.waitForTimeout(100);
            await checkCaption(student);
            const card = await student.locator('#flashcard').boundingBox();
            const image = await student.locator('#card-content img').boundingBox();
            assert(image.width > card.width * .8, JSON.stringify({image,card}));
            assert(image.y >= card.y && image.y+image.height <= card.y+card.height);
            assert(Math.abs(image.width/image.height-596/304)<.01);
        }
        const [tab] = await Promise.all([student.waitForEvent('popup'),student.locator('#card-content .picture-new-tab').click()]);
        assert.equal(await tab.locator('line[stroke="#0056b3"]').count(),1);
        assert.equal(await tab.locator('line[stroke="#d92323"]').count(),1);
        assert.equal(await tab.locator('polygon[stroke="#0056b3"]').count(),1);
        await tab.close();
        await student.locator('#card-content .picture-button').click();
        assert.equal(await student.locator('#enlarged-picture .picture-arrow').count(),2);
        await student.close();
        await page.locator('nav [data-stage="edit"]').click();
        await page.setViewportSize({width:390,height:900});
        await page.locator('#target-select').selectOption('1');
        await checkAnswerLine();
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
        await page.locator('#picture-editor #target-surface img').waitFor({state:'visible'});
        await dragMarker('#answer-target-surface [data-end="tail"]',.45,1);
        await page.locator('nav [data-stage="study"]').click();
        await page.locator('#flashcard').press('Space');
        await page.locator('#card-content img').evaluate(img=>img.decode());
        const badge = await page.locator('#card-content .arrow-label').last().boundingBox();
        const caption = await page.locator('#card-content .card-text').boundingBox();
        const badgeGap = caption.y - badge.y - badge.height;
        assert(badgeGap >= 5 && badgeGap <= 13, 'Space below bottom arrow was '+badgeGap);
        await page.locator('nav [data-stage="edit"]').click();
        const legacyTargets=[{x:.25,y:.75,width:.2,height:.4},{type:'arrow',x:.8,y:.6,tail:{x:.1,y:.1}}];
        const legacy={...saved,cards:[{...saved.cards[0],picture:{src:source,alt:'Old diagram',target:legacyTargets[0],targets:legacyTargets}}]};
        await page.locator('#draft-file').setInputFiles({name:'older-draft.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(legacy))});
        await page.locator('#confirm-dialog [value="confirm"]').click();
        await page.waitForFunction(()=>document.querySelector('#editor-message').textContent==='Opened 1 cards.');
        await page.waitForFunction(src=>document.querySelector('#target-surface img')?.src!==src,source);
        const migrated=(await readSaved()).editor.picture;
        assert.equal(migrated.hasMarkerMargin,true);
        // The 480x240 fixture receives 58px horizontal and 32px vertical margins.
        assert(Math.abs(migrated.targets[0].x-(58+.25*480)/596)<1e-10);
        assert(Math.abs(migrated.targets[0].width-.2*480/596)<1e-10);
        assert(Math.abs(migrated.targets[1].tail.y-(32+.1*240)/304)<1e-10);
        assert.deepEqual(errors,[]);
        console.log('Passed: four picture margins, blank-click stability, marker dragging, independent arrow endpoints, resizing, old-picture migration, save/reload, study, print, student export and mobile popup layout.');
    } finally {
        if (browser) await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
})().catch(error => {console.error(error); process.exitCode = 1;});
