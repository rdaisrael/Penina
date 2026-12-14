(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.PeninaKnowledgeCards = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    // Plain text remains authoritative for answer matching and generation. Formatting
    // is a small allowlisted paragraph/run model, never saved or trusted HTML.
    function normalizeTextFormat(text, format) {
        if (!format || !Array.isArray(format.paragraphs) || !format.paragraphs.length || format.paragraphs.length > 5000) return null;
        const paragraphs = [];
        for (const paragraph of format.paragraphs) {
            if (!paragraph || !Array.isArray(paragraph.runs) || paragraph.runs.length > 10000) return null;
            const runs = [];
            for (const run of paragraph.runs) {
                if (!run || typeof run.text !== 'string' || /[\r\n]/.test(run.text)) return null;
                if (!run.text) continue;
                const bold = run.bold === true, previous = runs[runs.length - 1];
                if (previous?.bold === bold) previous.text += run.text;
                else runs.push({text:run.text, bold});
            }
            paragraphs.push({runs, direction:['ltr','rtl'].includes(paragraph.direction) ? paragraph.direction : 'auto',
                align:['left','right','center'].includes(paragraph.align) ? paragraph.align : 'start'});
        }
        // Card normalization trims surrounding whitespace; trim its matching runs too.
        while (paragraphs.length) {
            const runs = paragraphs[0].runs;
            while (runs.length && !runs[0].text.trimStart()) runs.shift();
            if (runs.length) {runs[0].text = runs[0].text.trimStart(); break;}
            paragraphs.shift();
        }
        while (paragraphs.length) {
            const runs = paragraphs[paragraphs.length - 1].runs;
            while (runs.length && !runs[runs.length - 1].text.trimEnd()) runs.pop();
            if (runs.length) {runs[runs.length - 1].text = runs[runs.length - 1].text.trimEnd(); break;}
            paragraphs.pop();
        }
        if (!paragraphs.length || paragraphs.map(p => p.runs.map(run => run.text).join('')).join('\n') !== String(text || '').trim()) return null;
        return {paragraphs};
    }
    function questionAutoDirection(text) {
        // Ignore punctuation and niqqud when identifying the opening words.
        let hebrewWords = 0;
        for (const [word] of text.matchAll(/[\p{L}][\p{L}\p{M}]*(?:['’׳״"][\p{L}\p{M}]+)*/gu)) {
            if (/^[a-z]/i.test(word)) return hebrewWords ? 'ltr' : 'auto';
            if (!/^[א-ת]/u.test(word) || ++hebrewWords > 3) break;
        }
        return 'auto';
    }
    function questionTextFormat(text, format) {
        const normalized = normalizeTextFormat(text, format);
        const lines = text.split('\n');
        if (!lines.some(line => questionAutoDirection(line) === 'ltr')) return normalized;
        const paragraphs = normalized?.paragraphs || lines.map(line => ({
            runs:line ? [{text:line,bold:false}] : [], direction:'auto', align:'start'
        }));
        for (const paragraph of paragraphs) {
            if (paragraph.direction === 'auto') paragraph.direction = questionAutoDirection(paragraph.runs.map(run => run.text).join(''));
        }
        return {paragraphs};
    }
    function formattedTextHTML(text, format) {
        const escape = value => String(value || '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
        const normalized = normalizeTextFormat(text, format);
        if (!normalized) return escape(text);
        // Default alignment follows the view (centered cards, start-aligned notes).
        // Changing paragraph direction alone must not replace that alignment.
        return normalized.paragraphs.map(paragraph => `<span data-rich-paragraph dir="${paragraph.direction}" style="display:block;min-height:1em;white-space:pre-wrap;font-weight:400;text-align:${paragraph.align === 'start' ? 'inherit' : paragraph.align}">${paragraph.runs.map(run => run.bold ? '<strong style="font-weight:700">'+escape(run.text)+'</strong>' : escape(run.text)).join('') || '<br>'}</span>`).join('');
    }
    function hebrewPhraseRanges(text) {
        const groups = [];
        for (const line of text.matchAll(/[^\r\n]+/gu)) {
            if (!/\p{Script=Latin}/u.test(line[0])) continue;
            const words = Array.from(line[0].matchAll(/\S+/gu));
            for (let i = 0; i < words.length; i++) {
                if (!/[א-ת]/u.test(words[i][0])) continue;
                const left = words[Math.max(0,i-1)], right = words[Math.min(words.length-1,i+1)];
                const start = line.index + left.index, end = line.index + right.index + right[0].length;
                const last = groups[groups.length-1];
                if (last && start < last.end) last.end = end;
                else groups.push({start,end});
            }
        }
        return groups;
    }
    // Group mixed-language phrases only in the rendered view. Range keeps inline
    // bold markup and the original text, including ordinary spaces, intact.
    function protectHebrew(element) {
        if (!/[א-ת]/u.test(element.textContent) || !/\p{Script=Latin}/u.test(element.textContent) ||
            element.isContentEditable || element.tagName === 'TEXTAREA' || element.tagName === 'INPUT') return;
        const nodes = [];
        function flush() {
            if (!nodes.length) return;
            const text = nodes.map(node => node.data).join('');
            let offset = 0;
            const parts = nodes.splice(0).map(node => {
                const start = offset;
                offset += node.length;
                return {node, start, end: offset};
            });
            const groups = hebrewPhraseRanges(text);
            for (const {start,end} of groups.reverse()) {
                const first = parts.find(part => part.end > start);
                const last = parts.find(part => part.end >= end);
                const range = element.ownerDocument.createRange();
                range.setStart(first.node,start-first.start);
                range.setEnd(last.node,end-last.start);
                const span = element.ownerDocument.createElement('span');
                span.dataset.hebrewPhrase = '';
                span.style.whiteSpace = 'pre';
                span.append(range.extractContents());
                range.insertNode(span);
            }
        }
        function visit(parent) {
            for (const child of Array.from(parent.childNodes)) {
                if (child.nodeType === 3) nodes.push(child);
                else if (child.nodeType === 1) {
                    if (child.matches('[data-hebrew-phrase],br,img,svg,button')) flush();
                    else if (child.matches('[data-rich-paragraph],div,p,h1,h2,h3')) {
                        flush(); visit(child); flush();
                    } else visit(child);
                }
            }
        }
        visit(element);
        flush();
    }
    // Let ordinary words flow at the design size. Shrink only actual overflow.
    function fitCardLines(elements, minimum = 1, frameFor = element => element) {
        for (const element of elements) {
            if (!element.clientWidth) continue;
            protectHebrew(element);
            element.style.fontSize = '';
            const frame = frameFor(element);
            const fits = () => frame.scrollWidth <= frame.clientWidth + 1 &&
                frame.scrollHeight <= frame.clientHeight + 1 &&
                element.scrollWidth <= element.clientWidth + 1 &&
                element.scrollHeight <= frame.clientHeight + 1;
            if (fits()) continue;
            let high = parseFloat(getComputedStyle(element).fontSize), low = Math.min(minimum,high);
            for (let step = 0; step < 14; step++) {
                const size = (low + high) / 2;
                element.style.fontSize = size + 'px';
                if (fits()) low = size;
                else high = size;
            }
            element.style.fontSize = low + 'px';
        }
    }
    const FORMAT = 'penina-knowledge-cards';
    const text = value => typeof value === 'string' ? value.trim() : '';
    const hasInformation = card => Boolean(text(card.additionalInformation));
    const choiceKey = value => text(value).normalize('NFKC').toLowerCase().replace(/[\u0591-\u05c7]/g, '').replace(/[^\p{L}\p{N}]/gu, '');
    const binaryPairs = [
        [['yes', 'כֵּן'], ['no', 'לֹא']],
        [['true', 'אֱמֶת'], ['false', 'שֶׁקֶר']],
        [['correct', 'נָכוֹן'], ['incorrect', 'לֹא נָכוֹן']],
    ];
    const unpoint = value => value.normalize('NFKD').replace(/[\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7]/gu, '');
    function binaryDistractor(answer, mode = 'mixed') {
        const original = text(answer);
        const label = original.replace(/[.!?…׃]+$/u, '').trim();
        const punctuation = original.slice(label.length).trim().slice(0, 3);
        const key = unpoint(label).toLowerCase().replace(/[\s־-]+/gu, ' ');
        for (const pair of binaryPairs) {
            const index = pair.findIndex(([english, hebrew]) => key === english || key === unpoint(hebrew));
            if (index < 0) continue;
            const [english, hebrew] = pair[1 - index];
            if (mode === 'hebrew' || (mode === 'mixed' && /[א-ת]/u.test(label))) {
                return (/\p{M}/u.test(label.normalize('NFKD')) ? hebrew : unpoint(hebrew)) + punctuation;
            }
            if (/[a-z]/i.test(label) && label === label.toUpperCase()) return english.toUpperCase() + punctuation;
            return (/^[a-z]/.test(label) ? english : english[0].toUpperCase() + english.slice(1)) + punctuation;
        }
        return null;
    }
    function distractorSlots(answer, choices) {
        if (!binaryDistractor(answer)) return choices ? [...choices] : ['', '', ''];
        const filled = (choices || []).filter(value => value.trim());
        return filled.length ? filled : [''];
    }
    // Known opposites need no model call. Keep multi-choice banks explicitly supplied by a teacher.
    function planDistractors(requests, mode) {
        const paired = [], aiRows = [];
        for (const row of requests) {
            const opposite = binaryDistractor(row.definition, mode);
            if (!opposite) {
                aiRows.push(row);
                continue;
            }
            let slot = row.slots[0];
            if (row.answers.some(value => value.trim())) {
                // Leave filled manual choices alone unless the teacher selects one for regeneration.
                const existing = row.answers.findIndex(value => choiceKey(value) === choiceKey(opposite));
                slot = row.slots.find(i => existing >= 0 ? i === existing : row.answers[i].trim());
            }
            paired.push({id: row.id, cells: slot === undefined ? [] : [{slot, answer: opposite}]});
        }
        return {paired, aiRows};
    }
    function validChoices(answer, choices) {
        return Array.isArray(choices) && choices.length >= 1 && choices.length <= 5 && choices.every(value => typeof value === 'string' && value.length <= 500 && choiceKey(value) && choiceKey(value) !== choiceKey(answer))
            && new Set(choices.map(choiceKey)).size === choices.length;
    }
    function practiceCards(deck, language) {
        return deck.cards.filter(card => validChoices(card.answer, card.distractors?.[language]));
    }
    function answerLanguage(value) {
        const text = value.normalize('NFKD');
        const english = /\p{Script=Latin}/u.test(text);
        if (/[א-ת]/u.test(text)) return english ? 'mixed' : 'hebrew';
        return english ? 'english' : 'other';
    }
    function matchesAnswerWording(choice, correctAnswer) {
        const language = answerLanguage(correctAnswer);
        if (answerLanguage(choice) !== language) return false;
        if (language !== 'hebrew' && language !== 'mixed') return true;
        // Normalize only for comparison. Keep the teacher's spelling and marks in the saved text.
        const hebrewWords = value => value.normalize('NFKD').match(/[א-ת][א-ת\p{M}]*(?:[׳״'"][א-ת][א-ת\p{M}]*)*/gu) || [];
        const correct = hebrewWords(correctAnswer), proposed = hebrewWords(choice);

        const pointed = word => /[\u05b0-\u05bd\u05bf\u05c1\u05c2\u05c7]/u.test(word);
        if (correct.some(pointed) !== proposed.some(pointed)) return false;
        if (correct.every(pointed) && !proposed.every(pointed)) return false;
        // A card can point one name and leave another bare. Check repeated words individually.
        const letters = word => word.replace(/\p{M}/gu, '');
        return proposed.every(word => {
            const variants = correct.filter(original => letters(original) === letters(word));
            return !variants.length || variants.includes(word);
        });
    }
    function matchesDistractorLanguage(choice, correctAnswer, mode) {
        if (mode === 'mixed') return matchesAnswerWording(choice, correctAnswer);
        // A number or numeric date can be written the same way in either language.
        const numeric = value => /\p{N}/u.test(value) && !/\p{L}/u.test(value);
        if (numeric(correctAnswer) && numeric(choice)) return true;
        return mode === 'hebrew' ? /[א-ת]/u.test(choice) : /[a-z]/i.test(choice) && !/[א-ת]/u.test(choice);
    }
    function pictureForSide(picture, back) {
        if (!back) return picture;
        if (!Array.isArray(picture?.answerTargets)) return null;
        const question = pictureTargets(picture).map(t => ({...t, locked: true}));
        const targets = [...question, ...picture.answerTargets];
        return {...picture, targets, target: targets[0] || null};
    }
    const pictureTargets = picture => Array.isArray(picture?.targets) ? picture.targets : picture?.target ? [picture.target] : [];
    // Older drafts stored a full copy of the question on the answer side.
    // Keep only additions and edited copies when upgrading those drafts.
    function upgradeAnswerMarkers(picture) {
        if (!picture?.answerTargets || picture.answerOverlay) return;
        const originals = new Set(pictureTargets(picture).map(t => JSON.stringify(copyPictureTarget(t))));
        picture.answerTargets = picture.answerTargets.filter(t => !originals.has(JSON.stringify(copyPictureTarget(t))));
        picture.answerOverlay = true;
    }
    // Fractional corner cutouts, clockwise from top left. Keep a continuous
    // horizontal and vertical strip so opposite notches cannot cross.
    function validCuts(cuts) {
        if (!Array.isArray(cuts) || cuts.length !== 4 || !cuts.every(pair =>
            Array.isArray(pair) && pair.length === 2 && pair.every(n => Number.isFinite(n) && n >= 0))) return false;
        const [nw, ne, se, sw] = cuts;
        return Math.max(nw[0],sw[0]) + Math.max(ne[0],se[0]) < 1 &&
            Math.max(nw[1],ne[1]) + Math.max(sw[1],se[1]) < 1;
    }
    function rectanglePoints([[a,b],[c,d],[e,f],[g,h]]) {
        return [[a,0],[1-c,0],[1-c,d],[1,d],[1,1-f],[1-e,1-f],
            [1-e,1],[g,1],[g,1-h],[0,1-h],[0,b],[a,b]];
    }
    function rectangleOutline(cuts, locked = false) {
        const points = rectanglePoints(cuts).map(([x,y]) => `${100*x},${100*y}`).join(' ');
        const polygon = (color, width) => `<polygon points="${points}" fill="transparent" stroke="${color}" stroke-width="${width}" vector-effect="non-scaling-stroke"/>`;
        return `<svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;overflow:visible">${polygon('white',5)}${polygon(locked ? '#0056b3' : '#d92323',2.5)}</svg>`;
    }
    function validPictureTarget(target) {
        const point = value => value && [value.x, value.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1);
        return Boolean(point(target) && (target.cuts === undefined || (target.type === 'rectangle' && validCuts(target.cuts))) && (target.type === undefined || target.type === 'arrow' || target.type === 'rectangle') &&
            ((target.width === undefined && target.height === undefined && target.type !== 'rectangle') ||
                (target.type !== 'arrow' && [target.width, target.height].every(n => Number.isFinite(n) && n > 0 && n <= 1))) &&
            (target.type !== 'arrow' || (point(target.tail) && (target.x !== target.tail.x || target.y !== target.tail.y))));
    }
    function copyPictureTarget(target) {
        return {x: target.x, y: target.y, ...(target.cuts ? {cuts: target.cuts.map(pair => pair.slice())} : {}), ...(target.width !== undefined ? {width: target.width, height: target.height} : {}), ...(target.type === 'rectangle' ? {type: 'rectangle'} : {}), ...(target.type === 'arrow' ? {type: 'arrow', tail: {x: target.tail.x, y: target.tail.y}} : {})};
    }
    // These renderers are also embedded in downloaded study apps and printable sheets.
    // Keep them self-contained so those files continue to work offline.
    function arrowMarkup(target, label = '') {
        if (target?.type !== 'arrow' || ![target.x, target.y, target.tail?.x, target.tail?.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return '';
        label = /^[A-J1-5]$/.test(label) ? label : 'A';
        const stroke = target.locked ? '#0056b3' : '#d92323';
        const ink = target.locked ? '#0056b3' : '#b42318';
        const id = 'picture-arrow-' + Math.random().toString(36).slice(2);
        const line = `x1="${target.tail.x * 100}%" y1="${target.tail.y * 100}%" x2="${target.x * 100}%" y2="${target.y * 100}%"`;
        return `<svg class="picture-arrow" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" role="img" aria-label="Arrow${label ? ' ' + label : ' pointing to marked location'}" style="position:absolute;inset:0;overflow:visible;pointer-events:none"><defs><marker id="${id}" markerWidth="16" markerHeight="16" refX="12" refY="8" orient="auto" markerUnits="userSpaceOnUse"><path d="M3 3 L12 8 L3 13" fill="none" stroke="white" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 3 L12 8 L3 13" fill="none" stroke="${stroke}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></marker></defs><line ${line} stroke="white" stroke-width="7" stroke-linecap="round"/><line ${line} stroke="${stroke}" stroke-width="3" stroke-linecap="round" marker-end="url(#${id})"/></svg>` +
            (label ? `<span class="arrow-label" aria-hidden="true" style="position:absolute;left:${target.tail.x * 100}%;top:${target.tail.y * 100}%;transform:translate(-50%,-50%);display:grid;place-items:center;width:24px;height:24px;border:2px solid ${stroke};border-radius:50%;background:white;color:${ink};font:700 16px/1 Arial,sans-serif;pointer-events:none">${label}</span>` : '');
    }
    function targetMarkup(target, label = '', className = 'study-picture-target') {
        if (![target?.x,target?.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return '';
        label = /^[A-J]$/.test(label) ? label : '';
        const ink = target.locked ? '#0056b3' : '#b42318';
        const cssClass = className === 'live-picture-target' ? className : 'study-picture-target';
        const letter = label && `<span aria-hidden="true" style="position:absolute;left:calc(100% + 5px);top:50%;transform:translateY(-50%);background:white;color:${ink};font:700 16px/1 Arial,sans-serif">${label}</span>`;
        const shaped = target.type === 'rectangle' && target.cuts && validCuts(target.cuts);
        return `<span class="${cssClass}" role="img" aria-label="${label ? 'Target '+label : 'Marked location'}" style="position:absolute;box-sizing:border-box;left:${target.x*100}%;top:${target.y*100}%;transform:translate(-50%,-50%);color:${ink};background:transparent;border:2px solid ${ink};border-radius:${target.type === 'rectangle' ? '0' : '50%'};box-shadow:0 0 0 1px white;font:900 22px/1 system-ui;display:grid;place-items:center;width:${target.width ? target.width*100+'%' : '26px'};height:${target.height ? target.height*100+'%' : '26px'};pointer-events:none;${shaped ? 'border:none;box-shadow:none' : ''}">${shaped ? rectangleOutline(target.cuts, target.locked) : ''}${letter}</span>`;
    }
    function fullSizePictureButton(picture) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'picture-new-tab';
        button.textContent = 'Open in new tab';
        button.setAttribute('aria-label', 'Open full-size picture in a new tab');
        button.addEventListener('click', event => {
            event.stopPropagation();
            const tab = window.open('about:blank', '_blank');
            if (!tab) {window.alert('Allow pop-ups to open the full-size picture.'); return;}
            tab.opener = null;
            const doc = tab.document;
            const viewport = doc.createElement('meta');
            viewport.name = 'viewport';
            viewport.content = 'width=device-width, initial-scale=1';
            doc.head.append(viewport);
            doc.title = picture.alt || 'Full-size card picture';
            const targets = pictureTargets(picture);
            // Leave a gutter only where a marker could extend past the image edge.
            const points = targets.flatMap(target => target.tail ? [target,target.tail] : [target]);
            const left = points.some(point => point.x < .1) ? 40 : 0;
            const right = points.some(point => point.x > .9) ? 52 : 0;
            doc.body.style.cssText = 'margin:0;padding:' + (targets.length ? 32 : 0) + 'px ' + right + 'px ' + (targets.length ? 32 : 0) + 'px ' + left + 'px';
            const frame = doc.createElement('div'), img = doc.createElement('img');
            frame.style.cssText = 'position:relative;width:100%;line-height:0';
            img.style.cssText = 'display:block;width:100%;height:auto';
            img.src = picture.src;
            img.alt = picture.alt || 'Card picture';
            frame.append(img);
            // Paint rings above arrows and their badges, including when markers overlap.
            const rings = doc.createElementNS('http://www.w3.org/2000/svg','svg');
            rings.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none';
            targets.forEach((target,i) => {
                const label = targets.length > 1 ? 'ABCDEFGHIJ'[i] : '';
                if (target.type === 'arrow') {
                    frame.insertAdjacentHTML('beforeend', arrowMarkup(target,label));
                    return;
                }
                if (target.width) {frame.insertAdjacentHTML('beforeend', targetMarkup(target, label)); return;}
                const x = target.x * 100 + '%', y = target.y * 100 + '%';
                const group = `<g class="study-picture-target" role="img" aria-label="${label ? 'Target '+label : 'Marked location'}">
                    <circle cx="${x}" cy="${y}" r="21" fill="none" stroke="white" stroke-width="14"/>
                    <circle cx="${x}" cy="${y}" r="21" fill="none" stroke="${target.locked ? '#0056b3' : '#c91f1f'}" stroke-width="8"/>
                    ${label ? `<text x="${x}" y="${y}" dx="33" dy="5" font-family="Arial,sans-serif" font-size="16" font-weight="bold" fill="${target.locked ? '#0056b3' : '#a71818'}" stroke="white" stroke-width="3" paint-order="stroke">${label}</text>` : ''}
                </g>`;
                rings.insertAdjacentHTML('beforeend',group);
            });
            frame.append(rings);
            doc.body.append(frame);
        });
        return button;
    }
    function drawPictureArrow(ctx, target, left, top, width, height, label = '', scale = 1) {
        label ||= 'A';
        const x = left + target.x * width, y = top + target.y * height;
        const tx = left + target.tail.x * width, ty = top + target.tail.y * height;
        const angle = Math.atan2(y - ty, x - tx), head = Math.min(12 * scale, Math.hypot(x - tx, y - ty) * .45);
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        for (const [color, lineWidth] of [['#fff', 7], ['#d92323', 3]]) {
            ctx.strokeStyle = color; ctx.lineWidth = lineWidth * scale;
            ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(x, y);
            ctx.moveTo(x - head * Math.cos(angle - .5), y - head * Math.sin(angle - .5));
            ctx.lineTo(x, y); ctx.lineTo(x - head * Math.cos(angle + .5), y - head * Math.sin(angle + .5)); ctx.stroke();
        }
        if (label) {
            ctx.beginPath(); ctx.arc(tx, ty, 12 * scale, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 2 * scale; ctx.stroke();
            ctx.fillStyle = '#b42318'; ctx.font = `bold ${16 * scale}px Arial`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'ltr'; ctx.fillText(label, tx, ty);
        }
        ctx.restore();
    }
    const PUBLISH_BYTES = 3500000;
    // In published sets, repeated picture sources point to the first card using them.
    // Targets, margins and alternative text always belong to the individual card.
    function compactPictures(deck) {
        const first = new Map();
        const cards = deck.cards.map((card, index) => {
            const src = card.picture?.src;
            if (!src) return card;
            if (!first.has(src)) {
                first.set(src, index);
                return card;
            }
            return {...card, picture: {...card.picture, src:first.get(src)}};
        });
        return {...deck, cards};
    }
    function normalizeDeck(input) {
        if (!input || input.format !== FORMAT || input.version !== 1 || !Array.isArray(input.cards)) {
            throw new Error('Choose a Penina Knowledge Builder draft.');
        }
        if (input.cards.length > 500) throw new Error('A set can contain up to 500 cards.');
        const ids = new Set(), sources = [];
        const cards = input.cards.map((card, i) => {
            if (!card || !text(card.question) || !text(card.answer)) throw new Error(`Card ${i + 1} needs a question and an answer.`);
            const id = text(card.id) || `card-${i + 1}`;
            if (ids.has(id)) throw new Error('This draft has duplicate card identifiers.');
            ids.add(id);
            let picture = null;
            if (card.picture) {
                const src = card.picture.src;
                const reused = Number.isInteger(src) && src >= 0 && src < i && sources[src];
                if (!reused && (typeof src !== 'string' || !/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(src))) {
                    throw new Error(`Card ${i + 1} has an unsupported picture. Use a PNG, JPEG, WebP, or GIF.`);
                }
                if (card.picture.targets !== undefined && (!Array.isArray(card.picture.targets) || card.picture.targets.length > 5)) {
                    throw new Error(`Card ${i + 1} can have up to 5 picture targets.`);
                }
                const targets = pictureTargets(card.picture).map(target => {
                    if (!validPictureTarget(target)) {
                        throw new Error(`Card ${i + 1} has an invalid picture target.`);
                    }
                    return copyPictureTarget(target);
                });
                if (!reused) sources[i] = src;
                picture = {src: reused || src, alt: text(card.picture.alt), target: targets[0] || null,
                    ...(card.picture.hasMarkerMargin === true ? {hasMarkerMargin: true} : {}),
                    ...(targets.length > 1 ? {targets} : {})};
                if (card.picture.answerTargets !== undefined) {
                    const answer = card.picture.answerTargets;
                    if (!Array.isArray(answer) || answer.length > 5 || !answer.every(validPictureTarget)) {
                        throw new Error(`Card ${i + 1} has invalid answer picture targets.`);
                    }
                    picture.answerTargets = answer.map(copyPictureTarget);
                    picture.answerOverlay = card.picture.answerOverlay === true;
                    upgradeAnswerMarkers(picture);
                }
            }
            const distractors = {};
            for (const language of ['english', 'hebrew']) {
                const values = card.distractors?.[language];
                if (values !== undefined) {
                    if (!Array.isArray(values) || (values.length < 1 || values.length > 5) || values.some(value => typeof value !== 'string' || value.length > 500)) throw new Error(`Card ${i + 1} has invalid distractors.`);
                    distractors[language] = distractorSlots(card.answer, values.map(text));
                }
            }
            const textFormatting = {};
            for (const field of ['question','answer','additionalInformation']) {
                const normalize = field === 'question' ? questionTextFormat : normalizeTextFormat;
                const format = normalize(text(card[field]), card.textFormatting?.[field]);
                if (format) textFormatting[field] = format;
            }
            return {...(Object.keys(textFormatting).length ? {textFormatting} : {}), id, question: text(card.question), answer: text(card.answer), additionalInformation: text(card.additionalInformation), picture, distractors};
        });
        return {format: FORMAT, version: 1, title: text(input.title) || 'Untitled knowledge set', cards};
    }
    function printSheets(cards, count = 4) {
        if (![1, 2, 4].includes(count)) throw new Error('Choose 1, 2, or 4 cards per page.');
        const pages = [];
        for (let start = 0; start < cards.length; start += count) {
            const front = Array.from({length: count}, (_, i) => cards[start + i] || null);
            // Two-column backs mirror left/right: short-edge landscape or long-edge portrait duplex.
            const back = count === 4 ? [front[1], front[0], front[3], front[2]] : [...front];
            pages.push({side: 'front', cards: front}, {side: 'back', cards: back});
        }
        return pages;
    }
    return {questionAutoDirection, normalizeTextFormat, formattedTextHTML, hebrewPhraseRanges, protectHebrew, fitCardLines, FORMAT, PUBLISH_BYTES, compactPictures, normalizeDeck, hasInformation, printSheets, choiceKey, validChoices, practiceCards, binaryDistractor, distractorSlots, planDistractors, answerLanguage, matchesAnswerWording, matchesDistractorLanguage, pictureForSide, pictureTargets, upgradeAnswerMarkers, validPictureTarget, copyPictureTarget, validCuts, rectanglePoints, rectangleOutline, arrowMarkup, targetMarkup, fullSizePictureButton, drawPictureArrow};
});
