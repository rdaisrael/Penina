const test = require('node:test'), assert = require('node:assert/strict');
const crypto = require('node:crypto'), fs = require('node:fs'), vm = require('node:vm');
const speech = require('../lib/azure-story-speech');
const audio = require('../PeninaPlus-Reader/story-audio');
const {createService} = require('../lib/reader-story-audio');
function mp3(count = 20) {
    const frame = Buffer.alloc(144); frame.set([255,243,100,192]);
    return Buffer.concat(Array.from({length:count},() => frame));
}
function config(t) {
    for (const [key,value] of Object.entries({AZURE_SPEECH_KEY:'test-secret',AZURE_SPEECH_REGION:'eastus',BLOB_READ_WRITE_TOKEN:'test-store'})) {
        const previous = process.env[key]; process.env[key] = value;
        t.after(() => previous === undefined ? delete process.env[key] : process.env[key] = previous);
    }
}
test('Azure request uses Brian in Hebrew, escaped pointed text, server credentials, and the specified MP3 encoding', async t => {
    config(t); let request;
    const result = await speech.synthesize('סֵפֶר & <voice> "שלום"',{fetchImpl:async (url,options) => {
        request = {url,...options}; return new Response(mp3(),{headers:{'Content-Type':'audio/mpeg'}});
    }});
    assert.equal(request.url,'https://eastus.tts.speech.microsoft.com/cognitiveservices/v1');
    assert.equal(request.headers['Ocp-Apim-Subscription-Key'],'test-secret');
    assert.equal(request.headers['X-Microsoft-OutputFormat'],'audio-24khz-48kbitrate-mono-mp3');
    assert.match(request.body,/name="en-US-BrianMultilingualNeural"><lang xml:lang="he-IL">/); assert.match(request.body,/סֵפֶר &amp; &lt;voice&gt; &quot;שלום&quot;/);
    assert(request.signal instanceof AbortSignal); assert.equal(result.durationMs,480);
    for (const [status,pattern] of [[401,/key and region/],[429,/usage limit/],[500,/temporarily unavailable/]]) {
        await assert.rejects(speech.synthesize('ספר',{fetchImpl:async () => new Response('private upstream detail',{status})}),pattern);
    }
    await assert.rejects(speech.synthesize('ספר',{fetchImpl:async () => {throw Object.assign(Error('private'),{name:'TimeoutError'});}}),/too long/);
    delete process.env.AZURE_SPEECH_KEY;
    await assert.rejects(speech.synthesize('ספר'),/awaiting Azure Speech setup/);
});
test('long stories keep every word and nikud; joining removes per-file tags and seek tables', () => {
    const text = 'כּוֹתֶרֶת\n' + 'יוֹם טוֹב.\n'.repeat(1000);
    const pieces = speech.chunks(text);
    assert(pieces.length > 1); assert(pieces.every(part => part.length <= 1800));
    assert.equal(pieces.join(' ').replace(/\s+/g,' '),text.trim().replace(/\s+/g,' '));
    const tag = Buffer.from([73,68,51,4,0,0,0,0,0,3,1,2,3]), seek = mp3(1);
    seek.write('Info',13);
    const first = speech.mp3Frames(Buffer.concat([tag,seek,mp3(10),Buffer.from('TAG'+' '.repeat(125))]));
    const second = speech.mp3Frames(mp3(20));
    const joined = speech.mp3Frames(Buffer.concat([first.bytes,second.bytes]));
    assert.equal(joined.durationMs,720); assert.equal(joined.bytes.length,30*144);
    for (const bytes of [Buffer.from('<html>Error</html>'),mp3().subarray(0,-1),Buffer.from('ID3'),mp3(25000)]) assert.throws(() => speech.mp3Frames(bytes));
});
function harness() {
    const files = new Map(); let calls = 0, failPart = -1, failManifest = false;
    const store = {
        list:async ({prefix}) => ({blobs:[...files.values()].filter(file => file.pathname.startsWith(prefix))}),
        put:async (pathname,body,options) => {
            assert.equal(options.allowOverwrite,false);
            if (pathname.endsWith('/recording.json') && failManifest) throw Error('Storage unavailable');
            const file = {pathname,url:'https://test.public.blob.vercel-storage.com/'+pathname,body:Buffer.from(body)};
            if (files.has(pathname)) throw Error('Already exists');
            files.set(pathname,file); return file;
        }
    };
    const service = createService({store,fetchImpl:async url => {
        const file = [...files.values()].find(file => file.url === url);
        return new Response(file?.body,{status:file?200:404});
    },synthesize:async () => {
        const part = calls++;
        if (part === failPart) throw Object.assign(Error('Azure busy'),{status:503});
        return speech.mp3Frames(mp3());
    }});
    return {service,files,calls:() => calls,failPart:value => failPart = value,failManifest:value => failManifest = value};
}
test('saved audio survives reload and is reused; different text and teachers receive different links', async t => {
    config(t); const h = harness(), text = 'כּוֹתֶרֶת\nסֵפֶר טוֹב.';
    const first = await h.service.create('7',text);
    assert.equal(first.voice,audio.VOICE); assert.equal(first.sourceHash,crypto.createHash('sha256').update(text).digest('hex'));
    assert.deepEqual(await h.service.load(first.id),first);
    assert.deepEqual(await h.service.create('7',text),first); assert.equal(h.calls(),1);
    assert.notEqual((await h.service.create('8',text)).id,first.id);
    assert.notEqual((await h.service.create('7',text+' חדש.')).id,first.id);
    assert.equal(await h.service.load('f'.repeat(64)),null);
    await assert.rejects(h.service.load('../other'),{status:404});
    for (const input of [null,'English only','ספר\x00','ס'.repeat(audio.MAX_TEXT+1)]) await assert.rejects(h.service.create('7',input),{status:400});
});
test('saved Avri links and backups still resolve after switching to Brian', async t => {
    config(t);
    const h = harness(), text = 'סֵפֶר', id = 'a'.repeat(64);
    const current = await h.service.create('7',text);
    const legacy = {...current, id, voice:'he-IL-AvriNeural'};
    const path = 'reader-story-audio/v1/' + id + '/recording.json';
    h.files.set(path,{pathname:path,url:'https://test.public.blob.vercel-storage.com/'+path,body:Buffer.from(JSON.stringify(legacy))});
    assert.deepEqual(await h.service.load(id),legacy);
    assert(audio.validSaved({...legacy,sourceText:text},text));
    assert.equal(audio.narrator(legacy.voice),'Avri');
});
test('retry resumes saved parts after provider or storage failure without billing completed parts again', async t => {
    config(t); const h = harness(), text = 'ספר\n'+'שָׁלוֹם '.repeat(500), count = speech.chunks(text).length;
    h.failPart(1); await assert.rejects(h.service.create('7',text),/Azure busy/);
    assert.equal(h.calls(),2); assert(![...h.files.keys()].some(key => key.endsWith('/recording.json')));
    h.failPart(-1); h.failManifest(true); await assert.rejects(h.service.create('7',text),/Storage unavailable/);
    const calls = h.calls(); assert.equal(calls,count+1);
    h.failManifest(false); const complete = await h.service.create('7',text);
    assert.equal(h.calls(),calls); assert.equal(complete.durationMs,count*480);
    assert.equal(h.files.get(new URL(complete.audioUrl).pathname.slice(1)).body.length,count*20*144);
});
test('only Reader teachers can create audio; student metadata lookup does not need a session', async () => {
    const module = {exports:{}}; let auth = 0, deleted = 0;
    vm.runInNewContext(fs.readFileSync(require.resolve('../lib/reader-story-audio'),'utf8'),{module,exports:module.exports,Buffer,process,fetch,AbortSignal,Map,URL,Date,require:name => {
        if (name === './teacher-apps') return {requireApps:async (_,apps) => {auth++; assert.deepEqual(Array.from(apps),['reader']); throw Object.assign(Error('Access denied'),{status:403});}};
        if (name === './quiz-teachers') return {rejectDeletedSession:async () => {deleted++;}};
        if (name === '@vercel/blob') return {list:async () => ({blobs:[]})};
        return require(require.resolve(name,{paths:[require('node:path').join(__dirname,'../lib')]}));
    }});
    const response = () => ({headers:{},setHeader(k,v){this.headers[k]=v;},status(code){this.code=code;return this;},json(body){this.body=body;return this;}});
    let res = response(); await module.exports.handle({method:'POST',headers:{origin:'https://evil.test'}},res); assert.equal(res.code,403); assert.equal(auth,0);
    res = response(); await module.exports.handle({method:'POST',headers:{origin:'https://www.penina-hebrew.org'},body:{text:'ספר'}},res); assert.equal(res.code,403); assert.equal(auth,1); assert.equal(deleted,1);
    res = response(); await module.exports.handle({method:'GET',query:{id:'a'.repeat(64)}},res); assert.equal(res.code,404); assert.equal(auth,1);
});
test('backup references cannot inject links or attach audio to a different story', () => {
    const saved = {id:'a'.repeat(64),sourceText:'סֵפֶר',voice:audio.VOICE};
    assert(audio.validSaved(saved,'סֵפֶר')); assert(!audio.validSaved(saved,'ספר אחר'));
    assert(!audio.validSaved({...saved,id:'javascript:alert(1)'},'סֵפֶר'));
    assert(!audio.validAudioUrl('https://evil.test/file.mp3'));
    assert(!audio.validAudioUrl('https://a.public.blob.vercel-storage.com.evil.test/file.mp3'));
});
