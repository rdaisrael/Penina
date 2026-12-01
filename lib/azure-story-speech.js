'use strict';
const audio = require('../PeninaPlus-Reader/story-audio');
function fail(message) { throw Object.assign(Error(message), {status:503}); }
function escapeXml(text) { return text.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c])); }
// Small, sequential chunks stay well below Azure's ten-minute response limit,
// including custom-length stories. Preserve every word and all nikud.
function chunks(text) {
    const result = []; let part = '';
    for (const token of text.match(/\S+\s*/gu) || []) {
        if (token.length > 1800) throw Object.assign(Error('The story contains a word that is too long to read aloud.'), {status:400});
        if (part.length + token.length > 1800) { result.push(part.trim()); part = ''; }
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
        if (bytes.length < 10 || [...bytes.subarray(6,10)].some(n => n & 128)) fail('Azure returned unreadable audio. Please try again.');
        at = 10 + ((bytes[6]<<21) | (bytes[7]<<14) | (bytes[8]<<7) | bytes[9]) + ((bytes[5]&16) ? 10 : 0);
    }
    while (at < bytes.length) {
        if (bytes.length - at === 128 && bytes.toString('ascii',at,at+3) === 'TAG') break;
        // audio-24khz-48kbitrate-mono-mp3 is MPEG-2 Layer III, 48 kbps,
        // 24 kHz, mono. Reject other encodings and incomplete frames.
        if (at + 4 > bytes.length || bytes[at] !== 255 || (bytes[at+1]&254) !== 242 ||
            (bytes[at+2]&252) !== 100 || (bytes[at+3]&192) !== 192) fail('Azure returned unreadable audio. Please try again.');
        const size = 144 + ((bytes[at+2] >> 1)&1), end = at + size;
        if (end > bytes.length) fail('Azure returned incomplete audio. Please try again.');
        const frame = bytes.subarray(at,end), tagAt = 4 + ((bytes[at+1]&1) ? 0 : 2) + 9;
        if (!['Xing','Info'].includes(frame.toString('ascii',tagAt,tagAt+4)) && frame.toString('ascii',36,40) !== 'VBRI') {
            frames.push(frame); durationMs += 24;
        }
        at = end;
    }
    if (!frames.length || durationMs >= 590000) fail('Azure returned incomplete audio. Please try again.');
    return {bytes:Buffer.concat(frames), durationMs};
}
async function synthesize(text, {fetchImpl = fetch, signal} = {}) {
    const key = process.env.AZURE_SPEECH_KEY, region = process.env.AZURE_SPEECH_REGION;
    if (!key || !/^[a-z0-9-]+$/.test(region || '')) fail('Story recording is awaiting Azure Speech setup by the site owner.');
    try {
        const response = await fetchImpl(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
            method:'POST', signal:signal ? AbortSignal.any([signal,AbortSignal.timeout(45000)]) : AbortSignal.timeout(45000),
            headers:{'Ocp-Apim-Subscription-Key':key,'Content-Type':'application/ssml+xml',
                'X-Microsoft-OutputFormat':'audio-24khz-48kbitrate-mono-mp3','User-Agent':'Penina-Reader'},
            body:`<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="he-IL"><voice name="${audio.VOICE}"><lang xml:lang="he-IL">${escapeXml(text)}</lang></voice></speak>`
        });
        if ([401,403].includes(response.status)) fail('Azure Speech could not authorize this recording. Ask the site owner to check its key and region.');
        if (response.status === 429) fail('Azure Speech has reached its usage limit or is busy. Please try again later.');
        if (!response.ok) fail('Azure Speech is temporarily unavailable. Please try again.');
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.length > 4*1024*1024) fail('Azure returned an unexpectedly large recording. Please try again.');
        return mp3Frames(bytes);
    } catch (error) {
        if (error.status) throw error;
        fail(error.name === 'TimeoutError' || error.name === 'AbortError'
            ? 'Creating the recording took too long. Please try again.' : 'Azure Speech could not be reached. Please try again.');
    }
}
module.exports = {chunks, mp3Frames, synthesize};
