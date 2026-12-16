(function(root, factory) {
    const api = factory(typeof module === 'object' && module.exports
        ? require('../PeninaPlus-Binyan-Builder/core') : root.BinyanBuilder);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.ReaderCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function(binyan) {
    const marks = /[\u0591-\u05BD\u05BF\u05C1-\u05C2\u05C4-\u05C5\u05C7]/g;
    const wordPattern = /[\u05D0-\u05EA][\u0591-\u05BD\u05BF\u05C1-\u05C2\u05C4-\u05C5\u05C7\u05D0-\u05EA]*/g;
    const normalizeWord = text => String(text).normalize('NFD').replace(marks, '').replace(/[^\u05D0-\u05EA]/g, '');
    const skeleton = text => String(text).normalize('NFD').replace(marks, '').replace(/\r\n/g, '\n').trim();
    const words = text => [...String(text).matchAll(new RegExp(wordPattern.source, 'g'))];
    const normalizePhrase = text => words(text).map(token => normalizeWord(token[0])).join(' ');
    const escapeHtml = text => String(text).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    // את covers both the personal pronoun and the understood direct-object marker.
    const pronouns = new Set('אני אתה את הוא היא אנחנו אנו אתם אתן הם הן שלי שלך שלו שלה שלנו שלכם שלכן שלהם שלהן אותו לו שהוא'.split(' '));
    // Unpointed לו normally stands for לוֹ here. Conditional לוּ is a
    // different word, identifiable from its vowels or contextual gloss.
    function conditionalLu(word, translation) {
        if (word.includes('ּ')) return true;
        if (word.includes('ֹ')) return false;
        return /^(?:if|would that|were it|i wish)\b/i.test(translation.trim());
    }
    // Like contextual name recognition, English transliterations are identified
    // by the analyzer, including prefixed/inflected words and whole expressions.
    const englishTransliteration = item => item.match === '__english_transliteration__'
        && item.form === '' && item.isName !== true;
    // The marker distinguishes Sunday/Monday etc. from unrelated ordinal uses.
    const weekday = item => item.match === '__weekday__' && item.form === '' && item.isName !== true
        && /^[ובכלמשה]*(?:יום )?(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|ששי|שבת)$/.test(normalizePhrase(item.word));
    const regularInfinitivePair = 'פעל שלם|שם הפועל';
    const canonicalForm = form => String(form).replace(/\s*\([^)]*\)/g, '').trim();
    // Look up only requested, selected pairs. Catalogue patterns are specific
    // to the tense and include verified irregular readings as well.
    function verbReadings(root, pair) {
        if (!binyan.validPair(pair)) return [];
        if (pair === regularInfinitivePair) {
            const vetted = binyan.standardInfinitive(root, pair);
            return vetted ? [vetted] : [];
        }
        // Reader normally validates on the server. A browser without the
        // dictionary cannot grant mastery based on a proposed label alone.
        if (!binyan.catalogue?.entries) return [];
        const tense = pair.split('|')[1];
        return [...new Set(binyan.catalogue.entries(root, pair).flatMap(entry =>
            Object.values(entry.forms[tense]).flat()))];
    }
    function verbSpelling(value, prefixed) {
        const key = binyan.catalogue.pointedKey(value);
        // An attached prefix may add or remove initial dagesh.
        return prefixed ? key.replace(/^([א-ת][\u05B0-\u05BB]*)\u05BC/, '$1') : key;
    }
    function matchingReadings(word, prefix, readings) {
        let stem = word.normalize('NFD');
        for (const letter of prefix) {
            if (!stem.startsWith(letter)) return [];
            stem = stem.slice(1).replace(/^[\u0591-\u05C7]+/, '');
        }
        if (/[\u05B0-\u05BC\u05C7]/.test(stem)) {
            const key = verbSpelling(stem, prefix);
            return readings.filter(value => verbSpelling(value, prefix) === key);
        }
        // Before vowel review, accept dictionary spelling and full/defective
        // vowel letters. Never remove arbitrary consonantal vav or yod.
        const bare = normalizeWord(stem);
        return readings.filter(value => bare === normalizeWord(value)
            || bare === normalizeWord(binyan.catalogue.pointedKey(value))
            || bare === normalizeWord(value.normalize('NFD')
                .replace(/([^ו])ֹ/g, '$1ו').replace(/ֻ/g, 'ו').replace(/ִ([ּׁׂ]*)(?![יּׁׂ])/g, '$1י')));
    }
    function standardInfinitiveVocabulary(profile) {
        return Object.fromEntries(profile.verbs.map(root => [root, binyan.standardInfinitive(root, regularInfinitivePair)]).filter(([,form]) => form));
    }
    function normalizeVocabulary(profile) {
        if (!profile || !['complete','pos','upload'].includes(profile.mode)) throw new Error('Invalid vocabulary mode.');
        const result = {mode: profile.mode};
        profile = {preps:[], adverbs:[], conjunctions:[], questionWords:[], expressions:[], ...profile};
        for (const key of ['words','verbs','nouns','adjs','preps','adverbs','conjunctions','questionWords','expressions','forms']) {
            if (!Array.isArray(profile[key]) || profile[key].some(x => typeof x !== 'string')) throw new Error('Invalid vocabulary list.');
            result[key] = [...new Set(profile[key].map(x => key === 'forms' ? x.trim() : normalizePhrase(x)).filter(Boolean))];
        }
        return result;
    }
    function validateAnalysis(data, profile, sourceText) {
        if (!data || typeof data.text !== 'string' || !Array.isArray(data.words)) throw new Error('The reader analysis is incomplete. Please generate again.');
        const text = data.text.trim();
        if (!text.includes('\n') || !text.split('\n').slice(1).join('').trim()) throw new Error('The story must include a title and body.');
        if (sourceText !== undefined && skeleton(text) !== skeleton(sourceText)) throw new Error('The analysis changed the supplied text. Your original text has been kept; please try again.');
        const tokens = words(text);
        if (!tokens.length || tokens.length !== data.words.length) throw new Error('Word analysis does not match the story. Please generate again.');
        const normalized = normalizeVocabulary(profile);
        // A spelling can belong to both lists. A verb needs a selected form,
        // while a contextual noun match must not inherit the verb's restrictions.
        const complete = normalized.mode === 'complete';
        const nonVerbs = new Set(complete ? normalized.words : [
            ...normalized.nouns,...normalized.adjs,...normalized.preps,...normalized.adverbs,
            ...normalized.conjunctions,...normalized.questionWords,...normalized.expressions
        ]);
        const roots = new Set(normalized.verbs.map(root => binyan.normalize(root)));
        const forms = new Set(normalized.forms.map(canonicalForm));
        const readings = new Map();
        const verbChecks = {};
        const matchesEntry = (match, form) => !complete && form
            ? roots.has(binyan.normalize(match)) && forms.has(canonicalForm(form)) : nonVerbs.has(match);
        const analysis = data.words.map((item, i) => {
            if (!item || normalizeWord(item.word) !== normalizeWord(tokens[i][0]) || typeof item.mastered !== 'boolean' || typeof item.translation !== 'string' || !item.translation.trim() || typeof item.match !== 'string' || typeof item.form !== 'string') throw new Error('Invalid word analysis. Please generate again.');
            // Older saved analyses have no prefix metadata; retain their exact-word grouping.
            const candidatePrefix = typeof item.prefix === 'string' ? item.prefix.normalize('NFD').replace(marks, '').trim() : '';
            const surface = normalizeWord(item.word);
            // Only strip identified grammatical prefixes. Older analyses omitted ו.
            let prefix = /^ו?[לבשה]*$/.test(candidatePrefix) && surface.startsWith(candidatePrefix) && candidatePrefix.length < surface.length ? candidatePrefix : '';
            if (item.isName !== undefined && typeof item.isName !== 'boolean') throw new Error('Invalid word name analysis. Please generate again.');
            const match = normalizePhrase(item.match);
            const known = (!match.includes(' ') && matchesEntry(match, item.form))
                || englishTransliteration(item) || weekday(item);
            let verbAllowed = true;
            if (!complete && item.form) {
                verbAllowed = false;
                if (known) {
                    const pair = canonicalForm(item.form);
                    const key = binyan.normalize(match) + '|' + pair;
                    if (!readings.has(key)) readings.set(key, verbReadings(match, pair));
                    const candidates = readings.get(key);
                    let verified = matchingReadings(tokens[i][0], prefix, candidates);
                    // Try a conjunction only after the intact form, e.g. ויתר.
                    if (!verified.length && !prefix && surface.startsWith('ו')) {
                        verified = matchingReadings(tokens[i][0], 'ו', candidates);
                        if (verified.length) prefix = 'ו';
                    }
                    verbAllowed = verified.length > 0;
                    // Send only plausible readings to final vowel review.
                    if (verbAllowed) verbChecks[i] = verified;
                }
            }
            // Recover literal matches, but require contextual evidence for
            // ambiguous spellings, even when the model supplies no match.
            const directMatch = complete ? nonVerbs.has(surface) : item.form
                ? match === surface && matchesEntry(match, item.form) && verbAllowed
                : nonVerbs.has(surface) && !roots.has(binyan.normalize(surface)) && !roots.has(binyan.normalize(match));
            const assumed = pronouns.has(surface) && (surface !== 'לו' || !conditionalLu(tokens[i][0], item.translation));
            return {...item, prefix, isName: item.isName === true,
                match: directMatch ? surface : item.match,
                mastered: assumed || directMatch || (item.mastered && known && verbAllowed)};
        });
        // Older saved analyses have no phrase list. New spans use zero-based word
        // indexes, with end exclusive; punctuation and line boundaries cannot be crossed.
        const phrases = data.phrases === undefined ? [] : data.phrases;
        if (!Array.isArray(phrases)) throw new Error('Invalid phrase analysis. Please generate again.');
        const occupied = new Set();
        const validatedPhrases = phrases.map(phrase => {
            if (!phrase || !Number.isInteger(phrase.start) || !Number.isInteger(phrase.end) || phrase.start < 0 || phrase.end > tokens.length || phrase.end - phrase.start < 2 || typeof phrase.word !== 'string' || typeof phrase.mastered !== 'boolean' || typeof phrase.translation !== 'string' || !phrase.translation.trim() || typeof phrase.match !== 'string' || typeof phrase.form !== 'string') throw new Error('Invalid phrase analysis. Please generate again.');
            const span = tokens.slice(phrase.start, phrase.end);
            if (normalizePhrase(phrase.word) !== span.map(token => normalizeWord(token[0])).join(' ')) throw new Error('Phrase analysis does not match the story. Please generate again.');
            for (let i = phrase.start; i < phrase.end; i++) {
                if (occupied.has(i)) throw new Error('Overlapping phrase analysis. Please generate again.');
                occupied.add(i);
                if (i > phrase.start && !/^[ \t\u05BE-]+$/.test(text.slice(tokens[i-1].index + tokens[i-1][0].length, tokens[i].index))) throw new Error('Phrase crosses a punctuation or line boundary. Please generate again.');
            }
            if (phrase.isName !== undefined && typeof phrase.isName !== 'boolean') throw new Error('Invalid phrase name analysis. Please generate again.');
            const match = normalizePhrase(phrase.match);
            const known = (match.includes(' ') && matchesEntry(match, phrase.form)) || englishTransliteration(phrase) || weekday(phrase);
            return {...phrase, isName: phrase.isName === true, mastered: phrase.mastered && known};
        });
        return {text: sourceText === undefined ? text : sourceText.trim(), words: analysis, phrases: validatedPhrases, vocabulary: normalized, verbChecks};
    }
    // Keep grammatical variants of one gloss together without conflating
    // homographs. Use the existing contextual translation even when an
    // unknown word has neither a vocabulary match nor a verb form.
    function noteKey(base, translation, form) {
        const gloss = translation.split('; ', 1)[0].trim().toLowerCase();
        const sense = gloss.replace(/^(?:(?:that|to|in|at|on|the|a|an) +)+/, '')
            .replace(/^(?:am|is|are) (\w+)ing$/, '$1') || gloss;
        return 'sense:' + JSON.stringify([base, canonicalForm(form || ''), sense]);
    }
    function buildResult(text, analysis, dictaTokens = [], reviewedText) {
        let vocalized = words(text);
        if (!analysis || vocalized.length !== analysis.words.length) throw new Error('Vocalization changed the source word count. Please try again.');
        const nativePairs = dictaTokens.flatMap(token => {
            const original = words(token.str || '');
            const selected = token.sep ? (token.nakdan?.word || token.str || '') : (token.nakdan?.options?.[0]?.w || token.str || '');
            const pointed = words(selected.replace(/\|/g, ''));
            return original.length === pointed.length ? original.map((word, i) => [normalizeWord(word[0]), pointed[i][0]]) : [];
        });
        const spellingChanges = [];
        const mismatch = vocalized.findIndex((token, i) => {
            const original = normalizeWord(analysis.words[i].word), pointed = normalizeWord(token[0]);
            if (original === pointed) return false;
            // Full spelling can contain extra vowel letters (סיפורים -> סִפּוּרִים).
            // Accept this only from Dicta's selected option for the exact original token.
            const native = nativePairs[i];
            const permitted = nativePairs.length === vocalized.length && native?.[0] === original && native?.[1] === token[0] && original.replace(/[וי]/g, '') === pointed.replace(/[וי]/g, '');
            if (permitted) spellingChanges.push({source:analysis.words[i].word, pointed:token[0]});
            return !permitted;
        });
        if (mismatch !== -1) throw new Error(`Vocalization changed the source word “${analysis.words[mismatch].word}” to “${vocalized[mismatch][0]}”. Please try again.`);
        if (reviewedText !== undefined) {
            const reviewed = words(reviewedText);
            if (reviewed.length !== vocalized.length || reviewed.some((word, i) => normalizeWord(word[0]) !== normalizeWord(vocalized[i][0]))) {
                throw new Error('The Hebrew vowel review changed the source words. Please try again.');
            }
            spellingChanges.length = 0;
            reviewed.forEach((word, i) => {
                if (normalizeWord(analysis.words[i].word) !== normalizeWord(word[0])) {
                    spellingChanges.push({source:analysis.words[i].word, pointed:word[0]});
                }
            });
            vocalized = reviewed;
        }
        // Dicta may normalize whitespace/punctuation. Retain the source layout verbatim
        // and accept only vocalization of the same Hebrew consonants in the same order.
        let wordIndex = 0;
        text = analysis.text.replace(new RegExp(wordPattern.source, 'g'), () => vocalized[wordIndex++][0]);
        const tokens = words(text);
        const notes = [], ids = new Map();
        const phraseByWord = new Map();
        for (const phrase of analysis.phrases || []) {
            for (let i = phrase.start; i < phrase.end; i++) phraseByWord.set(i, phrase);
        }
        const tokenAnalysis = analysis.words.map((originalItem, i) => {
            const phrase = phraseByWord.get(i);
            const word = tokens[i][0];
            const candidates = analysis.verbChecks?.[i];
            const checkedItem = candidates && !matchingReadings(word, originalItem.prefix, candidates).length
                ? {...originalItem, mastered:false} : originalItem;
            // The final vowels may arrive after analysis. Preserve an explicit
            // workbook match and the usual whole-phrase override.
            let item = checkedItem;
            if (phrase) item = {...checkedItem, mastered: phrase.mastered};
            else if (word.startsWith('ל') && normalizeWord(word) === 'לו' && checkedItem.match !== 'לו') {
                item = {...checkedItem, mastered: !conditionalLu(word, checkedItem.translation)};
            }
            if (phrase && i !== phrase.end - 1) return {...item, word: tokens[i][0], start: tokens[i].index, noteId: null};
            // Group by the same word form after removing contextually identified prefixes.
            const base = phrase
                ? 'phrase:' + analysis.words.slice(phrase.start, phrase.end).map(word => normalizeWord(word.word).slice((word.prefix || '').length)).join(' ')
                : 'word:' + normalizeWord(item.word).slice((item.prefix || '').length);
            const noteWord = phrase ? text.slice(tokens[phrase.start].index, tokens[i].index + tokens[i][0].length) : tokens[i][0];
            const translation = (phrase || item).translation.trim();
            let noteId = null;
            // Name status belongs to this occurrence, not its spelling: דוד may
            // be David here and ordinary vocabulary (uncle) elsewhere.
            const isName = phrase
                ? phrase.isName === true || analysis.words.slice(phrase.start, phrase.end).every(word => word.isName === true)
                : item.isName === true;
            if (!item.mastered && !isName) {
                const key = noteKey(base, translation, (phrase || item).form);
                if (!ids.has(key)) { ids.set(key, notes.length + 1); notes.push({id: notes.length + 1, word: noteWord, key, translation}); }
                noteId = ids.get(key);
                const note = notes[noteId - 1];
                if (!note.translation.toLowerCase().split('; ').includes(translation.toLowerCase())) note.translation += '; ' + translation;
            }
            return {...item, word: tokens[i][0], start: tokens[i].index, noteId};
        });
        return {text, sourceText:analysis.text, spellingChanges, words: tokenAnalysis, notes, vocabulary: analysis.vocabulary};
    }
    function storyLengthPlan(length) {
        const value = String(length || '').trim();
        const range = value.match(/^(\d+)-(\d+) words$/i);
        const exact = value.match(/^(\d+) words$/i);
        const pages = value.match(/^(\d+(?:\.\d+)?)\s*-?\s*pages?$/i);
        const paragraphs = value.match(/^(\d+)\s*-?\s*paragraphs?$/i);
        const minWords = range ? Number(range[1]) : exact ? Number(exact[1]) : pages ? Math.ceil(Number(pages[1]) * 300)
            : paragraphs ? Number(paragraphs[1]) * 50 : 0;
        const maxWords = range ? Number(range[2]) : exact ? minWords : undefined;
        return {minWords, maxWords, instruction:minWords
            ? `Write ${minWords}–${maxWords ?? Math.ceil(minWords * 1.2)} Hebrew words in the STORY BODY alone, excluding the title, questions, answer lines and footnotes. This is a reading-length target; worksheet space must never shorten the story. Use paragraphs separated by blank lines, with paragraph and sentence lengths appropriate to the requested word count. Keep beginner sentences simple without shortening the overall story.`
            : `Requested story length: ${value}. This applies to the story alone, excluding questions and answer space. Use developed paragraphs of at least 3 sentences, separated by blank lines.`};
    }
    function validateStoryLength(text, length) {
        const {minWords, maxWords} = storyLengthPlan(length);
        const count = words(String(text).split('\n').slice(1).join('\n')).length;
        if (count < minWords) throw new Error(`The story was too short (${count} words; at least ${minWords} required). Please generate again.`);
        if (maxWords !== undefined && count > maxWords) throw new Error(`The story was too long (${count} words; at most ${maxWords} required). Please generate again.`);
    }
    function readingSections(text) {
        const paragraphs = String(text).split('\n').slice(1).map(s => s.trim()).filter(Boolean);
        const sections = [];
        let pending = [];
        for (const paragraph of paragraphs) {
            pending.push(paragraph);
            const passage = pending.join('\n\n');
            if (words(passage).length >= 40 && (passage.match(/[.!?׃]+(?:["”׳״]*)/g) || []).length >= 3) {
                sections.push(passage);
                pending = [];
            }
        }
        if (pending.length) {
            if (sections.length) sections[sections.length - 1] += '\n\n' + pending.join('\n\n');
            else sections.push(pending.join('\n\n'));
        }
        return sections;
    }
    function worksheetPlan(text, count) {
        const sections = readingSections(text);
        const total = Number(count);
        const reviewCount = sections.length > 1 ? (total >= 4 ? 2 : 1) : total;
        const localCount = total - reviewCount;
        const targets = Array.from({length: localCount}, (_, i) => Math.ceil((i + 1) * sections.length / (localCount + 1)));
        return {sections, targets: targets.concat(Array(reviewCount).fill(0))};
    }
    function validateWorksheet(text, count, targets) {
        if (typeof text !== 'string') throw new Error('The worksheet response is missing.');
        const lines = text.trim().split('\n');
        const title = lines.shift();
        const questions = [];
        let current;
        for (const line of lines) {
            if (!line.trim()) continue;
            const match = line.match(/^\s*(\d+)\.\s+(.+)/);
            if (match) { current = {number:Number(match[1]), text:match[2], lines:0}; questions.push(current); }
            else if (line.trim() === '[LINE]' && current) current.lines++;
            else throw new Error('Worksheet formatting was incomplete. Please generate it again.');
        }
        if (!title || questions.length !== Number(count) || questions.some((q,i) => q.number !== i+1 || q.lines < 2 || q.lines > 4)) throw new Error('Worksheet question count or answer lines did not match the request. Please generate it again.');
        if (targets) {
            if (targets.length !== questions.length) throw new Error('Worksheet section count did not match. Please generate it again.');
            questions.forEach((question, i) => {
                const tag = question.text.match(/^\[SECTION (\d+)\]\s+(.+)$/);
                if (!tag || Number(tag[1]) !== targets[i]) throw new Error('Worksheet question placement did not match. Please generate it again.');
                question.section = Number(tag[1]);
                question.text = tag[2];
            });
        }
        return {title,questions};
    }
    function editWorksheetQuestions(saved, texts) {
        if (!saved?.worksheet || !Array.isArray(texts) || texts.length !== saved.worksheet.questions.length) throw new Error('The worksheet has changed. Reopen Edit Questions.');
        const questions = saved.worksheet.questions.map((question, index) => {
            const text = typeof texts[index] === 'string' ? texts[index].trim() : texts[index];
            if (typeof text !== 'string' || !text.trim() || text.length > 2000) throw new Error(`Enter 1–2000 characters for Question ${question.number}.`);
            if (text === question.text) return {...question};
            const updated = {...question, text};
            delete updated.vowelChoices;
            // Notes belong to analyzed Hebrew occurrences. Never attach an old
            // translation to a newly typed word, including an ambiguous phrase.
            if (question.noteIds) {
                const before = words(question.text).map(token => token[0]);
                const after = words(text).map(token => token[0]);
                updated.noteIds = before.length === after.length && before.every((word, i) => word === after[i])
                    ? [...question.noteIds] : after.map(() => null);
            }
            return updated;
        });
        return {...saved, worksheet:{...saved.worksheet, questions}};
    }
    function worksheetAnalysisText(saved) {
        return [saved.worksheet.title, ...saved.worksheet.questions.map(question => question.text)].join('\n\n');
    }
    function applyWorksheetAnalysis(saved, result) {
        const fail = () => { throw new Error('The Hebrew check did not match your edited questions. Please try saving again.'); };
        const source = worksheetAnalysisText(saved);
        if (!result || result.sourceText !== source || typeof result.text !== 'string' || !Array.isArray(result.words) || !Array.isArray(result.notes)) fail();
        const pointed = words(result.text);
        const original = words(source);
        if (original.length !== result.words.length || pointed.length !== result.words.length) fail();
        const ids = new Set();
        for (const note of result.notes) {
            if (!note || !Number.isInteger(note.id) || ids.has(note.id) || typeof note.word !== 'string' || typeof note.translation !== 'string') fail();
            ids.add(note.id);
        }
        result.words.forEach((word, i) => {
            if (!word || word.word !== pointed[i][0] || (word.noteId !== null && !ids.has(word.noteId))) fail();
            if (normalizeWord(word.word) !== normalizeWord(original[i][0])
                && !result.spellingChanges?.some(change => change.source === original[i][0] && change.pointed === word.word)) fail();
        });
        let index = 0;
        const apply = text => {
            const noteIds = [], vowelChoices = [];
            const value = text.replace(new RegExp(wordPattern.source, 'g'), () => {
                const word = result.words[index];
                vowelChoices.push(result.vowelChoices?.[index] || []);
                index++;
                noteIds.push(word.noteId);
                return word.word;
            });
            return {text:value, noteIds, ...(result.vowelChoices ? {vowelChoices} : {})};
        };
        const title = apply(saved.worksheet.title);
        const questions = saved.worksheet.questions.map(question => ({...question, ...apply(question.text)}));
        const updated = {...saved, worksheet:{...saved.worksheet, title:title.text, titleNoteIds:title.noteIds, ...(title.vowelChoices ? {titleVowelChoices:title.vowelChoices} : {}), questions, notes:result.notes}};
        if (worksheetAnalysisText(updated) !== result.text) fail();
        return updated;
    }
    function createRequestTracker() {
        let story = 0, worksheet = 0;
        return {
            beginStory() { worksheet++; return ++story; },
            beginWorksheet() { return {story, worksheet:++worksheet}; },
            isStory(id) { return id === story; },
            isWorksheet(id) { return id.story === story && id.worksheet === worksheet; }
        };
    }
    function registerNote(byWord, note) {
        let key = note.key;
        // Older backups have spelling-only keys, or no key at all.
        if (typeof key !== 'string' || !key.startsWith('sense:')) {
            const surface = normalizePhrase(note.word);
            const base = typeof key === 'string' && key || (surface.includes(' ') ? 'phrase:' : 'word:') + surface;
            key = noteKey(base, note.translation);
        }
        if (!byWord.has(key)) byWord.set(key, {...note, id:byWord.size + 1});
        const entry = byWord.get(key);
        const meanings = new Set(entry.translation.split('; '));
        for (const meaning of note.translation.split('; ')) meanings.add(meaning);
        entry.translation = [...meanings].join('; ');
        return entry;
    }
    return {registerNote, standardInfinitiveVocabulary, storyLengthPlan, validateStoryLength, readingSections, normalizeWord, normalizePhrase, skeleton, words, escapeHtml, normalizeVocabulary, validateAnalysis, buildResult, worksheetPlan, validateWorksheet, editWorksheetQuestions, worksheetAnalysisText, applyWorksheetAnalysis, createRequestTracker};
});
