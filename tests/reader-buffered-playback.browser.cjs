// Real offline Signalsmith processing and local audio; no remote service calls.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const path=require('node:path'),assert=require('node:assert/strict');
const repo=path.resolve(__dirname,'..'),origin='https://reader.test';
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
 try {
  const context=await browser.newContext(),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/test')return route.fulfill({contentType:'text/html',body:'<audio controls></audio><label>Playback speed <select></select></label><script src="/PeninaPlus-Reader/vendor/signalsmith-stretch/SignalsmithStretch.js"></script><script src="/PeninaPlus-Reader/buffered-story-player.js"></script>'});
   return route.fulfill({path:path.join(repo,url.pathname)});
  });
  await page.goto(origin+'/test');
  const measurements=await page.evaluate(async()=>{
   const rate=24000,source=new AudioBuffer({length:3*rate,sampleRate:rate,numberOfChannels:1});
   const data=source.getChannelData(0);
   // A voiced harmonic signal, with short fades to avoid discontinuities.
   for(let i=0;i<data.length;i++) {
    const t=i/rate,envelope=Math.min(1,t/.02,(3-t)/.02);
    data[i]=envelope*(.25*Math.sin(2*Math.PI*220*t)+.08*Math.sin(2*Math.PI*440*t));
   }
   window.fixtureUrl=URL.createObjectURL(ReaderBufferedPlayback.wav(source));
   window.playback=ReaderBufferedPlayback.bind(document.querySelector('audio'),document.querySelector('select'));
   const measurements=[];
   for(const speed of [.5,.7,.8,.9,1.25,2]) {
    const output=await ReaderBufferedPlayback.stretch(source,speed),samples=output.getChannelData(0);
    const start=Math.round(.5*rate),length=rate;
    let peak=0,power=0;
    for(let hz=200;hz<=240;hz++) {
     let re=0,im=0;
     for(let i=0;i<length;i++) {const x=samples[start+i]*(.5-.5*Math.cos(2*Math.PI*i/(length-1)));re+=x*Math.cos(2*Math.PI*hz*i/rate);im+=x*Math.sin(2*Math.PI*hz*i/rate);}
     const p=re*re+im*im;if(p>power){power=p;peak=hz;}
    }
    const rms=(from,to)=>{let sum=0;for(let i=from;i<to;i++)sum+=samples[i]**2;return Math.sqrt(sum/(to-from));};
    measurements.push({speed,duration:output.duration,peak,start:rms(Math.round(.1*rate),Math.round(.2*rate)),end:rms(samples.length-Math.round(.2*rate),samples.length-Math.round(.1*rate))});
   }
   await playback.load(fixtureUrl);
   return measurements;
  });
  for(const m of measurements) {
   assert.ok(Math.abs(m.duration-3/m.speed)<.001,'duration follows selected rate');
   assert.ok(Math.abs(m.peak-220)<=1,`pitch stays at 220 Hz for ${m.speed}x: ${m.peak}`);
   assert.ok(m.start>.05 && m.end>.05,'beginning and end are retained');
  }
  const audio=page.locator('audio'),select=page.locator('select');
  await audio.evaluate(a=>{a.currentTime=.6;});
  await select.selectOption('0.8');
  await page.waitForFunction(()=>document.querySelector('audio').dataset.preparedSpeed==='0.8');
  assert.ok(Math.abs(await audio.evaluate(a=>a.currentTime)-.75)<.02,'speed change preserves source position');
  assert.equal(await audio.evaluate(a=>a.paused),true,'paused playback stays paused');
  await page.evaluate(()=>{
   const select=document.querySelector('select');
   for(const speed of ['0.5','0.7','0.9']){select.value=speed;select.dispatchEvent(new Event('change'));}
  });
  await page.waitForFunction(()=>document.querySelector('audio').dataset.preparedSpeed==='0.9');
  assert.ok(Math.abs(await audio.evaluate(a=>a.duration)-3/.9)<.01,'only latest speed is installed');
  await page.evaluate(()=>{window.originalStretch=SignalsmithStretch;SignalsmithStretch=async()=>{throw Error('Simulated processing failure');};});
  await select.selectOption('0.7');
  await page.getByRole('button',{name:'Retry playback preparation'}).waitFor({state:'visible'});
  assert.equal(await audio.evaluate(a=>a.dataset.preparedSpeed),'0.9','processing failure retains last good audio');
  await page.evaluate(()=>{SignalsmithStretch=originalStretch;});
  await page.getByRole('button',{name:'Retry playback preparation'}).click();
  await page.waitForFunction(()=>document.querySelector('audio').dataset.preparedSpeed==='0.7');
  await audio.evaluate(a=>a.play());
  await select.selectOption('0.8');
  await page.waitForFunction(()=>document.querySelector('audio').dataset.preparedSpeed==='0.8'&&!document.querySelector('audio').paused);
  await audio.evaluate(a=>a.pause());
  await page.evaluate(()=>{
   const select=document.querySelector('select');select.value='0.5';select.dispatchEvent(new Event('change'));playback.reset();
  });
  await page.waitForTimeout(300);
  assert.equal(await audio.getAttribute('src'),null,'reset prevents stale render from restoring audio');
  assert.deepEqual(errors,[]);
  console.log('Buffered playback passed: real DSP duration/pitch/boundaries, seeking, paused/playing state, latest speed, processing retry, and stale-result cleanup.',measurements);
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
