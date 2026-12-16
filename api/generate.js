const { generateOpenAIText } = require("../lib/openai-text");
const reader = require("../lib/reader-response");
const { createDictaRequest, readDictaResponse } = require("../lib/dicta-nikkud");
const { createReaderResponse } = require("../lib/reader-stream");

module.exports = async function (req, res) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

    if (req.body?.action === 'binyan-worksheet') return require('../lib/binyan-handler')(req, res);

    const { prompt, suppliedText, dictaGenre, dictaOptions, readerVocabulary, sourceText, storyLength } = req.body || {};

    const targetGenre = dictaGenre === "biblical" ? "poetry" : dictaGenre;
    const validGenres = ["modern", "rabbinic", "poetry"];
    const genreToUse = validGenres.includes(targetGenre) ? targetGenre : "modern";
    const {storyContext} = req.body || {};
    if (storyContext !== undefined && (typeof storyContext !== 'string' || storyContext.length > 20000)) {
        return res.status(400).json({error:'Invalid story context.'});
    }

    if (suppliedText && suppliedText.length > 10000) {
        return res.status(413).json({ error: 'Payload too large' });
    }

    const started = Date.now();
    let stage = 'generation';
    const output = createReaderResponse(req, res);
    try {
        let textToVowelize = suppliedText;
        let analysis;
        if (sourceText !== undefined && (typeof sourceText !== "string" || sourceText.length > 10000)) return res.status(400).json({error:"Invalid supplied text."});

        if (prompt) {
            if (typeof prompt !== 'string') {
                return res.status(400).json({ error: "Prompt must be text." });
            }
            if (prompt.length > 50000) {
                return res.status(413).json({ error: "Prompt too large." });
            }
            output.progress(stage);
            const worksheetVocabulary = req.body.worksheetVocabulary;
            if (readerVocabulary || worksheetVocabulary) {
                analysis = await reader.generateReaderAnalysis(
                    prompt, worksheetVocabulary || readerVocabulary, sourceText, generateOpenAIText, storyLength, {
                    signal: output.signal,
                    onStage: value => {stage = value; output.progress(stage);},
                    onGeneration: attempt => console.info('Reader generation', attempt)
                });
                // Published readings already have teacher-approved nikkud and matching audio.
                if (req.body.action === 'reader-footnotes' && typeof sourceText === 'string') {
                    stage = 'validation';
                    const readerResult = reader.buildResult(sourceText, analysis);
                    return output.send(200, {text:sourceText, readerResult});
                }
                textToVowelize = analysis.text;
            } else {
                textToVowelize = await require('../lib/reader-halacha').generateReviewedStory(prompt, generateOpenAIText, {
                    signal: output.signal,
                    onStage: value => {stage = value; output.progress(stage);}
                });
            }
        }

        if (textToVowelize) {
            stage = 'dicta';
            output.progress(stage);
            const dictaKey = process.env.DICTA_API_KEY;
            if (!dictaKey) return output.send(500, { error: "Missing DICTA_API_KEY." });

            const dictaBody = createDictaRequest({
                text: String(textToVowelize).trim(),
                apiKey: dictaKey,
                genre: genreToUse,
                options: dictaOptions
            });
            const dictaRes = await fetch("https://nakdan-5-3.loadbalancer.dicta.org.il/addnikud", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                signal: output.signal ? AbortSignal.any([output.signal, AbortSignal.timeout(25000)]) : AbortSignal.timeout(25000),
                body: JSON.stringify(dictaBody)
            }).catch(error => {
                const timedOut = error.name === 'TimeoutError' || error.name === 'AbortError';
                throw Object.assign(new Error(timedOut
                    ? 'The Hebrew vowel service took too long. Please try again.'
                    : 'The Hebrew vowel service is temporarily unavailable. Please try again.'), {
                    status: 503, code: timedOut ? 'DICTA_TIMEOUT' : 'DICTA_NETWORK'
                });
            });

            if (!dictaRes.ok) {
                // Match Binyan Builder: an upstream failure is an application
                // service error. A 502 can be replaced by an HTML gateway page.
                throw Object.assign(new Error('The Hebrew vowel service is temporarily unavailable. Please try again.'), {
                    status: 503, code: 'DICTA_HTTP', upstreamStatus: dictaRes.status
                });
            }

            const dictaData = await dictaRes.json().catch(error => {
                const timedOut = error.name === 'TimeoutError' || error.name === 'AbortError';
                throw Object.assign(new Error(timedOut
                    ? 'The Hebrew vowel service took too long. Please try again.'
                    : 'The Hebrew vowel service returned an unreadable response. Please try again.'), {
                    status: 503, code: timedOut ? 'DICTA_TIMEOUT' : 'DICTA_RESPONSE'
                });
            });

            const result = readDictaResponse(dictaData, {
                includeAnalysis: dictaOptions?.addmorph === true
            });
            if (analysis) {
                stage = 'validation';
                // Validate Dicta's spelling changes before permitting marks-only review.
                result.readerResult = reader.buildResult(result.text, analysis, dictaData.data);
                stage = 'vocalization-review';
                output.progress(stage);
                const {reviewVocalization, createChoiceReview, wordChoices} = require('../lib/reader-vocalization');
                const review = await reviewVocalization(result.text, analysis, generateOpenAIText, {
                    signal:output.signal, storyContext, genre:genreToUse
                }).catch(error => {
                    if (error.code !== 'OPENAI_TIMEOUT' || output.signal?.aborted) throw error;
                    // The story and word alignment have already passed validation.
                    // Reuse the manual-review path instead of losing the draft;
                    // every word must be reviewed before accepting this reading.
                    console.info('Reader vowel review timed out; retaining draft for manual review');
                    return {text:result.text, issues:analysis.words.map((_, wordIndex) => ({wordIndex, kind:'nikud',
                        reason:'The automatic vowel review timed out. Check this word’s vowels in context before accepting.'}))};
                });
                result.readerResult = reader.buildResult(result.text, analysis, dictaData.data, review.text);
                result.readerResult.vowelChoices = wordChoices(review.text, result.text, dictaData.data);
                const choices = createChoiceReview(review, analysis, result.text, dictaData.data);
                if (choices) result.vocalizationReview = choices;
                result.text = result.readerResult.text;
            }
            return output.send(200, result);
        }

        return output.send(400, { error: "No input provided." });
    } catch (error) {
        const code = /^(DICTA|OPENAI)_[A-Z_]+$/.test(error.code || '') ? error.code : 'READER_FAILED';
        console.error('Reader request failed:', {stage, code, durationMs: Date.now() - started,
            ...(Number.isInteger(error.upstreamStatus) ? {upstreamStatus: error.upstreamStatus} : {})});
        return output.send(error.status === 503 ? 503 : 500, { error: error.message });
    } finally {
        output.dispose();
    }
};
