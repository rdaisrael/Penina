'use strict';
const crypto = require('node:crypto');
const blob = require('@vercel/blob');
const audio = require('../PeninaPlus-Reader/story-audio');
const speech = require('./phonikud-story-speech');
const PREFIX = 'reader-story-audio/v1/';
const pending = new Map();
function fail(status, message) { throw Object.assign(Error(message), {status}); }
function hash(text) { return crypto.createHash('sha256').update(text).digest('hex'); }
function createService({store = blob, fetchImpl = fetch, synthesize = speech.synthesize, teacherAudio = require('./quiz-question-audio')} = {}) {
    const storageSignal = signal => signal ? AbortSignal.any([signal,AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000);
    async function find(pathname, signal) {
        const page = await store.list({prefix:pathname,limit:100,abortSignal:storageSignal(signal)});
        return page.blobs.find(item => item.pathname === pathname);
    }
    async function readFile(file, signal) {
        const response = await fetchImpl(file.url, {cache:'no-store',signal:storageSignal(signal)});
        if (!response.ok) fail(503,'The saved recording could not be loaded. Please try again.');
        return response;
    }
    async function save(pathname, bytes, contentType, signal) {
        try { return await store.put(pathname,bytes,{access:'public',contentType,addRandomSuffix:false,allowOverwrite:false,abortSignal:storageSignal(signal)}); }
        catch(error) { signal?.throwIfAborted(); const existing = await find(pathname,signal); if (existing) return existing; throw error; }
    }
    async function load(id) {
        if (!audio.validId(id)) fail(404,'This recording could not be found.');
        const file = await find(PREFIX + id + '/recording.json');
        if (!file) return null;
        const value = await (await readFile(file)).json();
        if (value.id !== id || !audio.narrator(value.voice) || !audio.validAudioUrl(value.audioUrl) || !audio.validId(value.sourceHash)) fail(503,'The saved recording could not be loaded. Please try again.');
        return value;
    }
    async function create(owner, rawText) {
        if (typeof rawText !== 'string') fail(400,'Generate a story before creating its recording.');
        const text = audio.normalize(rawText);
        if (!/[א-ת]/u.test(text) || text.length > audio.MAX_TEXT || /[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff]/u.test(text)) fail(400,'Choose a Hebrew story of up to 30,000 characters.');
        if (!process.env.BLOB_READ_WRITE_TOKEN) fail(503,'Recording storage is awaiting setup by the site owner.');
        const secret = process.env.QUIZ_STORAGE_SECRET || process.env.VOCABULARY_PAGE_SECRET || process.env.BLOB_READ_WRITE_TOKEN;
        const id = crypto.createHmac('sha256',secret).update(JSON.stringify(['reader-audio-v1',owner,audio.VOICE,text])).digest('hex');
        const existing = await load(id);
        if (existing) return existing;
        if (pending.has(id)) return pending.get(id);
        const task = (async () => {
            const signal = AbortSignal.timeout(240000), pieces = speech.chunks(text);
            const frames = []; let durationMs = 0;
            for (let i = 0; i < pieces.length; i++) {
                signal.throwIfAborted();
                const pathname = PREFIX + id + '/part-' + i + '.mp3';
                const cached = await find(pathname,signal);
                const part = cached ? speech.mp3Frames(await (await readFile(cached,signal)).arrayBuffer())
                    : await synthesize(pieces[i], {signal});
                if (!cached) await save(pathname,part.bytes,'audio/mpeg',signal);
                frames.push(part.bytes); durationMs += part.durationMs;
            }
            const recording = await save(PREFIX + id + '/story.mp3',Buffer.concat(frames),'audio/mpeg',signal);
            const value = {id,voice:audio.VOICE,title:text.split('\n')[0].slice(0,250),sourceHash:hash(text),
                audioUrl:recording.url,durationMs,createdAt:new Date().toISOString()};
            await save(PREFIX + id + '/recording.json',JSON.stringify(value),'application/json',signal);
            return value;
        })();
        pending.set(id,task);
        try { return await task; } finally { pending.delete(id); }
    }
    async function createTeacher(owner, body) {
        const text = audio.normalize(body.text), mode = body.mode;
        const sections = mode === 'section' && audio.validSections(text, body.sections) ? body.sections : null;
        const count = mode === 'entire' ? 1 : mode === 'section' ? sections?.length : text.split('\n').slice(1).map(p => p.trim()).filter(Boolean).length;
        if (typeof body.text !== 'string' || !/[א-ת]/u.test(text) || text.length > audio.MAX_TEXT || !['entire','paragraph','section'].includes(mode) || !count || count > 100 || !Array.isArray(body.recordings) || body.recordings.length !== count || !body.recordings.every(audio.validId)) fail(400,'Record every section or the entire story before creating its listening page.');
        if (!process.env.BLOB_READ_WRITE_TOKEN) fail(503,'Recording storage is awaiting setup by the site owner.');
        const secret = process.env.QUIZ_STORAGE_SECRET || process.env.VOCABULARY_PAGE_SECRET || process.env.BLOB_READ_WRITE_TOKEN;
        const id = crypto.createHmac('sha256',secret).update(JSON.stringify(['reader-teacher-v1',owner,text,mode,body.recordings,...(sections ? [sections] : [])])).digest('hex');
        const existing = await load(id); if (existing) return existing;
        const settings = require('../Penina-Quizzes/question-audio'), clips = [];
        for (let index = 0; index < count; index++) {
            const pieces = []; let totalBytes;
            for (let part = 0; totalBytes === undefined || part < Math.ceil(totalBytes/settings.PART_BYTES); part++) {
                const piece = await teacherAudio.load(owner,body.recordings[index],part);
                if (!Number.isInteger(piece.totalBytes) || piece.totalBytes < 46 || piece.totalBytes > settings.MAX_BYTES || totalBytes !== undefined && totalBytes !== piece.totalBytes) fail(400,'The recording is incomplete. Upload it again.');
                totalBytes = piece.totalBytes; pieces.push(Buffer.from(piece.audio,'base64'));
            }
            const bytes = Buffer.concat(pieces);
            if (bytes.length !== totalBytes || hash(bytes) !== body.recordings[index]) fail(400,'The recording could not be verified. Upload it again.');
            const durationMs = settings.inspect(bytes);
            const recording = await save(PREFIX + id + '/teacher-' + index + '.wav',bytes,'audio/wav');
            clips.push({label:mode === 'entire' ? 'Entire story' : (mode === 'section' ? 'Section ' : 'Paragraph ') + (index+1),audioUrl:recording.url,durationMs});
        }
        const value = {id,voice:'teacher-v1',title:text.split('\n')[0].slice(0,250),sourceHash:hash(text),mode,clips,
            audioUrl:clips[0].audioUrl,durationMs:clips.reduce((sum,clip) => sum+clip.durationMs,0),createdAt:new Date().toISOString()};
        await save(PREFIX + id + '/recording.json',JSON.stringify(value),'application/json');
        return value;
    }
    return {create,load,createTeacher};
}
const service = createService();
async function handle(req,res) {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    let output;
    try {
        if (req.method === 'POST') {
            if (req.headers?.origin !== 'https://www.penina-hebrew.org') fail(403,'Open the Reader on Penina to create a recording.');
            await require('./quiz-teachers').rejectDeletedSession(req);
            const teacher = await require('./teacher-apps').requireApps(req,['reader']);
            if (req.body?.action === 'teacher-upload') return res.status(200).json(await require('./quiz-question-audio').save(String(teacher.userId),req.body));
            output = require('./reader-stream').createReaderResponse(req,res);
            output.progress('recording');
            return output.send(200,await (req.body?.action === 'teacher-publish' ? service.createTeacher(String(teacher.userId),req.body) : service.create(String(teacher.userId),req.body?.text)));
        }
        if (req.method === 'GET') {
            const result = await service.load(req.query?.id);
            if (!result) fail(404,'This recording could not be found. Ask your teacher for its link.');
            return res.status(200).json(result);
        }
        res.setHeader('Allow','GET, POST');
        return res.status(405).json({error:'Method Not Allowed'});
    } catch(error) {
        const data = {error:error.status ? error.message : 'The recording could not be saved or loaded. Please try again.'};
        return output ? output.send(error.status || 503,data) : res.status(error.status || 503).json(data);
    } finally { output?.dispose(); }
}
module.exports = {handle,createService};
