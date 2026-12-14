// Local files only. Capture the upload without contacting a class page or storage.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {normalizeDeck, PUBLISH_BYTES} = require('../PeninaPlus-knowledge-builder/cards');
const {makeStudentApp} = require('../lib/knowledge-publication');
const {makeSheet} = require('../PeninaPlus-vocab-builder/vocabulary-sheets');
const root = path.resolve(__dirname,'..');
(async () => {
    const browser = await chromium.launch({headless:true, executablePath:process.env.CHROME_EXECUTABLE});
    try {
        const page = await browser.newPage();
        page.setDefaultTimeout(10000);
        const errors = [], uploads = [];
        page.on('pageerror', e => errors.push(e.message));
        const origin = 'http://127.0.0.1';
        await page.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.origin !== origin) return route.abort();
            if (url.pathname === '/api/flashcard-sets') {
                uploads.push(route.request().postDataBuffer());
                return route.fulfill({json:{}});
            }
            if (url.pathname.startsWith('/api/')) return route.fulfill({json:{pages:[{name:'Test',id:'test',url:'/test'}]}});
            const file = path.resolve(root,'.'+url.pathname+(url.pathname.endsWith('/')?'index.html':''));
            return file.startsWith(root+path.sep) && fs.existsSync(file) ? route.fulfill({path:file}) : route.abort();
        });
        await page.goto(origin+'/PeninaPlus-knowledge-builder/');
        await page.waitForFunction(()=>!document.querySelector('.app').inert);
        const src = await page.evaluate(()=>{
            const canvas=document.createElement('canvas');
            canvas.width=1600;canvas.height=1100;
            const ctx=canvas.getContext('2d'), pixels=ctx.createImageData(canvas.width,canvas.height);
            let seed=123;
            for(let i=0;i<pixels.data.length;i+=4){
                for(let j=0;j<3;j++) {
                    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
                    pixels.data[i+j]=seed>>>24;
                }
                pixels.data[i+3]=255;
            }
            ctx.putImageData(pixels,0,0);
            return canvas.toDataURL();
        });
        assert(src.length>PUBLISH_BYTES);
        const deck={format:'penina-knowledge-cards',version:1,title:'Pictures',cards:[1,2].map(i=>({
            id:'c'+i,question:'Question '+i,answer:'Answer '+i,picture:{src,hasMarkerMargin:true,alt:'Image '+i,target:{x:i/3,y:.4}}
        }))};
        const buffer=Buffer.from(JSON.stringify(deck));
        await page.locator('#draft-file').setInputFiles({name:'images.json',mimeType:'application/json',buffer});
        await page.waitForFunction(()=>document.querySelector('#card-count').textContent==='2');
        await page.locator('.workflow-nav [data-stage="share"]').click();
        await page.locator('#publish-knowledge').click();
        await page.waitForFunction(()=>document.querySelector('#publish-status').textContent.includes('was published'));
        assert.equal(uploads.length,1);
        assert(uploads[0].length<=PUBLISH_BYTES);
        const packed=JSON.parse(uploads[0]).deck, published=normalizeDeck(packed);
        assert.equal(packed.cards[1].picture.src,0);
        assert.match(published.cards[0].picture.src,/^data:image\/jpeg;/);
        for(const [i,card] of published.cards.entries()){
            assert.deepEqual(card.picture.target,deck.cards[i].picture.target);
            assert.equal(card.picture.src,published.cards[0].picture.src);
        }
        const download=page.waitForEvent('download');
        await page.locator('#share-download-draft').click();
        const saved=JSON.parse(fs.readFileSync(await (await download).path()));
        assert(saved.cards.every(card=>card.picture.src===src));
        await page.setContent(makeSheet(deck.title,published.cards,{kind:'knowledge'}));
        await page.waitForFunction(()=>document.querySelectorAll('.sheet img').length===2 && [...document.querySelectorAll('.sheet img')].every(img=>img.naturalWidth>0));
        await page.goto('about:blank');
        await page.setContent(makeStudentApp(packed));
        await page.waitForFunction(()=>document.querySelector('#card-content img')?.naturalWidth>0);
        await page.locator('#next').click();
        await page.waitForFunction(()=>document.querySelector('#card-content img')?.alt==='Image 2');
        assert.deepEqual(errors,[]);
        console.log('Draft bytes',buffer.length,'Upload bytes',uploads[0].length);
    } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
