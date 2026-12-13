// Local-only popup regression. No requests are allowed outside this fixture server.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http');
const {makeStudentApp} = require('../lib/knowledge-publication');
const root = path.resolve(__dirname, '..'), output = fs.mkdtempSync(path.join(os.tmpdir(), 'penina-picture-popup-'));
let studentHtml = '';
const server = http.createServer((req,res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/student.html' || url.pathname === '/fixture.html') {
        res.setHeader('Content-Type','text/html');return res.end(url.pathname === '/student.html' ? studentHtml : '<!doctype html><title>Local image fixtures</title>');
    }
    if (url.pathname.startsWith('/api/')) {res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({pages:[],role:'teacher',userId:1}));}
    let file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {res.statusCode=404;return res.end();}
    res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'})[path.extname(file)] || 'application/octet-stream');
    res.end(fs.readFileSync(file));
});
(async () => {
    let browser;
    try {
        await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
        const origin='http://127.0.0.1:'+server.address().port;
        browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
        const context=await browser.newContext({viewport:{width:1200,height:950},hasTouch:true});
        await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
        const page=await context.newPage(),errors=[];
        page.on('pageerror',error=>errors.push(error.message));
        await page.goto(origin+'/fixture.html');
        const images=await page.evaluate(()=>[[640,360],[180,900],[1200,180]].map(([width,height])=>{
            const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
            const ctx=canvas.getContext('2d');ctx.fillStyle='#edf3f6';ctx.fillRect(0,0,width,height);
            ctx.fillStyle='#49787c';ctx.fillRect(width*.08,height*.12,width*.32,height*.7);
            ctx.fillStyle='#cdac6d';ctx.beginPath();ctx.ellipse(width*.7,height*.5,width*.2,height*.32,0,0,Math.PI*2);ctx.fill();
            return canvas.toDataURL('image/png');
        }));
        const targets=[{x:1,y:.3},{x:.2,y:.7},{x:.5,y:.5},{x:.75,y:.3},{type:'arrow',x:.75,y:.7,tail:{x:.5,y:.5}}];
        const deck={format:'penina-knowledge-cards',version:1,title:'Picture study',cards:images.map((src,i)=>({id:String(i),question:'Identify the marked parts of the diagram.',answer:'Diagram parts',picture:{src,alt:'Two shapes in a diagram',target:targets[0],...(i<2?{targets}:{})}}))};
        studentHtml=makeStudentApp(deck);
        await page.goto(origin+'/student.html');
        const dialog=page.locator('#picture-dialog'),enlarged=page.locator('#enlarged-picture'),trigger=page.locator('#card-content .picture-button');
        const fullSize=page.getByRole('button',{name:'Open full-size picture in a new tab'});
        const [tab]=await Promise.all([page.waitForEvent('popup'),fullSize.click()]);
        await tab.locator('img').evaluate(img=>img.decode());
        for (const width of [1200,390]) {
            await tab.setViewportSize({width,height:850});
            const box=await tab.locator('img').boundingBox();
            assert.equal(box.width,width-52,'fills the viewport up to the right-edge label gutter');
            assert(Math.abs(box.height-box.width*360/640)<1);
            assert(await tab.evaluate(()=>document.documentElement.scrollWidth===document.documentElement.clientWidth));
        }
        assert.equal(await tab.locator('.picture-arrow').count(),1);
        assert.equal(await tab.locator('.study-picture-target circle[stroke="#c91f1f"][stroke-width="8"]').count(),4);
        assert(await tab.locator('.study-picture-target').first().evaluate(node=>node.parentElement===node.parentElement.parentElement.lastElementChild));
        assert.equal(await page.locator('#side-number').textContent(),'1 / 2');
        await tab.close();
        const ring=trigger.locator('.target-marker').first();
        const letter=await ring.locator('.target-letter').boundingBox();
        const circle=await ring.boundingBox(), group=await page.locator('#card-content .card-picture-group').boundingBox();
        assert(letter.x >= circle.x+circle.width && letter.x+letter.width<=group.x+group.width);
        let expectedTargets = targets;
        async function assertPopup(expectedCount,before,factor) {
            await enlarged.locator('img').evaluate(img=>img.decode());
            await dialog.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished)));
            const bounds=await enlarged.locator('img').boundingBox();
            const viewport=page.viewportSize(),ratio=before.width/before.height;
            const limit=Math.min(viewport.width-112,(viewport.height-112)*ratio);
            const expected=Math.min(before.width*factor,limit);
            assert(Math.abs(bounds.width-expected)<1.5,`expected ${factor}× (${expected}px), got ${bounds.width}px`);
            const popup=await dialog.boundingBox();
            assert(Math.abs(popup.height-bounds.height-76)<1.5,'popup reserves space for close button and hint');
            assert(Math.abs(popup.y+popup.height/2-viewport.height/2)<1.5,'popup is centered vertically');
            assert(popup.x>=0 && popup.y>=0 && popup.x+popup.width<=viewport.width+1 && popup.y+popup.height<=viewport.height+1,'popup fits on screen');
            assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.scrollHeight<=el.clientHeight+1),'popup has no scrolling');
            assert.equal(await dialog.locator('input[type=range], #zoom-fit, #zoom-original').count(),0);
            const canEnlarge=factor<3 && expected<limit-1;
            assert.equal(await page.locator('#picture-zoom-hint').isVisible(),canEnlarge);
            assert.equal(await enlarged.getAttribute('aria-disabled'),String(!canEnlarge));
            assert.equal(await enlarged.evaluate(el=>getComputedStyle(el).cursor),canEnlarge?'zoom-in':'default');
            const labels=await enlarged.locator('.target-marker').allTextContents();
            assert.deepEqual(labels,expectedCount===5?['A','B','C','D']:['']);
            for(let i=0;i<labels.length;i++) {
                const marker=await enlarged.locator('.target-marker').nth(i).boundingBox();
                assert(Math.abs(marker.x+marker.width/2-bounds.x-expectedTargets[i].x*bounds.width)<1);
                assert(Math.abs(marker.y+marker.height/2-bounds.y-expectedTargets[i].y*bounds.height)<1);
            }
        }
        async function clickPicture() {
            const box=await enlarged.boundingBox();
            if(page.viewportSize().width===390)await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
            else await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
        }
        async function checkPopup(expectedCount) {
            // The on-card layout depends on decoded proportions and viewport size.
            await trigger.locator('img').evaluate(async img => {
                await img.decode();
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            });
            const before=await trigger.locator('img').boundingBox();
            await trigger.click();await dialog.waitFor({state:'visible'});
            for(const factor of [1.5,2,3]) {
                await assertPopup(expectedCount,before,factor);
                if(expectedCount===5)await page.screenshot({path:path.join(output,`popup-${page.viewportSize().width}-${factor}x.png`)});
                await clickPicture();
                assert(await dialog.isVisible(),'picture clicks never close it');
            }
            await assertPopup(expectedCount,before,3);
        }
        async function closed() {
            await dialog.waitFor({state:'hidden'});
            await page.waitForFunction(()=>document.activeElement===document.querySelector('#card-content .picture-button'));
            assert.equal(await page.locator('#side-number').textContent(),'1 / 2');
        }
        for(const viewport of [{width:1200,height:950},{width:390,height:844},{width:844,height:390}]) {
            await page.setViewportSize(viewport);
            for(let i=0;i<3;i++) {
                await checkPopup(i<2?5:1);
                await page.locator('#close-picture').click();await closed();
                const before=await trigger.locator('img').boundingBox();
                await trigger.focus();await page.keyboard.press('Enter');await dialog.waitFor({state:'visible'});
                await assertPopup(i<2?5:1,before,1.5);
                await enlarged.press('Enter');await assertPopup(i<2?5:1,before,2);
                await enlarged.press('Space');await assertPopup(i<2?5:1,before,3);
                await page.keyboard.press('Escape');await closed();
                await trigger.click();await dialog.waitFor({state:'visible'});
                await page.mouse.click(3,3);await closed();
                await trigger.click();await page.locator('#close-picture').click();await closed();
                await page.locator('#next').click();
            }
        }
        await page.setViewportSize({width:1200,height:950});await checkPopup(5);
        await page.setViewportSize({width:390,height:600});
        await page.waitForFunction(()=>{
            const box=document.querySelector('#picture-dialog').getBoundingClientRect();
            return box.x>=0 && box.y>=0 && box.right<=innerWidth+1 && box.bottom<=innerHeight+1;
        });
        await page.locator('#close-picture').click();await closed();
        await page.emulateMedia({reducedMotion:'reduce'});await trigger.click();
        assert.equal(await dialog.evaluate(el=>getComputedStyle(el).animationName),'none');
        await page.keyboard.press('Escape');await closed();
        await page.goto(origin+'/PeninaPlus-knowledge-builder/');
        await page.waitForFunction(()=>!document.querySelector('.app').inert);
        await page.locator('#draft-file').setInputFiles({name:'pictures.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(deck))});
        await page.waitForFunction(()=>document.querySelector('#editor-message').textContent==='Opened 3 cards.');
        // The editor upgrades this legacy 640×360 picture with 77×43px margins.
        await page.waitForFunction(src=>document.querySelector('#target-surface img')?.src!==src,images[0]);
        expectedTargets = targets.map(t=>({x:(77+t.x*640)/794,y:(43+t.y*360)/446}));
        await page.locator('nav [data-stage="study"]').click();
        await page.setViewportSize({width:1200,height:950});await checkPopup(5);await page.locator('#close-picture').click();await closed();
        assert.deepEqual(errors,[]);
        console.log('Passed: 1.5×/2×/3× click/tap/keyboard enlargement, screen limits and hint visibility, tall/wide pictures, target alignment at every step, reopen reset, outside/Escape/close-button dismissal, focus return, no card flipping, resize, reduced motion, and author/student views.');
        console.log('Screenshots: '+output);
    } finally {
        if(browser)await browser.close();
        await new Promise(resolve=>server.close(resolve));
    }
})().catch(error=>{console.error(error);process.exitCode=1;});
