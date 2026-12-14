/* Teacher practice/share tools and the student practice view. */
(() => {
    'use strict';
    const {compactPictures, PUBLISH_BYTES, validChoices, practiceCards, choiceKey, binaryDistractor, distractorSlots, planDistractors, formattedTextHTML, fitCardLines, pictureTargets, rectanglePoints, drawPictureArrow} = window.PeninaKnowledgeCards;
    const byId = id => document.getElementById(id);
    const make = (tag, className, text) => {
        const node = document.createElement(tag); if (className) node.className = className;
        if (text !== undefined) node.textContent = text; return node;
    };
    const safePageUrl = url => typeof url === 'string' && /^\/(?!\/)/.test(url) ? url : null;
    const copy = value => JSON.parse(JSON.stringify(value));
    async function reducePictures(body) {
        const size = () => new Blob([JSON.stringify(body)]).size;
        let bytes = size();
        if (bytes <= PUBLISH_BYTES) return;
        const pictures = body.deck.cards.map(card => card.picture)
            .filter(pic => typeof pic?.src === 'string' && !pic.src.startsWith('data:image/gif'))
            .map(pic => ({pic, original:pic.src}));
        // Work from the originals on every pass. Stop as soon as the full request fits.
        for (const [edge, quality] of [[2000,.9], [1500,.82], [1200,.72], [900,.65], [640,.6]]) {
            pictures.sort((a,b) => b.pic.src.length - a.pic.src.length);
            for (const {pic, original} of pictures) {
                if (bytes <= PUBLISH_BYTES) break;
                const image = new Image();
                image.src = original;
                try {await image.decode();} catch {continue;}
                const scale = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
                canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = 'white';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
                const src = canvas.toDataURL('image/jpeg', quality);
                canvas.width = canvas.height = 0;
                if (src.startsWith('data:image/jpeg;base64,') && src.length < pic.src.length) {
                    // Base64 is ASCII, so the difference in lengths is exact in bytes.
                    bytes -= pic.src.length - src.length;
                    pic.src = src;
                }
            }
            if (bytes <= PUBLISH_BYTES && size() <= PUBLISH_BYTES) return;
        }
        throw Error(`After optimization this set is still ${(size()/1000000).toFixed(2)} MB. The limit is ${PUBLISH_BYTES/1000000} MB. Try smaller pictures or split the set. Your full draft is unchanged.`);
    }
    async function request(url, body, signal) {
        const response = await fetch(url, {method: body ? 'POST' : 'GET', cache: 'no-store', credentials: 'same-origin',
            ...(body ? {headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {}), signal});
        let data;
        try {data = await response.json();} catch (error) {
            if (error.name === 'AbortError') throw error;
            const code = response.status;
            let message = `Penina returned an unreadable response (HTTP ${code}).`;
            if ([408, 504, 524].includes(code)) message = `The server timed out (HTTP ${code}).`;
            else if ([502, 503].includes(code)) message = `The server is temporarily unavailable (HTTP ${code}).`;
            else if (code === 401 || code === 403 || response.redirected) message = `Check your sign-in on Penina Home (HTTP ${code}).`;
            throw Object.assign(Error(message), {retryableGateway: [408, 502, 503, 504, 524].includes(code)});
        }
        if (!response.ok) throw Error(data?.error || `The request could not be completed (HTTP ${response.status}).`);
        return data;
    }
    async function ownedPages(signal) {
        const data = await request('/api/vocabulary-pages', undefined, signal);
        return data.pages.filter(page => safePageUrl(page.url)).sort((a,b) => a.name.localeCompare(b.name));
    }
    function mountPublishedPicker(openSet) {
        const dialog = byId('published-picker'), source = byId('published-source'), list = byId('published-sets');
        const note = byId('published-picker-status'), retry = byId('retry-published');
        let pending;
        async function load(message, action) {
            pending?.abort();
            pending = new AbortController();
            const {signal} = pending;
            note.textContent = message; note.classList.remove('error');
            source.disabled = true; list.inert = true; retry.hidden = true;
            try {
                await action(signal);
            } catch (error) {
                if (signal.aborted) return;
                note.textContent = error.message; note.classList.add('error');
                retry.hidden = false;
                retry.onclick = () => source.value ? loadSets() : loadPages();
            } finally {
                if (!signal.aborted) {source.disabled = source.options.length < 2; list.inert = false;}
            }
        }
        function openPublished(grade, set) {
            load('Opening the set…', async signal => {
                const {deck} = await request('/api/flashcard-sets', {kind:'knowledge', action:'open-published', grade, pathname:set.pathname}, signal);
                signal.throwIfAborted();
                if (!dialog.open) return;
                if (await openSet(deck)) dialog.close();
                else note.textContent = 'Choose a set to open.';
            });
        }
        async function showSets(signal) {
            const grade = source.value;
            list.replaceChildren();
            if (!grade) {note.textContent = ''; return;}
            note.textContent = 'Loading published sets…';
            const {sets} = await request('/api/flashcard-sets', {kind:'knowledge', action:'list-published', grade}, signal);
            signal.throwIfAborted();
            for (const set of sets) {
                const item = make('li'), button = make('button');
                button.type = 'button';
                const title = make('span', '', set.title); title.dir = 'auto';
                const date = new Date(set.publishedAt);
                const details = [`${set.cardCount} ${set.cardCount === 1 ? 'card' : 'cards'}`];
                if (Number.isFinite(date.getTime())) details.push(date.toLocaleString());
                button.append(title, make('small', '', details.join(' · ')));
                button.onclick = () => openPublished(grade, set);
                item.append(button); list.append(item);
            }
            note.textContent = sets.length ? 'Choose a set to open.' : 'This page has no published Knowledge Builder sets.';
        }
        function loadSets() {return load('Loading published sets…', showSets);}
        function loadPages() {
            source.replaceChildren(new Option('Choose a class page', '')); list.replaceChildren();
            return load('Loading your class pages…', async signal => {
                const pages = await ownedPages(signal);
                signal.throwIfAborted();
                source.append(...pages.map(page => new Option(page.name, page.id)));
                if (pages.length === 1) {source.value = pages[0].id; await showSets(signal);}
                else note.textContent = pages.length ? '' : 'Your account has no class pages yet.';
            });
        }
        byId('open-published').onclick = () => {dialog.showModal(); loadPages();};
        byId('close-published').onclick = () => dialog.close();
        dialog.addEventListener('close', () => {if (!dialog.open) pending?.abort();});
        source.onchange = loadSets;
    }
    function mount({getDeck, changed, setStage, renderQuestion, studentMode, openPublishedDeck}) {
        let mode = 'english', rows = [], sourceKey = '', dirty = false, busy = false, controller, generation = 0;
        const choiceBank = mode => mode === 'mixed' ? 'english' : mode;
        let pages = [], loadingPages = false, pagesLoaded = false, publishing = false;
        let quiz = [], quizIndex = 0, score = 0, answered = false;
        const status = (id, text, error = false) => {
            const targets = id === 'practice-status' ? [id, 'practice-review-status'] : [id];
            for (const target of targets) {byId(target).textContent = text; byId(target).classList.toggle('error', error);}
        };
        const signature = () => JSON.stringify(getDeck().cards.map(card => [
            card.id, card.question, card.textFormatting?.question, card.answer, card.textFormatting?.answer, card.distractors,
        ]));
        function resetRows() {
            rows = getDeck().cards.map(card => ({
                id: card.id, question: card.question, questionFormatting: card.textFormatting?.question,
                answer: card.answer, answerFormatting: card.textFormatting?.answer,
                answers: distractorSlots(card.answer, card.distractors?.[choiceBank(mode)]),
            }));
            sourceKey = signature(); dirty = false;
        }
        function refreshPractice() {
            byId('practice-rows').setAttribute('aria-busy', busy);
            byId('practice-editor').querySelectorAll('input, textarea, button, select').forEach(node => {node.disabled = busy;});
            byId('practice-rows').querySelectorAll('.rich-text-editor').forEach(node => {node.inert = busy;});
            byId('practice-cancel').disabled = false;
            byId('practice-cancel').hidden = !dirty && !busy;
            byId('preview-practice').disabled = !practiceCards(getDeck(), choiceBank(mode)).length || busy;
            byId('practice-language').value = mode;
            byId('mixed-language-help').hidden = mode !== 'mixed';
        }
        function fitPractice(stage) {
            if (stage === 'quiz') fitCardLines(byId('quiz-stage').querySelectorAll('#quiz-prompt .card-text, #quiz-options button'));
            else fitCardLines(byId('practice-rows').querySelectorAll('.card-text, .rich-text-editor, textarea'), 14);
        }
        byId('practice-rows').addEventListener('input', event => {
            if (event.target.matches('textarea, .rich-text-editor')) fitCardLines([event.target], 14);
        });
        function renderChoices(row, i) {
            const choices = make('div', 'distractor-choices');
            row.answers.forEach((value, slot) => {
                const cell = make('div');
                const label = make('label', '', `Incorrect answer ${slot + 1}`);
                const input = make('textarea'); input.rows = 2; input.dir = 'auto'; input.maxLength = 500; input.value = value;
                input.id = `distractor-${i}-${slot}`; input.disabled = busy; label.htmlFor = input.id;
                input.addEventListener('input', () => {row.answers[slot] = input.value; dirty = true; refreshPractice();});
                const regenerate = make('label', 'regenerate-choice');
                const checkbox = make('input'); checkbox.type = 'checkbox'; checkbox.disabled = busy; checkbox.dataset.row = i; checkbox.dataset.slot = slot;
                regenerate.append(checkbox, document.createTextNode('Regenerate this answer'));
                cell.append(label, input, regenerate); choices.append(cell);
            });
            return choices;
        }
        function renderRows() {
            byId('practice-rows').replaceChildren(...rows.map((row, i) => {
                const section = make('section', 'distractor-card');
                const title = make('h3');
                const question = make('span', 'card-text');
                question.dir = 'auto';
                question.innerHTML = formattedTextHTML(row.question, row.questionFormatting);
                title.append(make('span', '', `${i + 1}.`), question);
                section.append(title);
                const answerLabel = make('label', '', 'Correct answer');
                const answer = make('div', 'rich-text-editor');
                answer.id = `correct-${i}`; answer.dir = 'auto'; answer.contentEditable = 'true';
                answerLabel.id = `${answer.id}-label`; answerLabel.onclick = () => answer.focus();
                answer.setAttribute('role', 'textbox'); answer.setAttribute('aria-multiline', 'true');
                answer.setAttribute('aria-labelledby', answerLabel.id);
                const field = window.PeninaRichText.mountTextField(answer);
                field.set(row.answer, row.answerFormatting);
                answer.addEventListener('input', () => {
                    const {text, format} = field.get();
                    if (text.length > Math.max(2000, row.answer.length)) {
                        field.set(row.answer, row.answerFormatting);
                        status('practice-status', 'Correct answers on this page are limited to 2,000 characters.', true);
                        return;
                    }
                    row.answer = text; row.answerFormatting = format;
                    dirty = true; refreshPractice();
                });
                let previousAnswer = row.answer;
                answer.addEventListener('blur', () => {
                    // A revised binary answer may need a different opposite or a full set of choices.
                    const oldOpposite = binaryDistractor(previousAnswer, mode);
                    const opposite = binaryDistractor(row.answer, mode);
                    previousAnswer = row.answer;
                    if (choiceKey(oldOpposite) === choiceKey(opposite)) return;
                    const existing = opposite && row.answers.find(value => choiceKey(value) === choiceKey(opposite));
                    row.answers = existing ? [existing] : distractorSlots(row.answer);
                    section.lastElementChild.replaceWith(renderChoices(row, i));
                    fitCardLines(section.lastElementChild.querySelectorAll('textarea'), 14);
                });
                section.append(answerLabel, answer, renderChoices(row, i)); return section;
            }));
            fitPractice('practice');
            refreshPractice();
        }
        function enterPractice() {
            if (busy || dirty || sourceKey === signature()) {fitPractice('practice'); return;}
            resetRows();
            renderRows();
            status('practice-status', '');
        }
        function saveAnswers() {
            if (busy) {status('practice-status', 'Wait for generation to finish, or discard the pending changes.', true); return false;}
            if (!dirty) return true;
            if (sourceKey !== signature()) {
                status('practice-status', 'The cards have changed. Discard these practice edits to load the updated cards.', true);
                return false;
            }
            const savedChoices = rows.map(row => distractorSlots(row.answer, row.answers).map(value => value.trim()));
            for (const [i, row] of rows.entries()) {
                if (!row.answer.trim()) {status('practice-status', 'Enter a correct answer for every question.', true); return false;}
                if (savedChoices[i].some(Boolean) && !validChoices(row.answer, savedChoices[i])) {
                    status('practice-status', 'Fill each incorrect-answer cell with a different answer. None may match its correct answer. Leave every cell empty to skip a question.', true); return false;
                }
            }
            rows.forEach((row, i) => {
                const card = getDeck().cards.find(value => value.id === row.id);
                if (card.answer !== row.answer.trim()) card.distractors = {};
                if (row.answerFormatting) {
                    card.textFormatting ||= {};
                    card.textFormatting.answer = row.answerFormatting;
                } else if (card.textFormatting) delete card.textFormatting.answer;
                card.answer = row.answer.trim(); card.distractors ||= {};
                card.distractors[choiceBank(mode)] = savedChoices[i];
            });
            const normalized = rows.some((row, i) => row.answer !== row.answer.trim()
                || row.answers.length !== savedChoices[i].length
                || row.answers.some((answer, slot) => answer !== savedChoices[i][slot]));
            if (normalized) {resetRows(); renderRows();}
            else {dirty = false; sourceKey = signature(); refreshPractice();}
            changed();
            status('practice-status', 'Answers saved. You can preview practice or continue to Share.'); return true;
        }
        async function generate(selected) {
            if (busy) return;
            const language = choiceBank(mode);
            const useTeacherHebrew = mode === 'mixed';
            const selectedSlots = [...byId('practice-rows').querySelectorAll('input:checked')];
            const pending = rows.map((row, i) => ({id: i, term: row.question, definition: row.answer,
                answers: [...row.answers], slots: row.answers.map((_, slot) => slot).filter(slot => selected
                    ? selectedSlots.some(input => +input.dataset.row === i && +input.dataset.slot === slot)
                    : !row.answers[slot].trim())})).filter(row => row.slots.length);
            if (!pending.length) {status('practice-status', selected ? 'Check the answers you want to regenerate.' : 'All cells are filled. Select answers to regenerate, or edit them directly.'); return;}
            const {paired, aiRows: requests} = planDistractors(pending, mode);
            if (!requests.length && !paired.some(row => row.cells.length)) {
                status('practice-status', 'These questions already have distractors. You can edit or clear extra choices, then save.'); return;
            }
            if (requests.some(row => !row.definition.trim() || row.definition.length > 2000 || row.term.length > 4000)) {
                status('practice-status', 'Generation supports questions up to 4,000 characters and correct answers up to 2,000 characters. You can enter distractors manually for longer cards.', true); return;
            }
            busy = true; controller = new AbortController(); const run = ++generation; refreshPractice();
            let completed = 0;
            const failed = [];
            const numbers = batch => batch.map(row => row.id + 1).join(', ');
            function applyChoices(result) {
                const fields = [];
                for (const {id, cells} of result) {
                    if (!cells.length) continue;
                    const row = rows[id];
                    for (const {slot, answer} of cells) row.answers[slot] = answer.trim();
                    row.answers = distractorSlots(row.answer, row.answers);
                    const section = byId('practice-rows').children[id];
                    section.lastElementChild.replaceWith(renderChoices(row, id));
                    fields.push(...section.lastElementChild.querySelectorAll('textarea'));
                    dirty = true;
                    completed++;
                }
                fitCardLines(fields, 14);
            }
            async function generateBatch(batch, retry = false) {
                if (run !== generation) return;
                status('practice-status', `${retry ? 'Retrying' : 'Generating distractors for'} questions ${numbers(batch)}… (${completed} of ${pending.length} ready)`);
                const timer = setTimeout(() => controller.abort(), 100000);
                let retryRows;
                try {
                    const data = await request('/api/flashcard-sets', {kind: 'knowledge', action: 'generate-distractors',
                        language, useTeacherHebrew, rows: batch, allowPartial: true}, controller.signal);
                    if (run !== generation) return;
                    if (!Array.isArray(data?.rows)) throw Error('Penina returned no distractor results. Please try again.');
                    const ids = data.failedIds ?? [];
                    if (!Array.isArray(ids) || ids.some(id => !batch.some(row => row.id === id))) throw Error('Penina returned unexpected question numbers.');
                    retryRows = batch.filter(row => ids.includes(row.id));
                    const accepted = batch.filter(row => !ids.includes(row.id));
                    window.PeninaPracticeExercises.mergeGeneration(accepted, accepted, data.rows, language,
                        (choice, correct) => window.PeninaKnowledgeCards.matchesDistractorLanguage(choice, correct, mode));
                    applyChoices(data.rows);
                } catch (error) {
                    if (run !== generation) return;
                    if (retry || !error.retryableGateway) throw error;
                    retryRows = batch;
                } finally {clearTimeout(timer);}
                if (retry) {failed.push(...retryRows); return;}
                // Retry only unfinished questions, with at most two per request.
                for (let i = 0; i < retryRows.length; i += 2) await generateBatch(retryRows.slice(i, i + 2), true);
            }
            try {
                applyChoices(paired);
                for (let i = 0; i < requests.length && run === generation; i += 4) await generateBatch(requests.slice(i, i + 4));
                if (run !== generation) return;
                if (failed.length) {
                    status('practice-status', `Review questions ${numbers(failed)}. Their suggestions still did not match after retrying. You can enter those choices manually. ${completed} of ${pending.length} questions ready.`, true);
                } else {
                    status('practice-status', 'Distractors generated. Review them, make any edits, then Save Answers.');
                }
            } catch (error) {
                if (run !== generation) return;
                const reason = error.name === 'AbortError' ? 'Generation timed out.' : error.message;
                const progress = completed ? ` Choices for ${completed} of ${pending.length} questions are ready to review.` : '';
                status('practice-status', reason + progress, true);
            } finally {if (run === generation) {busy = false; refreshPractice();}}
        }
        byId('generate-distractors').onclick = () => generate(false);
        byId('regenerate-selected').onclick = () => generate(true);
        byId('save-answers').onclick = saveAnswers;
        byId('practice-language').onchange = event => {
            const next = event.target.value;
            const switchBank = choiceBank(next) !== choiceBank(mode);
            if (busy || (switchBank && !saveAnswers())) {event.target.value = mode; return;}
            mode = next;
            if (switchBank) {resetRows(); renderRows();} else {refreshPractice();}
            status('practice-status', 'Use Generate Distractors to fill empty cells, or select answers to regenerate.');
        };
        byId('practice-cancel').onclick = () => {generation++; controller?.abort(); busy = false; resetRows(); renderRows(); status('practice-status', 'Unsaved changes discarded.');};
        byId('preview-practice').onclick = () => {if (saveAnswers()) {byId('quiz-language').value = choiceBank(mode); setStage('quiz');}};
        byId('continue-share').onclick = () => setStage('share');

        function updatePageLinks() {
            const select = byId('publish-card-grade');
            const page = pages.find(value => value.id === select.value);
            const url = safePageUrl(page?.url);
            byId('selected-page-link').hidden = !url;
            byId('selected-page-link').href = url || '#';
            byId('selected-page-link').textContent = page ? `Open ${page.name} ↗` : '';
            select.disabled = publishing || loadingPages || !pages.length;
            byId('publish-knowledge').disabled = !page || publishing || loadingPages;
        }
        if (!studentMode) mountPublishedPicker(async deck => {
            if (!await openPublishedDeck(deck)) return false;
            byId('publish-card-grade').value = '';
            pagesLoaded = false;
            updatePageLinks();
            return true;
        });
        async function loadPages() {
            if (studentMode || loadingPages) return;
            loadingPages = true; updatePageLinks(); byId('retry-pages').hidden = true;
            status('pages-status', 'Loading your class pages…');
            try {
                pages = await ownedPages();
                const selected = byId('publish-card-grade').value;
                byId('publish-card-grade').replaceChildren(new Option('Choose a class page', ''), ...pages.map(page => new Option(page.name, page.id)));
                if (pages.some(page => page.id === selected)) byId('publish-card-grade').value = selected;
                else if (pages.length === 1) byId('publish-card-grade').value = pages[0].id;
                byId('published-page-links').replaceChildren(...pages.map(page => {
                    const link = make('a', '', page.name); link.href = page.url; link.target = '_blank'; link.rel = 'noopener'; return link;
                }));
                pagesLoaded = true; status('pages-status', pages.length ? '' : 'No class pages yet. Use Add webpage to create one.');
            } catch (error) {pages = []; byId('publish-card-grade').replaceChildren(); status('pages-status', error.message, true); byId('retry-pages').hidden = false;}
            finally {loadingPages = false; updatePageLinks();}
        }
        byId('retry-pages').onclick = loadPages;
        byId('publish-card-grade').onchange = () => {status('publish-status', ''); updatePageLinks();};
        byId('add-webpage-form').onsubmit = async event => {
            event.preventDefault(); const button = byId('create-webpage'); button.disabled = true;
            try {
                const result = await request('/api/vocabulary-pages', {name: byId('new-page-name').value.trim()});
                await loadPages(); byId('publish-card-grade').value = result.page.id; status('publish-status', ''); updatePageLinks();
                byId('add-webpage-form').reset(); byId('add-webpage').open = false;
                status('pages-status', `“${result.page.name}” was created and selected.`);
            } catch (error) {status('pages-status', error.message, true);} finally {button.disabled = false;}
        };
        byId('publish-knowledge').onclick = async () => {
            if (publishing) return;
            const deck = structuredClone(compactPictures(getDeck()));
            if (!deck.title.trim()) {status('publish-status', 'Enter a set title in Add & Edit Cards before publishing.', true); return;}
            const page = pages.find(page => page.id === byId('publish-card-grade').value);
            if (!page) return;
            publishing = true; updatePageLinks();
            try {
                const body = {kind: 'knowledge', action: 'publish', grade: page.id, deck};
                status('publish-status', 'Optimizing pictures for publishing…');
                await reducePictures(body);
                status('publish-status', 'Publishing flashcards, the knowledge sheet, and saved practice activities…');
                const data = await request('/api/flashcard-sets', body);
                status('publish-status', `“${deck.title}” was published to “${page.name}”. `);
                if (safePageUrl(data.page?.url)) {const link = make('a', '', 'Open the class webpage →'); link.href = data.page.url; link.target = '_blank'; link.rel = 'noopener'; byId('publish-status').append(link);}
            } catch (error) {status('publish-status', error.message, true);} finally {publishing = false; updatePageLinks();}
        };
        async function spreadsheet() {
            const button = byId('download-spreadsheet'); button.disabled = true;
            try {
                await window.PeninaKnowledgeSpreadsheet.loadExcel();
                const deck = getDeck(), workbook = new window.ExcelJS.Workbook();
                const sheet = workbook.addWorksheet('Knowledge Cards');
                const headers = ['Question','Answer','Additional Information','Picture','Picture Description',...['A','B','C','D','E'].flatMap(label => [`Target ${label} X (%)`, `Target ${label} Y (%)`]), ...['English','Hebrew'].flatMap(lang => [1,2,3,4,5].map(n => `${lang} Distractor ${n}`)), ...['A','B','C','D','E'].flatMap(label => [`Marker ${label} Type`, `Arrow ${label} Tail X (%)`, `Arrow ${label} Tail Y (%)`]), ...['A','B','C','D','E'].flatMap(label => [`Marker ${label} Width (%)`, `Marker ${label} Height (%)`])];
                sheet.columns = headers.map((header, i) => ({header, width: i < 3 ? 42 : i === 3 ? 24 : 25}));
                sheet.getRow(1).font = {bold:true,color:{argb:'FFFFFFFF'}}; sheet.getRow(1).fill = {type:'pattern',pattern:'solid',fgColor:{argb:'FF0056B3'}};
                for (const card of deck.cards) {
                    const row = sheet.addRow([card.question,card.answer,card.additionalInformation,'',card.picture?.alt || '',
                        ...Array.from({length:5}, (_, i) => {const target=pictureTargets(card.picture)[i]; return target ? [Math.round(target.x * 10000) / 100, Math.round(target.y * 10000) / 100] : ['', ''];}).flat(),
                        ...['english','hebrew'].flatMap(language => Array.from({length:5}, (_, i) => card.distractors?.[language]?.[i] || '')),
                        ...Array.from({length:5}, (_, i) => {const target=pictureTargets(card.picture)[i]; return target ? [target.type === 'arrow' ? 'Arrow' : target.type === 'rectangle' ? 'Rectangle' : 'Target', ...(target.type === 'arrow' ? [Math.round(target.tail.x * 10000) / 100, Math.round(target.tail.y * 10000) / 100] : ['', ''])] : ['', '', ''];}).flat(),
                        ...Array.from({length:5}, (_, i) => {const target=pictureTargets(card.picture)[i]; return target?.width ? [target.width*100, target.height*100] : ['', ''];}).flat()]);
                    row.alignment = {vertical:'top',wrapText:true}; row.height = card.picture ? 120 : 75;
                    ['question','answer','additionalInformation'].forEach((field, index) => {
                        const format = window.PeninaKnowledgeCards.normalizeTextFormat(card[field],card.textFormatting?.[field]);
                        if (!format) return;
                        const cell = row.getCell(index + 1), first = format.paragraphs[0];
                        cell.value = {richText:format.paragraphs.flatMap((paragraph,i) => [...(i ? [{text:'\n'}] : []), ...paragraph.runs.map(run => ({text:run.text,font:{bold:run.bold}}))])};
                        cell.alignment = {vertical:'top',wrapText:true,...(first.align !== 'start' ? {horizontal:first.align} : {}),...(first.direction !== 'auto' ? {readingOrder:first.direction} : {})};
                    });
                    if (card.picture) {
                        const image = new Image(); image.src = card.picture.src; await image.decode();
                        const canvas = document.createElement('canvas'); const ratio = Math.min(600 / image.naturalWidth, 400 / image.naturalHeight, 1);
                        const width = Math.max(1,Math.round(image.naturalWidth * ratio)), height = Math.max(1,Math.round(image.naturalHeight * ratio));
                        const targets = pictureTargets(card.picture);
                        const gutter = targets.length ? 40 : 0, top = targets.length ? 20 : 0;
                        canvas.width = width + 2*gutter; canvas.height = height + 2*top;
                        const ctx = canvas.getContext('2d'); ctx.drawImage(image,gutter,top,width,height);
                        targets.forEach((target, i) => {
                            if(target.type==='arrow'){drawPictureArrow(ctx,target,gutter,top,width,height,targets.length>1?'ABCDE'[i]:'');return;}
                            const x=gutter+target.x*width,y=top+target.y*height;
                            const rx=target.width ? target.width*width/2 : 12, ry=target.height ? target.height*height/2 : 12;
                            ctx.beginPath();
                            if (target.cuts) {
                                for (const [u,v] of rectanglePoints(target.cuts)) ctx.lineTo(x-rx+2*rx*u,y-ry+2*ry*v);
                                ctx.closePath();
                            } else if (target.type === 'rectangle') ctx.rect(x-rx,y-ry,rx*2,ry*2);
                            else ctx.ellipse(x,y,rx,ry,0,0,Math.PI*2);
                            ctx.strokeStyle='#d92323';ctx.lineWidth=3;ctx.stroke();
                            if(targets.length>1){ctx.fillStyle='#b42318';ctx.font='bold 12px Arial';ctx.textAlign='left';ctx.textBaseline='middle';ctx.fillText('ABCDE'[i],x+rx+7,y);}
                        });
                        const id = workbook.addImage({base64:canvas.toDataURL('image/png'),extension:'png'});
                        const scale = Math.min(155/canvas.width,145/canvas.height);
                        sheet.addImage(id,{tl:{col:3,row:row.number-1},ext:{width:canvas.width*scale,height:canvas.height*scale}});
                    }
                }
                sheet.views = [{state:'frozen',ySplit:1}]; sheet.autoFilter = {from:{row:1,column:1},to:{row:1,column:headers.length}};
                const buffer = await workbook.xlsx.writeBuffer();
                const url = URL.createObjectURL(new Blob([buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
                const link=make('a');link.href=url;link.download=`${(deck.title || 'Knowledge Cards').replace(/[\\/:*?"<>|]/g,'').slice(0,80)}.xlsx`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
                status('share-status','Spreadsheet downloaded, including pictures and saved distractors.');
            } catch(error) {status('share-status',error.message,true);} finally {button.disabled=false;}
        }
        byId('download-spreadsheet').onclick = spreadsheet;

        function renderQuiz() {
            byId('quiz-prompt').replaceChildren(); byId('quiz-options').replaceChildren(); byId('quiz-information').hidden = true;
            byId('quiz-next').hidden = true; answered = false;
            if (!quiz.length) {status('quiz-status','This language does not yet have questions with saved distractors.');return;}
            if (quizIndex >= quiz.length) {
                status('quiz-status',`Practice complete — ${score} of ${quiz.length} correct.`); byId('quiz-next').hidden=false;byId('quiz-next').textContent='Try Again';return;
            }
            const card = quiz[quizIndex];
            status('quiz-status',`Question ${quizIndex + 1} of ${quiz.length} · ${score} correct`);
            byId('quiz-prompt').append(renderQuestion(card));
            const choices = [card.answer,...card.distractors[byId('quiz-language').value]];
            for(let i=choices.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[choices[i],choices[j]]=[choices[j],choices[i]];}
            choices.forEach(value => {
                const button = make('button','',value);button.type='button';button.dir='auto';
                button.onclick=()=>{
                    if(answered)return;answered=true;const correct=value===card.answer;if(correct)score++;
                    byId('quiz-options').querySelectorAll('button').forEach(option=>{option.disabled=true;option.classList.toggle('correct-choice',option.textContent===card.answer);});
                    status('quiz-status',correct?'Correct!':`The correct answer is: ${card.answer}`);
                    byId('quiz-information').hidden=!card.additionalInformation.trim();byId('quiz-information-text').innerHTML=window.PeninaKnowledgeCards.formattedTextHTML(card.additionalInformation,card.textFormatting?.additionalInformation);
                    byId('quiz-next').textContent=quizIndex===quiz.length-1?'See Results':'Next Question';byId('quiz-next').hidden=false;
                }; byId('quiz-options').append(button);
            });
            fitPractice('quiz');
        }
        function startQuiz() {quiz=practiceCards(getDeck(),byId('quiz-language').value);quizIndex=0;score=0;renderQuiz();}
        byId('quiz-language').onchange=startQuiz;
        byId('quiz-next').onclick=()=>{if(quizIndex>=quiz.length)startQuiz();else{quizIndex++;renderQuiz();}};
        return {
            fitPractice,
            enter(stage) {
                if(stage==='practice')enterPractice();
                if(stage==='share' && !pagesLoaded)loadPages();
                if(stage==='quiz')startQuiz();
            },
            leave(stage) {return stage !== 'practice' || saveAnswers();},
            reset() {generation++;controller?.abort();busy=false;dirty=false;sourceKey='';rows=[];renderRows();for(const id of ['practice-status','share-status','publish-status'])status(id,'');},
            hasPractice() {return ['english','hebrew'].some(lang=>practiceCards(getDeck(),lang).length);}
        };
    }
    window.PeninaKnowledgeWorkflow = {mount};
})();
