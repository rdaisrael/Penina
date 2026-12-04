const test = require('node:test'), assert = require('node:assert/strict');
const crypto = require('node:crypto'), fs = require('node:fs'), vm = require('node:vm');
const speech = require('../lib/phonikud-story-speech');
const audio = require('../PeninaPlus-Reader/story-audio');
const {createService} = require('../lib/reader-story-audio');
function mp3(count = 20) {
    const frame = Buffer.alloc(144); frame.set([255,243,100,192]);
    return Buffer.concat(Array.from({length:count},() => frame));
}
function config(t) {
    for (const [key,value] of Object.entries({BLOB_READ_WRITE_TOKEN:'test-store'})) {
        const previous = process.env[key]; process.env[key] = value;
        t.after(() => previous === undefined ? delete process.env[key] : process.env[key] = previous);
    }
}
test('Phonikud receives the original nikud and its WAV audio becomes playable MP3 frames', async () => {
    const samples = Float32Array.from({length:22050},(_,i) => Math.sin(i*0.05)*0.5);
    const wav = Buffer.from(require('../Penina-Quizzes/question-audio').encode(samples));
    wav.writeUInt32LE(22050,24);
    wav.writeUInt32LE(44100,28);
    const text = 'סֵפֶר & סָפַר';
    for (const [input,mode] of [[text,'diacritics'],['ספר','text']]) {
        const part = await speech.synthesize(input,{fetchImpl:async (url,request) => {
            assert.equal(url,process.env.PHONIKUD_GENERATE_URL || 'https://phonikud-phonikud-tts.hf.space/generate');
            assert.equal(request.body.get('mode'),mode);
            assert.equal(request.body.get('text'),input);
            return Response.json({audio:'data:audio/wav;base64,'+wav.toString('base64')});
        }});
        assert(part.durationMs >= 1000 && part.durationMs < 1200);
        assert.deepEqual(speech.mp3Frames(part.bytes),part);
    }
    for (const [status,pattern] of [[429,/busy/],[503,/temporarily unavailable/]]) {
        await assert.rejects(speech.synthesize(text,{fetchImpl:async () => new Response('',{status})}),pattern);
    }
    await assert.rejects(speech.synthesize(text,{fetchImpl:async () => Response.json({audio:'data:audio/wav;base64,YWJj'})}),/invalid WAV/);
});
test('long stories keep every word and nikud; joining removes per-file tags and seek tables', () => {
    const text = 'כּוֹתֶרֶת\n' + 'יוֹם טוֹב.\n'.repeat(1000);
    const pieces = speech.chunks(text);
    assert(pieces.length > 1); assert(pieces.every(part => part.length <= 500));
    assert.equal(pieces.join(' ').replace(/\s+/g,' '),text.trim().replace(/\s+/g,' '));
    const tag = Buffer.from([73,68,51,4,0,0,0,0,0,3,1,2,3]), seek = mp3(1);
    seek.write('Info',13);
    const first = speech.mp3Frames(Buffer.concat([tag,seek,mp3(10),Buffer.from('TAG'+' '.repeat(125))]));
    const second = speech.mp3Frames(mp3(20));
    const joined = speech.mp3Frames(Buffer.concat([first.bytes,second.bytes]));
    assert.equal(joined.durationMs,720); assert.equal(joined.bytes.length,30*144);
    for (const bytes of [Buffer.from('<html>Error</html>'),mp3().subarray(0,-1),Buffer.from('ID3'),mp3(25000)]) assert.throws(() => speech.mp3Frames(bytes));
});
function harness(teacherAudio) {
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
    const service = createService({store,teacherAudio,fetchImpl:async url => {
        const file = [...files.values()].find(file => file.url === url);
        return new Response(file?.body,{status:file?200:404});
    },synthesize:async () => {
        const part = calls++;
        if (part === failPart) throw Object.assign(Error('Phonikud busy'),{status:503});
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
test('saved Avri links and backups still resolve after switching to Phonikud', async t => {
    config(t);
    const h = harness(), text = 'סֵפֶר', id = 'a'.repeat(64);
    const current = await h.service.create('7',text);
    const legacy = {...current, id, voice:'he-IL-AvriNeural'};
    const path = 'reader-story-audio/v1/' + id + '/recording.json';
    h.files.set(path,{pathname:path,url:'https://test.public.blob.vercel-storage.com/'+path,body:Buffer.from(JSON.stringify(legacy))});
    assert.deepEqual(await h.service.load(id),legacy);
    assert(audio.validSaved({...legacy,sourceText:text},text));
    assert.equal(audio.narrator(legacy.voice),'Avri');
    assert(audio.validSaved({...legacy,sourceText:text,voice:'en-US-BrianMultilingualNeural'},text));
});
test('retry resumes saved parts after provider or storage failure without billing completed parts again', async t => {
    config(t); const h = harness(), text = 'ספר\n'+'שָׁלוֹם '.repeat(500), count = speech.chunks(text).length;
    h.failPart(1); await assert.rejects(h.service.create('7',text),/Phonikud busy/);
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

test('teacher listening pages require every owned recording, preserve paragraph order, and survive reload', async t => {
    config(t);
    const settings = require('../Penina-Quizzes/question-audio');
    const bytes = Buffer.from(settings.encode(new Float32Array(16000)));
    const recordingId = crypto.createHash('sha256').update(bytes).digest('hex');
    const h = harness({load:async (owner,id,part) => {
        assert.equal(owner,'7'); assert.equal(id,recordingId); assert.equal(part,0);
        return {totalBytes:bytes.length,audio:bytes.toString('base64')};
    }});
    const text = 'ספר\nפסקה ראשונה\nפסקה שניה', body = {text,mode:'paragraph',recordings:[recordingId,recordingId]};
    const result = await h.service.createTeacher('7',body);
    assert.equal(result.voice,'teacher-v1');
    assert.deepEqual(result.clips.map(clip => clip.label),['Paragraph 1','Paragraph 2']);
    assert.equal(result.durationMs,2000);
    assert.deepEqual(await h.service.load(result.id),result);
    assert.deepEqual(await h.service.createTeacher('7',body),result);
    assert(audio.validSaved({id:result.id,voice:result.voice,sourceText:text},text));
    const entire = await h.service.createTeacher('7',{text,mode:'entire',recordings:[recordingId]});
    assert.equal(entire.clips.length,1); assert.notEqual(entire.id,result.id);
    const sectionBody = {...body,mode:'section',sections:['פסקה ראשונה','פסקה שניה']};
    const sectionResult = await h.service.createTeacher('7',sectionBody);
    assert.deepEqual(sectionResult.clips.map(clip => clip.label),['Section 1','Section 2']);
    assert.deepEqual(await h.service.load(sectionResult.id),sectionResult);
    const grouped = await h.service.createTeacher('7',{...sectionBody,sections:['פסקה ראשונה\nפסקה שניה'],recordings:[recordingId]});
    assert.equal(grouped.clips.length,1);
    for (const sections of [undefined,[],['פסקה ראשונה'],['פסקה שניה','פסקה ראשונה'],['טקסט אחר'],['ספר\nפסקה ראשונה\nפסקה שניה']]) {
        await assert.rejects(h.service.createTeacher('7',{...sectionBody,sections}),{status:400});
    }
    await assert.rejects(h.service.createTeacher('7',{...body,recordings:[recordingId]}),{status:400});
    await assert.rejects(h.service.createTeacher('7',{...body,mode:'invalid'}),{status:400});
    const denied = harness({load:async () => {throw Object.assign(Error('Not owned'),{status:400});}});
    await assert.rejects(denied.service.createTeacher('other',body),{status:400});
    assert.equal(denied.files.size,0);
    const corrupt = harness({load:async () => ({totalBytes:bytes.length,audio:Buffer.alloc(bytes.length).toString('base64')})});
    await assert.rejects(corrupt.service.createTeacher('7',body),{status:400});
    assert.equal(corrupt.files.size,0);
});

test('recording sections follow actual question boundaries and retain every paragraph', () => {
    const text='ספר\nאחד\nשניים\nשלושה\nארבעה';
    const worksheet={placement:'sections',sections:['אחד','שניים','שלושה','ארבעה'],worksheet:{questions:[{section:2},{section:2},{section:3},{section:0}]}};
    assert.deepEqual(audio.recordingSections(text,worksheet),['אחד\n\nשניים','שלושה','ארבעה']);
    assert.deepEqual(audio.recordingSections(text,{...worksheet,worksheet:{questions:[{section:0}]}}),['אחד\n\nשניים\n\nשלושה\n\nארבעה']);
    for (const value of [null,{...worksheet,placement:'end'},{...worksheet,sections:['אחר']}]) {
        assert.deepEqual(audio.recordingSections(text,value),['אחד\nשניים\nשלושה\nארבעה']);
    }
});
