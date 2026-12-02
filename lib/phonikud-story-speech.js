'use strict';
const {Mp3Encoder} = require('./vendor/lame.min');
function fail(message) { throw Object.assign(Error(message), {status:503}); }
// Limit inference size while preserving Hebrew words and their vowel marks.
function chunks(text) {
    const result = []; let part = '';
    for (const token of text.match(/\S+\s*/gu) || []) {
        if (token.length > 500) throw Object.assign(Error('The story contains a word that is too long to read aloud.'), {status:400});
        if (part.length + token.length > 500) { result.push(part.trim()); part = ''; }
        part += token;
    }
    if (part.trim()) result.push(part.trim());
    return result;
}
// Join actual MP3 frames, excluding per-file tags and seek tables. Keeping a
// chunk's Xing/Info frame would make players stop at that chunk's duration.
function mp3Frames(input) {
    const bytes = Buffer.from(input), frames = []; let at = 0, durationMs = 0;
    if (bytes.toString('ascii', 0, 3) === 'ID3') {
        if (bytes.length < 10 || [...bytes.subarray(6,10)].some(n => n & 128)) fail('Phonikud returned unreadable audio. Please try again.');
        at = 10 + ((bytes[6]<<21) | (bytes[7]<<14) | (bytes[8]<<7) | bytes[9]) + ((bytes[5]&16) ? 10 : 0);
    }
    while (at < bytes.length) {
        if (bytes.length - at === 128 && bytes.toString('ascii',at,at+3) === 'TAG') break;
        // The encoder emits mono, 48 kbps MPEG-2 Layer III frames.
        const sampleRate = [22050, 24000, 16000][(bytes[at+2] >> 2) & 3];
        if (at + 4 > bytes.length || bytes[at] !== 255 || (bytes[at+1]&254) !== 242 ||
            (bytes[at+2] >> 4) !== 6 || !sampleRate || (bytes[at+3]&192) !== 192) fail('Phonikud returned unreadable audio. Please try again.');
        const size = Math.floor(72000 * 48 / sampleRate) + ((bytes[at+2] >> 1)&1), end = at + size;
        if (end > bytes.length) fail('Phonikud returned incomplete audio. Please try again.');
        const frame = bytes.subarray(at,end), tagAt = 4 + ((bytes[at+1]&1) ? 0 : 2) + 9;
        if (!['Xing','Info'].includes(frame.toString('ascii',tagAt,tagAt+4)) && frame.toString('ascii',36,40) !== 'VBRI') {
            frames.push(frame); durationMs += 576000 / sampleRate;
        }
        at = end;
    }
    if (!frames.length || durationMs >= 590000) fail('Phonikud returned incomplete audio. Please try again.');
    return {bytes:Buffer.concat(frames), durationMs};
}
function encodeWav(bytes) {
    const invalid = 'Phonikud returned an invalid WAV recording. Please try again.';
    if (bytes.length < 44 || bytes.toString('ascii',0,4) !== 'RIFF' ||
        bytes.readUInt32LE(4) + 8 !== bytes.length || bytes.toString('ascii',8,12) !== 'WAVE') fail(invalid);
    let sampleRate, pcm;
    for (let at = 12; at + 8 <= bytes.length;) {
        const tag = bytes.toString('ascii',at,at+4), size = bytes.readUInt32LE(at+4), start = at+8;
        if (start + size > bytes.length) fail(invalid);
        if (tag === 'fmt ') {
            if (size < 16 || bytes.readUInt16LE(start) !== 1 || bytes.readUInt16LE(start+2) !== 1 ||
                bytes.readUInt16LE(start+14) !== 16) fail(invalid);
            sampleRate = bytes.readUInt32LE(start+4);
        }
        if (tag === 'data') pcm = bytes.subarray(start,start+size);
        at = start + size + (size % 2);
    }
    if (![16000,22050,24000].includes(sampleRate) || !pcm?.length || pcm.length % 2) fail(invalid);
    const encoder = new Mp3Encoder(1,sampleRate,48);
    const frames = [];
    for (let at = 0; at < pcm.length; at += 2304) {
        const samples = new Int16Array(Math.min(1152,(pcm.length-at)/2));
        for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(at+i*2);
        frames.push(Buffer.from(encoder.encodeBuffer(samples)));
    }
    frames.push(Buffer.from(encoder.flush()));
    return mp3Frames(Buffer.concat(frames));
}

async function synthesize(text, {fetchImpl = fetch, signal} = {}) {
    const endpoint = process.env.PHONIKUD_GENERATE_URL || 'https://phonikud-phonikud-tts.hf.space/generate';
    const timeout = AbortSignal.timeout(90000);
    try {
        const mode = /[\u05b0-\u05bb\u05c7]/u.test(text) ? 'diacritics' : 'text';
        const response = await fetchImpl(endpoint, {
            method:'POST', body:new URLSearchParams({mode,text}), signal:signal ? AbortSignal.any([signal,timeout]) : timeout
        });
        if (response.status === 429) fail('Phonikud is busy. Please try again later.');
        if (!response.ok) fail('Phonikud is temporarily unavailable. Please try again.');
        const {audio} = await response.json();
        const prefix = 'data:audio/wav;base64,';
        if (typeof audio !== 'string' || !audio.startsWith(prefix) || audio.length > 16*1024*1024) {
            fail('Phonikud returned an unreadable recording. Please try again.');
        }
        return encodeWav(Buffer.from(audio.slice(prefix.length),'base64'));
    } catch (error) {
        if (error.status) throw error;
        fail(error.name === 'TimeoutError' || error.name === 'AbortError'
            ? 'Creating the recording took too long. Please try again.' : 'Phonikud could not be reached. Please try again.');
    }
}
module.exports = {chunks, mp3Frames, synthesize};
