/* Flashcard authoring, review, and printable layouts. */
(() => {
    'use strict';
    const {FORMAT, normalizeDeck, hasInformation, printSheets, pictureForSide, pictureTargets, upgradeAnswerMarkers, validPictureTarget, rectangleOutline, arrowMarkup} = window.PeninaKnowledgeCards;
    const byId = id => document.getElementById(id);
    const {formattedTextHTML, fitCardLines} = window.PeninaKnowledgeCards;
    const editors = Object.fromEntries(['question','answer','additionalInformation'].map(field =>
        [field, window.PeninaRichText.mountEditor(byId(field === 'additionalInformation' ? 'additional-information' : field))]));
    const readText = () => Object.fromEntries(Object.entries(editors).map(([field, editor]) => [field, editor.get()]));
    function setText(source = {}) {
        for (const [field, editor] of Object.entries(editors)) editor.set(source[field] || '', source.textFormatting?.[field]);
        fitCardLines([byId('question'), byId('answer')], 14);
    }
    const embedded = byId('peninaKnowledgeData');
    const studentMode = Boolean(embedded);
    let workflow;
    let deck = {format: FORMAT, version: 1, title: '', cards: []};
    let editingId = null, picture = null, dirty = false, stage = 'edit';
    let order = [], index = 0, reviewCardId = null, showingAnswer = false, ratings = {};
    let db = null, saveTimer, uploadVersion = 0, uploading = false, pictureDisplayWidth = 0, pictureAspectRatio = 1, pictureTrigger = null, pictureZoomStep = 0;
    const pictureZoomSteps = [1.5, 2, 3];
    const app = document.querySelector('.app');
    const make = (tag, className, value) => {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (value !== undefined) element.textContent = value;
        return element;
    };
    function message(value, error = false) {
        byId('editor-message').textContent = value;
        byId('editor-message').classList.toggle('error', error);
    }
    function storageMessage(value, error = false) {
        byId('save-status').textContent = value;
        byId('save-status').classList.toggle('error', error);
    }
    function editorSnapshot() {
        const fields = readText();
        return {editingId, ...Object.fromEntries(Object.entries(fields).map(([field, value]) => [field, value.text])),
            textFormatting: Object.fromEntries(Object.entries(fields).filter(([,value]) => value.format).map(([field,value]) => [field,value.format])),
            picture: picture ? {...picture, alt: byId('picture-alt').value} : null, dirty};
    }
    const resumeDraft = byId('resume-draft');
    function dismissResume() {
        resumeDraft.hidden = true;
        resumeDraft.onclick = null;
    }
    function persist() {
        clearTimeout(saveTimer);
        if (studentMode || !db) return;
        dismissResume();
        try {
            const transaction = db.transaction('drafts', 'readwrite');
            transaction.objectStore('drafts').put({deck, editor: editorSnapshot()}, 'current');
            transaction.oncomplete = () => storageMessage('Saved in this browser. Save a draft to keep a copy.');
            transaction.onerror = () => storageMessage('Browser storage is full or unavailable. Save your draft to keep your work.', true);
        } catch (_) {
            storageMessage('Could not save in this browser. Save your draft to keep your work.', true);
        }
    }
    function scheduleSave() {
        dismissResume();
        clearTimeout(saveTimer);
        saveTimer = setTimeout(persist, 350);
    }
    async function confirmAction(text, confirmLabel = 'Continue') {
        const dialog = byId('confirm-dialog');
        byId('confirm-message').textContent = text;
        dialog.querySelector('[value="confirm"]').textContent = confirmLabel;
        dialog.returnValue = 'cancel';
        return new Promise(resolve => {
            dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), {once: true});
            dialog.showModal();
        });
    }
    function addMarkers(parent, value, selected = -1, offset = 0) {
        const targets = pictureTargets(value);
        targets.forEach((target, index) => {
            const i = index - offset;
            const letter = 'ABCDEFGHIJ'[index];
            const editable = selected >= 0 && !target.locked;
            const labeled = targets.length > 1;
            if (target.type === 'arrow') {
                parent.insertAdjacentHTML('beforeend', arrowMarkup(target, letter));
                if (editable) {
                    const svg = parent.querySelectorAll('.picture-arrow')[parent.querySelectorAll('.picture-arrow').length - 1];
                    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
                    for (const [name, value] of Object.entries({x1: `${target.tail.x * 100}%`, y1: `${target.tail.y * 100}%`,
                        x2: `${target.x * 100}%`, y2: `${target.y * 100}%`, stroke: 'transparent', 'stroke-width': '18', 'stroke-linecap': 'round',
                        class: 'arrow-move-line', tabindex: '0', role: 'button', 'aria-label': `Move whole arrow ${letter}`})) line.setAttribute(name, value);
                    line.dataset.move = i; line.dataset.end = 'whole';
                    svg.setAttribute('role', 'group');
                    svg.append(line);
                    // Leave the line and letter clickable when the editing handles are hidden.
                    const badge = svg.nextElementSibling;
                    badge.dataset.move = i;
                    badge.style.pointerEvents = 'auto';
                    badge.style.touchAction = 'none';
                    badge.style.cursor = 'grab';
                    if (i !== selected) return;
                    for (const end of ['tip', 'tail']) {
                        const point = end === 'tail' ? target.tail : target;
                        const handle = make('span', 'arrow-drag-handle');
                        handle.dataset.move = i; handle.dataset.end = end;
                        handle.style.left = `${point.x * 100}%`; handle.style.top = `${point.y * 100}%`;
                        handle.tabIndex = 0;
                        handle.setAttribute('role', 'button');
                        handle.setAttribute('aria-label', `Drag arrow ${letter} ${end}`);
                        if (end === 'tail') handle.textContent = letter;
                        parent.append(handle);
                    }
                }
                return;
            }
            const marker = make('span', `target-marker${labeled ? ' labeled-target' : ''}${editable && i === selected && labeled ? ' selected-target' : ''}`);
            if (target.locked) marker.style.borderColor = '#0056b3';
            if (labeled) {
                const badge = make('span','target-letter',letter);
                if (target.locked) badge.style.color = '#0056b3';
                marker.append(badge);
            }
            marker.style.left = `${target.x * 100}%`;
            marker.style.top = `${target.y * 100}%`;
            if (target.width) {
                marker.style.width = `${target.width * 100}%`;
                marker.style.height = `${target.height * 100}%`;
            }
            if (target.type === 'rectangle') {
                marker.style.borderRadius = '0';
                marker.classList.add('rectangle-marker');
                if (target.cuts) {
                    marker.classList.add('cut-marker');
                    marker.insertAdjacentHTML('beforeend', rectangleOutline(target.cuts, target.locked));
                }
            }
            marker.setAttribute('role', 'img');
            marker.setAttribute('aria-label', labeled ? `Target ${letter}` : 'Marked location');
            if (editable) {marker.dataset.move = i; marker.classList.add('movable-marker');}
            parent.append(marker);
            if (editable && i === selected) {
                if (target.type === 'rectangle') addRectangleHandles(marker, target);
                else addHandle(marker, 'e', 1, .5, 'Resize circle');
            }
        });
    }
    function addHandle(marker, direction, x, y, label) {
        const handle = make('span', 'shape-resize-handle');
        handle.dataset.resize = direction;
        if (direction.length === 2) handle.classList.add('corner-cut-handle');
        handle.tabIndex = 0;
        handle.setAttribute('role', 'button');
        handle.setAttribute('aria-label', label);
        handle.title = label;
        handle.style.left = `${x * 100}%`;
        handle.style.top = `${y * 100}%`;
        marker.append(handle);
    }
    const sides = {n: 'top', e: 'right', s: 'bottom', w: 'left'};
    const corners = ['nw','ne','se','sw'];
    const emptyCuts = () => corners.map(() => [0,0]);
    function addRectangleHandles(marker, target) {
        const cuts = target.cuts || emptyCuts();
        for (const side of Object.keys(sides)) {
            const horizontal = side === 'n' || side === 's';
            const axis = horizontal ? 0 : 1;
            const ends = horizontal ? ['w','e'] : ['n','s'];
            const pairs = ends.map(end => cuts[corners.findIndex(c => c.includes(side) && c.includes(end))]);
            const start = pairs[0][axis], finish = 1 - pairs[1][axis];
            function place(key, along, depth, label) {
                const across = side === 'n' || side === 'w' ? depth : 1 - depth;
                addHandle(marker, key, horizontal ? along : across, horizontal ? across : along, label);
            }
            place(side, (start + finish) / 2, 0, `Move ${sides[side]} edge`);
            ends.forEach((end,i) => {
                const depth = pairs[i][1-axis];
                const along = depth ? (i ? (1+finish)/2 : start/2) : start + (finish-start)*(i ? 5 : 1)/6;
                place(side+end, along, depth, `Move ${sides[end]} section of ${sides[side]} edge`);
            });
        }
    }
    function pictureImage(value) {
        const image = make('img');
        image.src = value.src;
        image.alt = value.alt || (pictureTargets(value).length ? 'Card picture with markers' : 'Card picture');
        return image;
    }
    const marginPictures = new Map();
    async function withPictureMargin(value) {
        if (value.hasMarkerMargin) return value;
        if (!marginPictures.has(value.src)) marginPictures.set(value.src, (async () => {
            const image = new Image(); image.src = value.src; await image.decode();
            const px = Math.max(32, Math.round(image.naturalWidth * .12));
            const py = Math.max(32, Math.round(image.naturalHeight * .12));
            const canvas = document.createElement('canvas');
            const scale = Math.min(1, Math.sqrt(40000000 / ((image.naturalWidth + px * 2) * (image.naturalHeight + py * 2))));
            canvas.width = Math.floor((image.naturalWidth + px * 2) * scale);
            canvas.height = Math.floor((image.naturalHeight + py * 2) * scale);
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = 'white'; ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(image, px * scale, py * scale, image.naturalWidth * scale, image.naturalHeight * scale);
            return {src: canvas.toDataURL('image/png'), sx: image.naturalWidth * scale / canvas.width,
                sy: image.naturalHeight * scale / canvas.height, ox: px * scale / canvas.width, oy: py * scale / canvas.height};
        })());
        let data;
        try {data = await marginPictures.get(value.src);} catch (error) {marginPictures.delete(value.src); throw error;}
        const point = p => ({x: data.ox + p.x * data.sx, y: data.oy + p.y * data.sy});
        const transform = t => ({...t, ...point(t),
            ...(t.tail ? {tail: point(t.tail)} : {}), ...(t.width ? {width: t.width * data.sx, height: t.height * data.sy} : {})});
        const targets = pictureTargets(value).map(transform);
        return {...value, src: data.src, hasMarkerMargin: true, target: targets[0] || null,
            ...(value.answerTargets ? {answerTargets: value.answerTargets.map(transform)} : {}),
            ...(value.targets ? {targets} : {})};
    }
    let marginPending = null;
    const includeAnswer = byId('include-answer-picture');
    // Keep edits if the checkbox is toggled off and back on in this editor.
    const hiddenAnswers = new WeakMap();
    includeAnswer.addEventListener('change', () => {
        if (!picture) return;
        if (includeAnswer.checked) {
            picture.answerTargets = hiddenAnswers.get(picture) || [];
            picture.answerOverlay = true;
        } else {
            hiddenAnswers.set(picture, picture.answerTargets);
            delete picture.answerTargets;
            delete picture.answerOverlay;
        }
        dirty = true;
        renderEditorPicture();
        if (includeAnswer.checked) byId('answer-picture-editor').scrollIntoView({block: 'nearest'});
        persist();
    });
    function renderEditorPicture() {
        if (picture && !picture.hasMarkerMargin && !studentMode && marginPending !== picture) {
            const original = picture;
            marginPending = original;
            withPictureMargin(original).then(value => {
                if (picture !== original) return;
                picture = value; dirty = true; renderEditorPicture(); persist();
            }).catch(() => {if (picture === original) message('Could not add picture margins. Please reload the picture.', true);})
              .finally(() => {if (marginPending === original) marginPending = null;});
        }

        byId('answer-picture-option').hidden = !picture;
        includeAnswer.checked = Array.isArray(picture?.answerTargets);
        byId('answer-picture-editor').hidden = !includeAnswer.checked;
        byId('picture-editor').hidden = !picture;
        byId('remove-picture').hidden = !picture;
        questionEditor();
        answerEditor();
    }

    function reusePicture(source) {
        uploadVersion++;
        uploading = false;
        byId('save-card').disabled = false;
        byId('picture-file').value = '';
        picture = {src: source.src, alt: source.alt || '', target: null, ...(source.hasMarkerMargin ? {hasMarkerMargin: true} : {})};
        byId('picture-alt').value = picture.alt;
        dirty = true;
        renderEditorPicture();
        persist();
        byId('reuse-pictures').open = false;
        byId('reuse-pictures').querySelector('summary').focus();
        message('Picture reused. Add up to 5 targets and arrows for this question if needed.');
    }
    function renderReusablePictures() {
        const seen = new Set(), choices = [];
        deck.cards.forEach((card, number) => {
            if (!card.picture || seen.has(card.picture.src)) return;
            seen.add(card.picture.src);
            const button = make('button', 'reuse-picture');
            button.type = 'button';
            button.setAttribute('aria-label', `Reuse picture from card ${number + 1}: ${card.question}`);
            const thumbnail = pictureImage(card.picture);
            thumbnail.alt = '';
            thumbnail.loading = 'lazy';
            const label = make('span', '', `Card ${number + 1}: ${card.question}`);
            label.dir = 'auto';
            button.append(thumbnail, label);
            button.addEventListener('click', () => reusePicture(card.picture));
            choices.push(button);
        });
        byId('reusable-pictures').replaceChildren(...choices);
        byId('reuse-pictures').hidden = !choices.length;
        if (!choices.length) byId('reuse-pictures').open = false;
    }
    function openEditor(card = null) {
        uploadVersion++;
        uploading = false;
        byId('save-card').disabled = false;
        editingId = card?.id || null;
        picture = card?.picture ? structuredClone(card.picture) : null;
        setText(card || {});
        byId('picture-alt').value = picture?.alt || '';
        byId('picture-file').value = '';
        byId('reuse-pictures').open = false;
        byId('save-card').textContent = card ? 'View Card' : 'Add Card';
        byId('delete-card').hidden = !card;
        dirty = false;
        message('');
        renderEditorPicture();
        renderList();
    }
    function renderEditorNavigation() {
        const position = editingId ? deck.cards.findIndex(card => card.id === editingId) : deck.cards.length;
        byId('editor-title').textContent = editingId ? `Edit Card ${position + 1}` : 'Add a Card';
        byId('previous-card').disabled = position <= 0;
        byId('next-card').disabled = position < 0 || position >= deck.cards.length - 1;
    }
    function moveEditor(amount) {
        const position = editingId ? deck.cards.findIndex(card => card.id === editingId) : deck.cards.length;
        const target = deck.cards[position + amount];
        if (!target || !commitEditor()) return;
        openEditor(deck.cards.find(card => card.id === target.id));
        persist();
        byId('question').focus({preventScroll:true});
    }
    byId('previous-card').addEventListener('click', () => moveEditor(-1));
    byId('next-card').addEventListener('click', () => moveEditor(1));
    const cardList = byId('card-list');
    function reorderCard(from, to, keyboard = false) {
        if (from === to || !deck.cards[to]) return;
        const [card] = deck.cards.splice(from, 1);
        deck.cards.splice(to, 0, card);
        renderList();
        persist();
        const row = cardList.children[to];
        if (keyboard) row.querySelector('button').focus({preventScroll:true});
        row.scrollIntoView({block:'nearest'});
        byId('move-status').textContent = `Moved card ${from + 1} to position ${to + 1}.`;
    }
    function startCardDrag(event, from) {
        if (!event.isPrimary || event.button !== 0) return;
        event.preventDefault();
        const handle = event.currentTarget, source = handle.parentElement;
        const rows = Array.from(cardList.children);
        let y = event.clientY, target = from, frame;
        handle.setPointerCapture(event.pointerId);
        source.classList.add('moving');
        function updateTarget() {
            const bounds = cardList.getBoundingClientRect();
            const top = Math.max(0, bounds.top), bottom = Math.min(innerHeight, bounds.bottom);
            const speed = y < top + 24 ? -8 : y > bottom - 24 ? 8 : 0;
            const before = cardList.scrollTop;
            cardList.scrollTop += speed;
            rows[target].classList.remove('drop-before', 'drop-after');
            while (target > 0 && y < rows[target].getBoundingClientRect().top - 4) target--;
            while (target < rows.length - 1 && y > rows[target].getBoundingClientRect().bottom + 4) target++;
            if (target !== from) rows[target].classList.add(target < from ? 'drop-before' : 'drop-after');
            if (before !== cardList.scrollTop) frame = requestAnimationFrame(updateTarget);
        }
        function finish(e) {
            if (e.pointerId !== event.pointerId) return;
            cancelAnimationFrame(frame);
            handle.onpointermove = handle.onpointerup = handle.onlostpointercapture = null;
            source.classList.remove('moving');
            rows[target].classList.remove('drop-before', 'drop-after');
            if (e.type === 'pointerup' && source.isConnected) reorderCard(from, target);
        }
        handle.onpointermove = e => {
            if (e.pointerId !== event.pointerId) return;
            y = e.clientY;
            cancelAnimationFrame(frame);
            updateTarget();
        };
        handle.onpointerup = handle.onlostpointercapture = finish;
    }
    function renderList() {
        renderEditorNavigation();
        renderReusablePictures();
        byId('card-count').textContent = deck.cards.length;
        byId('empty-list').hidden = deck.cards.length > 0;
        cardList.replaceChildren(...deck.cards.map((card, number) => {
            const li = make('li'), button = make('button');
            button.type = 'button';
            if (card.id === editingId) button.setAttribute('aria-current', 'true');
            const label = make('span', 'list-question', card.question.length > 110 ? `${card.question.slice(0, 110)}…` : card.question);
            label.dir = 'auto';
            button.append(make('span', 'list-number', String(number + 1)), label);
            button.addEventListener('click', () => {
                if (commitEditor()) {openEditor(deck.cards.find(value => value.id === card.id)); persist();}
            });
            if (deck.cards.length > 1) {
                const handle = make('span', 'card-grip', '⠿');
                handle.title = 'Drag to move card';
                handle.setAttribute('aria-hidden', 'true');
                handle.addEventListener('pointerdown', event => startCardDrag(event, number));
                li.append(handle);
                button.title = 'Use Alt + Up or Down to move this card';
                button.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown');
                button.addEventListener('keydown', event => {
                    if (!event.altKey || !['ArrowUp','ArrowDown'].includes(event.key)) return;
                    event.preventDefault();
                    reorderCard(number, number + (event.key === 'ArrowUp' ? -1 : 1), true);
                });
            }
            li.append(button);
            return li;
        }));
        document.querySelectorAll('[data-stage]').forEach(button => {
            button.disabled = button.dataset.stage !== 'edit' && !deck.cards.length;
        });
    }
    function commitEditor() {
        if (uploading || (picture && marginPending === picture)) {message('Please wait for the picture to finish loading.', true); return false;}
        if (!dirty) return true;
        if (!byId('card-form').reportValidity()) return false;
        const fields = readText(), question = fields.question.text, answer = fields.answer.text;
        if (!question || !answer) {message('Enter both a question and an answer.', true); byId(!question ? 'question' : 'answer').focus(); return false;}
        if (!editingId && deck.cards.length >= 500) {message('A set can contain up to 500 cards.', true); return false;}
        const previous = deck.cards.find(value => value.id === editingId);
        const sameWording = (before, after) => before.replace(/\s+/gu, ' ') === after.replace(/\s+/gu, ' ');
        const keepChoices = previous && sameWording(previous.question, question) && sameWording(previous.answer, answer);
        const card = {id: editingId || crypto.randomUUID(), question, answer,
            distractors: keepChoices ? (previous.distractors || {}) : {},
            additionalInformation: fields.additionalInformation.text,
            textFormatting: Object.fromEntries(Object.entries(fields).filter(([,value]) => value.format).map(([field,value]) => [field,value.format])),
            picture: picture ? {...picture, alt: byId('picture-alt').value.trim()} : null};
        const existingIndex = deck.cards.findIndex(value => value.id === editingId);
        if (existingIndex >= 0) deck.cards[existingIndex] = card;
        else deck.cards.push(card);
        editingId = card.id;
        if (reviewCardId) reviewCardId = card.id;
        dirty = false;
        byId('save-card').textContent = 'View Card';
        byId('delete-card').hidden = false;
        renderList();
        persist();
        return true;
    }
    function setStage(nextStage) {
        if (studentMode && !['study','print','sheet','quiz'].includes(nextStage)) return;
        if (workflow && !workflow.leave(stage)) return;
        if (stage === 'edit' && !commitEditor()) return;
        if (nextStage !== 'edit' && !deck.cards.length) return;
        if (stage === 'study' && nextStage === 'edit') openEditor(studyCard());
        if (nextStage !== 'edit') reviewCardId ||= deck.cards[0].id;
        stage = nextStage;
        for (const name of ['edit', 'study', 'print', 'practice', 'share', 'sheet', 'quiz']) byId(`${name}-stage`).hidden = name !== stage;
        document.querySelectorAll('[data-stage]').forEach(button => {
            if (button.dataset.stage === stage) button.setAttribute('aria-current', 'step');
            else button.removeAttribute('aria-current');
        });
        if (stage === 'study') {
            order = deck.cards.map(card => card.id);
            index = Math.max(0, order.indexOf(reviewCardId));
            showingAnswer = false;
            renderStudy();
        }
        if (stage === 'print') renderPrint();
        if (stage === 'sheet') renderSheet();
        if (stage === 'edit') fitCardLines([byId('question'), byId('answer')], 14);
        workflow?.enter(stage);
    }
    function studyCard() {return deck.cards.find(card => card.id === order[index]);}
    function cardContent(card, back, paper = false) {
        const image = pictureForSide(card.picture, back);
        const content = make('div', `card-content${image ? ' has-picture' : ''}`);
        if (image) {
            const holder = make(paper ? 'div' : 'button', paper ? 'paper-image' : 'picture-button');
            holder.append(pictureImage(image));
            addMarkers(holder, image);
            if (!paper) {
                holder.type = 'button';
                holder.setAttribute('aria-label', 'Enlarge picture');
                holder.addEventListener('click', event => {event.stopPropagation(); openPicture(image, holder);});
            }
            const group = make('div', 'card-picture-group');
            const targets = pictureTargets(image);
            group.classList.toggle('has-markers', targets.length > 0);
            // The upload already has a white margin. Reserve extra space only
            // where an endpoint, outline or letter could extend past it.
            const points = targets.flatMap(t => t.tail ? [t, t.tail] : [t]);
            const near = (key, sign) => points.some(t =>
                sign * (t[key] - .5) + (t[key === 'x' ? 'width' : 'height'] || 0) / 2 >= .4);
            group.style.padding = [near('y',-1) ? 16 : 0, near('x',1) ? 36 : 0,
                near('y',1) ? 16 : 0, near('x',-1) ? 16 : 0].map(n => n + 'px').join(' ');
            group.append(holder);
            if (!paper) group.append(window.PeninaKnowledgeCards.fullSizePictureButton(image));
            content.append(group);
        }
        const copy = make('p', 'card-text'), field = back ? 'answer' : 'question';
        copy.innerHTML = formattedTextHTML(card[field], card.textFormatting?.[field]);
        copy.dir = 'auto';
        content.append(copy);
        return content;
    }
    function renderStudy() {
        const card = studyCard();
        if (!card) return;
        reviewCardId = card.id;
        byId('study-title').textContent = deck.title || 'Untitled knowledge set';
        byId('study-count').textContent = `${deck.cards.length} card${deck.cards.length === 1 ? '' : 's'}`;
        byId('position').textContent = `${index + 1} / ${order.length}`;
        const progress = Math.round((index + 1) / order.length * 100);
        byId('progress-bar').style.width = `${progress}%`;
        document.querySelector('.progress').setAttribute('aria-valuenow', progress);
        byId('card-number').textContent = `Card #${deck.cards.indexOf(card) + 1}`;
        byId('side-number').textContent = showingAnswer ? '2 / 2' : '1 / 2';
        byId('flashcard').setAttribute('aria-label', `${showingAnswer ? 'Answer' : 'Question'} side of flashcard. Press Space or Enter to flip.`);
        byId('flashcard').classList.toggle('picture-card', Boolean(card.picture));
        const content = cardContent(card, showingAnswer);
        if (card.picture) content.querySelector('img')?.addEventListener('load', fitStudy, {once: true});
        if (studentMode) {
            const main=make('div', `main student-card-main${content.classList.contains('has-picture') ? ' has-picture' : ''}`);
            const copy=make('div','student-question-copy');copy.append(content.querySelector('.card-text'));
            const picture=content.querySelector('.card-picture-group');if(picture)main.append(picture);
            main.append(copy);byId('card-content').replaceChildren(main);
        } else {
            const row = byId('card-content');
            row.style.gridTemplateColumns = '';
            row.style.gridTemplateRows = '';
            row.className = content.className;
            byId('card-content').replaceChildren(...content.childNodes);
        }
        byId('additional-panel').hidden = !showingAnswer || !hasInformation(card);
        byId('additional-text').innerHTML = formattedTextHTML(card.additionalInformation, card.textFormatting?.additionalInformation);
        fitStudy();
        for (const rating of ['known', 'almost', 'learning']) {
            byId(`${rating}-count`).textContent = deck.cards.filter(item => ratings[item.id] === rating).length;
        }
    }
    // Keep the original coordinate system for overlays and zoom. Only hide the
    // unused lower margin added by withPictureMargin on the stacked card.
    function unusedBottomSpace(image, renderedHeight, padding, picture) {
        if (!picture?.hasMarkerMargin) return 0;
        const h = image.naturalHeight;
        // Allow for rounding when recovering the original 12% (minimum 32px)
        // border from the padded dimensions, including older saved pictures.
        const border = Math.max(Math.min(32, h / 2), Math.floor(h * .12 / 1.24) - 1);
        let bottom = renderedHeight * (1 - border / h) + 2;
        for (const target of pictureTargets(picture)) {
            if (target.tail) {
                bottom = Math.max(bottom, Math.max(target.y, target.tail.y) * renderedHeight + 16);
            } else {
                const center = target.y * renderedHeight;
                const radius = target.height ? target.height * renderedHeight / 2 : 14;
                bottom = Math.max(bottom, center + Math.max(radius, 8) + 2);
            }
        }
        return Math.max(0, Math.floor(renderedHeight + padding - bottom));
    }
    function fitStudyPicture() {
        const image = byId('card-content').querySelector('.picture-button img');
        if (!image?.naturalWidth) return;
        const group = image.closest('.card-picture-group'), row = group.parentElement;
        const text = row.querySelector('.card-text');
        const width = row.clientWidth, height = row.clientHeight;
        if (!width || !height) return;
        const pad = getComputedStyle(group);
        const x = parseFloat(pad.paddingLeft) + parseFloat(pad.paddingRight);
        const y = parseFloat(pad.paddingTop) + parseFloat(pad.paddingBottom);
        const aspect = image.naturalWidth / image.naturalHeight;
        // Compare a full-width caption with a side column, using the actual
        // wording at its normal size before fitting long text.
        text.style.fontSize = '';
        row.style.gridTemplateColumns = 'minmax(0,1fr)';
        row.style.gridTemplateRows = 'minmax(0,1fr) auto';
        const caption = Math.min(height * .45, text.scrollHeight);
        const gap = parseFloat(getComputedStyle(row).rowGap);
        const stacked = Math.min(width - x, (height - caption - gap - y) * aspect);
        const beside = Math.min(width * .62 - x, (height - y) * aspect);
        const split = beside > stacked && width - beside - x >= 130;
        row.classList.toggle('stacked-picture', !split);
        const size = Math.max(1, split ? beside : stacked);
        row.style.gridTemplateColumns = split ? `${size+x}px minmax(0,1fr)` : 'minmax(0,1fr)';
        const padding = parseFloat(pad.paddingBottom);
        const trim = split ? 0 : unusedBottomSpace(image, size / aspect, padding, pictureForSide(studyCard().picture, showingAnswer));
        const holder = image.parentElement;
        holder.style.clipPath = trim > padding ? `inset(-100% -100% ${trim-padding}px)` : '';
        holder.style.marginBottom = trim ? `-${trim}px` : '';
        row.style.gridTemplateRows = split ? 'minmax(0,1fr)' : `${size/aspect+y-trim}px minmax(0,1fr)`;
        image.style.width = size + 'px';
    }
    function fitStudy() {
        if (studyCard()?.picture) fitStudyPicture();
        const texts = document.querySelectorAll('#card-content .card-text');
        fitCardLines(texts, 1, text => text.closest('.has-picture') && !studentMode ? text : text.parentElement);
        window.PeninaKnowledgeCards.protectHebrew(byId('additional-text'));
        if (studentMode) {
            window.PeninaStudyLayout.fitText(byId('additional-text'));
        }
    }
    function refitVisibleStage() {
        if (stage === 'study') fitStudy();
        if (stage === 'edit') fitCardLines([byId('question'), byId('answer')], 14);
        if (stage === 'quiz' || stage === 'practice') workflow.fitPractice(stage);
        if (stage === 'print') fitPrint();
    }
    window.addEventListener('resize', refitVisibleStage);
    document.fonts?.ready.then(refitVisibleStage);
    function move(amount) {
        if (!order.length) return;
        index = (index + amount + order.length) % order.length;
        showingAnswer = false;
        renderStudy();
    }
    function flip() {if (studyCard()) {showingAnswer = !showingAnswer; renderStudy();}}
    async function openPicture(value, trigger) {
        const source = trigger.querySelector('img');
        pictureTrigger = trigger;
        pictureZoomStep = 0;
        pictureDisplayWidth = source.getBoundingClientRect().width || source.naturalWidth;
        pictureAspectRatio = source.naturalWidth / source.naturalHeight || 1;
        const container = byId('enlarged-picture'), dialog = byId('picture-dialog');
        const image = pictureImage(value);
        container.replaceChildren(image);
        addMarkers(container, value);
        fitPicture();
        dialog.showModal();
        container.focus({preventScroll: true});
        try {await image.decode();} catch (_) {
            if (dialog.open && container.firstElementChild === image) {dialog.close(); message('This picture could not be opened.', true);}
            return;
        }
        if (dialog.open && container.firstElementChild === image) {
            pictureAspectRatio = image.naturalWidth / image.naturalHeight;
            fitPicture();
        }
    }
    function fitPicture() {
        const width = Math.max(1, (window.visualViewport?.width || innerWidth) - 112);
        const height = Math.max(1, (window.visualViewport?.height || innerHeight) - 112);
        const limit = Math.min(width, height * pictureAspectRatio);
        const renderedWidth = Math.min(pictureDisplayWidth * pictureZoomSteps[pictureZoomStep], limit);
        const canEnlarge = pictureZoomStep < pictureZoomSteps.length - 1 && renderedWidth < limit - 1;
        const container = byId('enlarged-picture');
        container.style.width = `${renderedWidth}px`;
        container.classList.toggle('zoom-limit', !canEnlarge);
        container.setAttribute('aria-disabled', String(!canEnlarge));
        container.setAttribute('aria-label', canEnlarge ? 'Enlarge picture further' : 'Picture at maximum size');
        byId('picture-zoom-hint').hidden = !canEnlarge;
        return canEnlarge;
    }
    function fitPrint() {
        let overflow = false;
        for (const field of document.querySelectorAll('.paper-card .card-text, .paper-information p')) {
            field.style.fontSize = '';
            window.PeninaKnowledgeCards.protectHebrew(field);
        }
        document.querySelectorAll('.paper-card:not(.paper-empty)').forEach(card => {
            const content = card.querySelector('.paper-content');
            const text = card.querySelector('.card-text');
            const info = card.querySelector('.paper-information');
            const heading = info?.querySelector('h3');
            const style = getComputedStyle(card);
            const availableHeight = card.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
            const availableWidth = card.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            const image = card.querySelector('.paper-image img');
            const fitImage = () => {
                if (!image?.naturalWidth) return;
                const group = image.closest('.card-picture-group');
                const pad = getComputedStyle(group);
                const margin = info ? info.offsetHeight + parseFloat(getComputedStyle(info).marginTop) : 0;
                const height = availableHeight - margin - parseFloat(pad.paddingTop) - parseFloat(pad.paddingBottom);
                const width = group.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight);
                image.style.width = Math.max(1, Math.min(width, height * image.naturalWidth / image.naturalHeight)) + 'px';
            };
            fitImage();
            const elements = [text, info, heading].filter(Boolean);
            for (const element of [info, heading]) if (element) element.style.fontSize = '';
            const sizes = elements.map(element => parseFloat(getComputedStyle(element).fontSize));
            const scaleTo = scale => {
                elements.forEach((element, i) => {
                    element.style.fontSize = `${Math.max(12, sizes[i] * scale)}px`;
                });
                fitImage();
            };
            const fits = () => content.scrollHeight <= availableHeight + 1
                && content.scrollWidth <= availableWidth + 1
                && text.scrollWidth <= text.clientWidth + 1;
            // Start at the generous size for this layout, then shrink only as much as needed.
            // Scale additional information proportionally so shrinking never makes it larger.
            if (!fits()) {
                scaleTo(0);
                if (fits()) {
                    let low = 0, high = 1;
                    for (let step = 0; step < 10; step++) {
                        const middle = (low + high) / 2;
                        scaleTo(middle);
                        if (fits()) low = middle;
                        else high = middle;
                    }
                    scaleTo(low);
                }
            }
            if (!fits()) overflow = true;
        });
        byId('print-warning').textContent = overflow ? 'Some content is too long for this layout. Choose fewer cards per page or shorten those cards before printing.' : '';
        byId('print-warning').classList.toggle('error', overflow);
        byId('print-now').disabled = overflow;
    }
    function renderPrint() {
        document.body.dataset.printLayout = 'cards';
        const count = Number(byId('cards-per-page').value);
        const pages = printSheets(deck.cards, count);
        const orientation = count === 2 ? 'portrait' : 'landscape';
        const flipEdge = orientation === 'landscape' ? 'short' : 'long';
        byId('print-pages').dataset.orientation = orientation;
        byId('print-page-style').textContent = `@page{size:letter ${orientation};margin:0}`;
        // Both settings turn the sheet around its vertical edge, matching the mirrored backs.
        byId('print-instructions').textContent = `Print double-sided, flip on the ${flipEdge} edge, use 100% scale, and turn off headers and footers. Cut along the dotted lines.`;
        byId('print-pages').replaceChildren();
        pages.forEach((page, pageIndex) => {
            const caption = make('p', 'sheet-caption', `Sheet ${Math.floor(pageIndex / 2) + 1} · ${page.side === 'front' ? 'Fronts' : 'Backs'} · ${count} per page · ${orientation === 'landscape' ? 'Landscape' : 'Portrait'}`);
            const sheet = make('section', 'paper-sheet');
            sheet.dataset.count = count;
            sheet.setAttribute('aria-label', caption.textContent);
            for (const card of page.cards) {
                const cell = make('article', `paper-card${card ? '' : ' paper-empty'}`);
                if (card) {
                    cell.append(make('span', 'paper-number', `#${deck.cards.indexOf(card) + 1}`));
                    const content = make('div', 'paper-content');
                    content.append(cardContent(card, page.side === 'back', true));
                    if (page.side === 'back' && hasInformation(card)) {
                        const info = make('section', 'paper-information');
                        const copy = make('p'); copy.dir = 'auto';
                        copy.innerHTML = formattedTextHTML(card.additionalInformation, card.textFormatting?.additionalInformation);
                        info.append(make('h3', '', 'Additional Information'), copy);
                        content.append(info);
                    }
                    cell.append(content);
                }
                sheet.append(cell);
            }
            byId('print-pages').append(caption, sheet);
        });
        for (const image of byId('print-pages').querySelectorAll('img')) image.addEventListener('load', fitPrint, {once: true});
        requestAnimationFrame(fitPrint);
    }
    byId('card-form').addEventListener('input', event => {
        const field = event?.target?.closest('#question, #answer');
        if (field) fitCardLines([field], 14);
        dirty = true; scheduleSave();
    });
    byId('card-form').addEventListener('submit', event => {
        event.preventDefault();
        if (editingId) {
            reviewCardId = editingId;
            setStage('study');
            if (stage === 'study') byId('flashcard').focus();
            return;
        }
        dirty = true;
        if (commitEditor()) message('Card added.');
    });
    byId('set-title').addEventListener('input', () => {deck.title = byId('set-title').value; scheduleSave();});
    function replaceDeck(next) {
        deck = next;
        ratings = {}; order = []; index = 0; reviewCardId = null; showingAnswer = false;
        workflow.reset();
        byId('set-title').value = deck.title;
        openEditor(deck.cards[0]); persist();
    }
    async function openPublishedDeck(data) {
        const next = normalizeDeck(data);
        if ((deck.title.trim() || deck.cards.length || dirty || uploading) &&
            !await confirmAction(`Open “${next.title}” in place of your current draft? Save Draft first if you want to keep both.`, 'Open Set')) return false;
        replaceDeck(next);
        message(`Opened “${deck.title}”. Choose Share to publish a copy to a class page.`);
        return true;
    }
    byId('new-list').addEventListener('click', async () => {
        if (studentMode || !await confirmAction('Clear the current draft and start a new list?', 'Start New')) return;
        replaceDeck({format: FORMAT, version: 1, title: '', cards: []});
        byId('set-title').focus();
    });
    byId('new-card').addEventListener('click', () => {if (commitEditor()) {openEditor(); persist(); byId('picture-file').focus();}});
    byId('delete-card').addEventListener('click', async () => {
        if (!await confirmAction('Delete this card from the set?')) return;
        deck.cards = deck.cards.filter(card => card.id !== editingId);
        delete ratings[editingId];
        openEditor();
        persist();
    });
    document.querySelectorAll('[data-stage]').forEach(button => button.addEventListener('click', () => setStage(button.dataset.stage)));
    byId('picture-file').addEventListener('change', async event => {
        const file = event.target.files[0];
        if (!file) return;
        const version = ++uploadVersion;
        if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type) || file.size > 12 * 1024 * 1024) {
            message('Choose a PNG, JPEG, WebP, or GIF picture up to 12 MB.', true); event.target.value = ''; return;
        }
        uploading = true;
        byId('save-card').disabled = true;
        message('Loading picture…');
        try {
            const src = await new Promise((resolve, reject) => {
                const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file);
            });
            const image = new Image(); image.src = src; await image.decode();
            if (version !== uploadVersion) return;
            if (image.naturalWidth * image.naturalHeight > 40000000) throw new Error('Choose a picture with no more than 40 million pixels.');
            const padded = await withPictureMargin({src, alt: byId('picture-alt').value, target: null});
            if (version !== uploadVersion) return;
            picture = padded;
            dirty = true;
            renderEditorPicture();
            persist();
            message('Picture added. White margins are ready; add a marker, then drag it into place.');
        } catch (error) {
            if (version === uploadVersion) message(error.message || 'This picture could not be read. Try another image file.', true);
        } finally {
            if (version === uploadVersion) {uploading = false; byId('save-card').disabled = false; event.target.value = '';}
        }
    });
    // Both pictures use the same editing tools, with separate selection and drag state.
    byId('close-picture-editor')?.addEventListener('click', () => byId('picture-editor-dialog').close());
    const questionEditor = mountMarkerEditor(false);
    const answerEditor = mountMarkerEditor(true);
    function mountMarkerEditor(answer) {
        const control = id => byId(answer ? 'answer-' + id : id);
        const editableTargets = () => answer ? picture?.answerTargets || [] : pictureTargets(picture);
        let activeTarget = 0, previous;
        const markerSurface = control('target-surface');
        // Hide the grips without changing the selected marker or rebuilding the
        // surface under the pointer. The outline remains a drag target.
        function showMarkerHandles() {
            markerSurface.classList.toggle('hide-marker-handles', false);
        }
        document.addEventListener('pointerdown', event => {
            if (event.button !== 0 || !editableTargets().length) return;
            const marker = event.target.closest('[data-move], [data-resize]');
            if (!marker || !markerSurface.contains(marker)) markerSurface.classList.add('hide-marker-handles');
        }, true);
        function render() {
            const surface = control('target-surface');
            surface.replaceChildren();
            if (previous !== picture) {
                previous = picture;
                showMarkerHandles();
                activeTarget = 0;
                control('arrow-end').value = 'tip';
            }
            const targets = editableTargets();
            const offset = answer ? pictureTargets(picture).length : 0;
            activeTarget = Math.max(0, Math.min(activeTarget, targets.length - 1));
            control('remove-target').hidden = !targets.length;
            const type = targets[activeTarget]?.type === 'arrow' ? 'Arrow' : targets[activeTarget]?.type === 'rectangle' ? 'Rectangle' : 'Target';
            control('remove-target').textContent = `Remove ${type}${targets.length > 1 ? ' ' + 'ABCDEFGHIJ'[offset + activeTarget] : ''}`;
            control('add-target').disabled = targets.length >= 5;
            control('add-arrow').disabled = targets.length >= 5;
            control('add-rectangle') && (control('add-rectangle').disabled = targets.length >= 5);
            control('arrow-end-label').hidden = type !== 'Arrow';
            surface.setAttribute('aria-label', answer && !targets.length
                ? 'Answer picture. Use the buttons below to add markers.'
                : `Move ${type === 'Arrow' ? 'arrow ' + control('arrow-end').value : 'target'}. Drag its handle, or use the arrow keys.`);
            control('target-select-label').hidden = targets.length < 2;
            control('target-select').replaceChildren(...targets.map((target, i) => {
                const option = make('option', '', `${target.type === 'arrow' ? 'Arrow' : target.type === 'rectangle' ? 'Rectangle' : 'Target'} ${'ABCDEFGHIJ'[offset + i]}`); option.value = i; return option;
            }));
            control('target-select').value = activeTarget;
            if (picture && (!answer || picture.answerTargets)) {
                surface.append(pictureImage(picture));
                addMarkers(surface, pictureForSide(picture, answer), activeTarget, offset);
            }
        }

        function setTargets(targets) {
            if (!picture || targets.length > 5) return;
            if (answer) picture.answerTargets = targets;
            else {
                picture.target = targets[0] || null;
                if (targets.length > 1) picture.targets = targets;
                else delete picture.targets;
            }
            dirty = true;
            render();
            if (!answer) answerEditor();
            persist();
        }
        function updateTarget(target) {
            if (!validPictureTarget(target)) return;
            const targets = editableTargets().map(value => ({...value}));
            targets[activeTarget] = target;
            setTargets(targets);
        }
        // Move the existing controls into the dialog so editing uses the same state and handlers.
        const pictureEditorHomes = [];
        control('enlarge-editor-picture')?.addEventListener('click', () => {
            const surface = control('target-surface'), image = surface.querySelector('img');
            const dialog = byId('picture-editor-dialog');
            if (!image || dialog.open) return;
            const width = image.getBoundingClientRect().width;
            if (!width) return;
            byId('picture-editor-heading').textContent = answer ? 'Edit Answer Markers' : 'Edit Question Markers';
            for (const node of [control('target-viewport'), control('picture-editor').querySelector('.target-controls'), control('marker-help')]) {
                const home = document.createComment('Picture editor control');
                node.before(home);
                pictureEditorHomes.push({node, home});
                byId('picture-editor-popup-content').append(node);
            }
            surface.style.width = `${width * 2}px`;
            surface.classList.add('editor-enlarged');
            dialog.showModal();
            control('target-viewport').scrollTo(0, 0);
        });
        byId('picture-editor-dialog')?.addEventListener('close', () => {
            if (!pictureEditorHomes.length) return;
            for (const {node, home} of pictureEditorHomes.splice(0)) home.replaceWith(node);
            const surface = control('target-surface');
            surface.classList.remove('editor-enlarged');
            surface.style.width = '';
            control('target-viewport').scrollTo(0, 0);
            control('enlarge-editor-picture').focus({preventScroll: true});
        });
        control('target-select').addEventListener('change', event => {
            showMarkerHandles();
            activeTarget = Number(event.target.value);
            control('arrow-end').value = 'tip';
            render();
        });
        control('arrow-end').addEventListener('change', render);
        function updatePoint(point) {
            const target = editableTargets()[activeTarget];
            updateTarget(target?.type === 'arrow' && control('arrow-end').value === 'tail' ? {...target, tail: point} : {...target, ...point});
        }
        // Blank clicks leave existing markers in place; use Add controls to create markers.
        function translateArrow(marker, dx, dy) {
            // Clamp the shared offset so neither endpoint leaves the picture or changes the arrow's shape.
            dx = Math.max(-Math.min(marker.x, marker.tail.x), Math.min(1 - Math.max(marker.x, marker.tail.x), dx));
            dy = Math.max(-Math.min(marker.y, marker.tail.y), Math.min(1 - Math.max(marker.y, marker.tail.y), dy));
            return {...marker, x: marker.x + dx, y: marker.y + dy,
                tail: {x: marker.tail.x + dx, y: marker.tail.y + dy}};
        }
        let resizeDrag = null, moveDrag = null;
        function resizeCircle(target, pixels, box) {
            const diameter = Math.max(12, Math.min(pixels, box.width, box.height));
            updateTarget({...target, width: diameter / box.width, height: diameter / box.height});
        }
        function resizeRectangle(target, direction, dx, dy, box) {
            const [side, end] = direction;
            const vertical = side === 'e' || side === 'w';
            const sign = side === 'e' || side === 's' ? 1 : -1;
            const dimension = vertical ? 'width' : 'height';
            const center = vertical ? 'x' : 'y';
            const delta = sign * (vertical ? dx : dy) / box[dimension];
            if (!delta) return updateTarget(target);
            if (!end) {
                const anchor = target[center] - sign * target[dimension] / 2;
                const limit = Math.min(1, sign > 0 ? 1 - anchor : anchor);
                const size = Math.min(limit, Math.max(Math.min(target[dimension], 36 / box[dimension]), target[dimension] + delta));
                updateTarget({...target, [dimension]: size, [center]: anchor + sign * size / 2});
                return;
            }
            const cuts = target.cuts?.map(pair => pair.slice()) || emptyCuts();
            const pair = cuts[corners.findIndex(c => c.includes(side) && c.includes(end))];
            const axis = vertical ? 0 : 1;
            // Start a right-angle step halfway along the edge. The adjacent
            // side's round handle then adjusts its other dimension.
            function available(edge, index) {
                const opposite = cuts.filter((_,i) => !corners[i].includes(edge));
                return .9 - Math.max(...opposite.map(p => p[index]));
            }
            const depth = Math.min(available(side, axis), pair[axis] - delta / target[dimension]);
            if (!pair[axis] && depth <= 0) return updateTarget(target);
            if (depth <= 0) pair.fill(0);
            else {
                pair[axis] = depth;
                pair[1-axis] ||= Math.min(.5, available(end, 1-axis));
                if (pair[1-axis] <= 0) return;
            }
            const next = {...target, cuts};
            if (!cuts.some(([x]) => x)) delete next.cuts;
            updateTarget(next);
        }
        control('target-surface').addEventListener('pointerdown', event => {
            if (event.button !== 0) return;
            const handle = event.target.closest('[data-resize]');
            const mover = event.target.closest('[data-move]');
            if (!handle && !mover) return;
            showMarkerHandles();
            if (!handle) {
                event.preventDefault();
                const surface = control('target-surface'), box = surface.querySelector('img').getBoundingClientRect();
                activeTarget = Number(mover.dataset.move);
                const end = mover.dataset.end || (mover.classList.contains('arrow-label') ? 'tail' : 'tip');
                control('arrow-end').value = end;
                const marker = editableTargets()[activeTarget];
                moveDrag = {id: event.pointerId, end, marker, box, x: event.clientX, y: event.clientY};
                surface.setPointerCapture(event.pointerId);
                render();
                return;
            }
            event.preventDefault();
            const surface = control('target-surface'), box = surface.querySelector('img').getBoundingClientRect();
            const target = editableTargets()[activeTarget], bounds = handle.parentElement.getBoundingClientRect();
            resizeDrag = {id: event.pointerId, direction: handle.dataset.resize, target, box,
                x: event.clientX, y: event.clientY, width: bounds.width};
            surface.setPointerCapture(event.pointerId);
        });
        control('target-surface').addEventListener('pointermove', event => {
            if (moveDrag && event.pointerId === moveDrag.id) {
                const d = moveDrag;
                if (d.end === 'whole') {
                    updateTarget(translateArrow(d.marker, (event.clientX - d.x) / d.box.width, (event.clientY - d.y) / d.box.height));
                    return;
                }
                const point = d.end === 'tail' ? d.marker.tail : d.marker;
                const next = {x: Math.max(0, Math.min(1, point.x + (event.clientX - d.x) / d.box.width)),
                    y: Math.max(0, Math.min(1, point.y + (event.clientY - d.y) / d.box.height))};
                updateTarget(d.end === 'tail' ? {...d.marker, tail: next} : {...d.marker, ...next});
                return;
            }
            if (!resizeDrag || event.pointerId !== resizeDrag.id) return;
            const d = resizeDrag;
            const dx = event.clientX - d.x, dy = event.clientY - d.y;
            if (d.target.type === 'rectangle') resizeRectangle(d.target, d.direction, dx, dy, d.box);
            else resizeCircle(d.target, d.width + 2 * dx, d.box);
        });
        for (const name of ['pointerup', 'pointercancel']) control('target-surface').addEventListener(name, event => {
            if (event.pointerId !== resizeDrag?.id && event.pointerId !== moveDrag?.id) return;
            resizeDrag = null; moveDrag = null;
            if (control('target-surface').hasPointerCapture(event.pointerId)) control('target-surface').releasePointerCapture(event.pointerId);

        });
        control('target-surface').addEventListener('keydown', event => {
            if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Enter',' '].includes(event.key)) showMarkerHandles();
            const mover = event.target.closest('[data-move]');
            if (mover) {activeTarget = Number(mover.dataset.move); control('arrow-end').value = mover.dataset.end || 'tip';}
            const handle = event.target.closest('[data-resize]');
            if (handle && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) {
                event.preventDefault();
                const box = control('target-surface').querySelector('img').getBoundingClientRect();
                const bounds = handle.parentElement.getBoundingClientRect(), direction = handle.dataset.resize;
                const target = editableTargets()[activeTarget], step = event.shiftKey ? 20 : 2;
                const dx = event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0;
                const dy = event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0;
                if (target.type === 'rectangle') resizeRectangle(target, direction, dx, dy, box);
                else resizeCircle(target, bounds.width + (dx || dy), box);
                control('target-surface').querySelector(`[data-resize="${direction}"]`)?.focus();
                return;
            }

            if (!picture || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', ' '].includes(event.key)) return;
            event.preventDefault();
            const marker = editableTargets()[activeTarget];
            if (answer && !marker) return;
            const target = {...(marker?.type === 'arrow' && control('arrow-end').value === 'tail' ? marker.tail : marker || {x: .5, y: .5})}, step = event.shiftKey ? .05 : .005;
            if (event.key === 'ArrowLeft') target.x -= step;
            if (event.key === 'ArrowRight') target.x += step;
            if (event.key === 'ArrowUp') target.y -= step;
            if (event.key === 'ArrowDown') target.y += step;
            if (marker?.type === 'arrow' && control('arrow-end').value === 'whole') {
                updateTarget(translateArrow(marker, target.x - marker.x, target.y - marker.y));
            } else {
                target.x = Math.max(0, Math.min(1, target.x)); target.y = Math.max(0, Math.min(1, target.y));
                updatePoint({x: target.x, y: target.y});
            }
            if (mover) control('target-surface').querySelector(`[data-move="${activeTarget}"]${mover.dataset.end ? `[data-end="${mover.dataset.end}"]` : ''}`)?.focus();
        });
        function addTarget(arrow = false, rectangle = false) {
            const targets = editableTargets().map(target => ({...target}));
            if (!picture || targets.length >= 5) return;
            showMarkerHandles();
            activeTarget = targets.length;
            const positions = [[.5,.5],[.7,.5],[.3,.5],[.5,.3],[.5,.7],[.7,.3],[.3,.7],[.3,.3],[.7,.7],[.6,.6]];
            const occupied = pictureTargets(pictureForSide(picture, answer));
            const [x, y] = !answer ? positions[activeTarget] : positions.find(([x,y]) => !occupied.some(t => Math.hypot(t.x-x,t.y-y) < .08)) || positions[activeTarget];
            const box = control('target-surface').querySelector('img').getBoundingClientRect();
            const shortest = Math.min(box.width, box.height);
            const side = rectangle ? Math.min(shortest * .55, Math.max(84, shortest * .25)) : shortest * .25;
            control('arrow-end').value = 'tip';
            setTargets([...targets, {x, y, ...(rectangle ? {type: 'rectangle', width: side / box.width || .25, height: side / box.height || .25} : {}), ...(arrow ? {type: 'arrow', tail: {x: x - .2, y: y - .2}} : {})}]);
            control('target-surface').focus();
        }
        control('add-target').addEventListener('click', () => addTarget());
        control('add-arrow').addEventListener('click', () => addTarget(true));
        control('add-rectangle')?.addEventListener('click', () => addTarget(false, true));
        control('remove-target').addEventListener('click', () => {
            const targets = editableTargets().filter((_, i) => i !== activeTarget);
            setTargets(targets);
        });
        return render;
    }
    byId('remove-picture').addEventListener('click', () => {
        uploadVersion++; uploading = false; byId('save-card').disabled = false;
        picture = null; dirty = true; renderEditorPicture(); persist();
    });
    function downloadDraft() {
        if (!commitEditor() || !workflow.leave(stage)) return;
        const blob = new Blob([JSON.stringify(deck, null, 2)], {type: 'application/json'});
        const url = URL.createObjectURL(blob), link = make('a');
        link.href = url;
        link.download = `${(deck.title || 'Penina-Knowledge-Cards').replace(/[^\p{L}\p{N} -]/gu, '').slice(0, 80) || 'Penina-Knowledge-Cards'}.json`;
        link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    byId('download-draft').addEventListener('click', downloadDraft);
    byId('share-download-draft').addEventListener('click', downloadDraft);
    byId('upload-draft').addEventListener('click', () => byId('draft-file').click());
    byId('draft-file').addEventListener('change', async event => {
        const file = event.target.files[0]; if (!file) return;
        try {
            if (file.size > 60 * 1024 * 1024) throw new Error('Choose a draft smaller than 60 MB.');
            const next = normalizeDeck(JSON.parse(await file.text()));
            for (const card of next.cards) if (card.picture) {
                const image = new Image(); image.src = card.picture.src;
                try {await image.decode();} catch (_) {throw new Error('A picture in this draft could not be opened.');}
                if (image.naturalWidth * image.naturalHeight > 40000000) throw new Error('A picture in this draft is too large.');
            }
            if ((deck.cards.length || dirty) && !await confirmAction('Open this draft in place of the current set? Save the current draft first if you want to keep both.')) return;
            replaceDeck(next);
            message(`Opened ${deck.cards.length} cards.`);
        } catch (error) {message(error.message || 'This draft could not be opened.', true);}
        finally {event.target.value = '';}
    });
    byId('upload-spreadsheet').addEventListener('click', () => byId('spreadsheet-file').click());
    byId('spreadsheet-file').addEventListener('change', async event => {
        const file = event.target.files[0]; if (!file || studentMode) return;
        const status = (text, error = false) => {
            byId('spreadsheet-status').textContent = text;
            byId('spreadsheet-status').classList.toggle('error', error);
        };
        const language = byId('import-language').value;
        app.inert = true;
        status('Reading the spreadsheet and pictures…');
        try {
            if (!/\.xlsx$/i.test(file.name)) throw Error('Choose an Excel Workbook (.xlsx).');
            if (file.size > 60 * 1024 * 1024) throw Error('Choose a spreadsheet smaller than 60 MB.');
            const importer = window.PeninaKnowledgeSpreadsheet;
            const [ExcelJS, JSZip] = await Promise.all([importer.loadExcel(), importer.loadZip()]);
            const next = await importer.readExcel(await file.arrayBuffer(), ExcelJS, JSZip, {
                title:file.name.replace(/\.xlsx$/i, ''), language
            });
            for (let i = 0; i < next.cards.length; i++) if (next.cards[i].picture) {
                const image = new Image(); image.src = next.cards[i].picture.src;
                try {await image.decode();} catch (_) {throw Error(`Question ${i + 1}: The picture could not be opened. Insert it again and save the workbook.`);}
                if (image.naturalWidth * image.naturalHeight > 40000000) throw Error(`Question ${i + 1}: The picture is too large. Use a smaller image.`);
            }
            if ((deck.cards.length || dirty) && !await confirmAction(`Replace the current set with ${next.cards.length} imported cards? Save the current draft first if you want to keep both.`, 'Import Cards')) {
                status('Import canceled. Your current set is unchanged.'); return;
            }
            replaceDeck(next);
            status(`Imported ${deck.cards.length} cards. Correct answers, supplied practice choices, pictures, and additional information are ready to review.`);
        } catch (error) {status(error.message || 'This spreadsheet could not be opened.', true);}
        finally {event.target.value = ''; app.inert = false;}
    });
    byId('previous').addEventListener('click', () => move(-1));
    byId('next').addEventListener('click', () => move(1));
    byId('flip').addEventListener('click', flip);
    byId('flashcard').addEventListener('click', flip);
    byId('flashcard').addEventListener('keydown', event => {
        if (event.target === byId('flashcard') && event.key === 'Enter') {event.preventDefault(); flip();}
    });
    byId('shuffle').addEventListener('click', () => {
        for (let i = order.length - 1; i > 0; i--) {const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]];}
        index = 0; showingAnswer = false; renderStudy();
    });
    byId('reset-study').addEventListener('click', () => {ratings = {}; order = deck.cards.map(card => card.id); index = 0; showingAnswer = false; renderStudy();});
    byId('edit-current').addEventListener('click', () => setStage('edit'));
    document.querySelectorAll('[data-rating]').forEach(button => button.addEventListener('click', () => {
        if (studyCard()) {ratings[studyCard().id] = button.dataset.rating; move(1);}
    }));
    document.addEventListener('keydown', event => {
        if (stage !== 'study' || document.querySelector('dialog[open]') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName) || event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key === 'ArrowLeft') {event.preventDefault(); move(-1);}
        if (event.key === 'ArrowRight') {event.preventDefault(); move(1);}
        if (event.key === ' ' && event.target.tagName !== 'BUTTON') {event.preventDefault(); flip();}
    });
    byId('close-picture').addEventListener('click', () => byId('picture-dialog').close());
    byId('enlarged-picture').addEventListener('click', () => {
        if (!fitPicture()) return;
        pictureZoomStep++;
        fitPicture();
    });
    byId('picture-dialog').addEventListener('click', event => {
        if (event.target === byId('picture-dialog')) byId('picture-dialog').close();
    });
    byId('picture-dialog').addEventListener('close', () => {
        if (pictureTrigger?.isConnected) pictureTrigger.focus({preventScroll: true});
        pictureTrigger = null;
    });
    const resizePicture = () => {if (byId('picture-dialog').open) fitPicture();};
    window.addEventListener('resize', resizePicture);
    window.visualViewport?.addEventListener('resize', resizePicture);
    byId('cards-per-page').addEventListener('change', renderPrint);
    byId('print-now').addEventListener('click', async () => {
        await Promise.all(Array.from(byId('print-pages').querySelectorAll('img'), image => image.decode().catch(() => {})));
        fitPrint();
        if (!byId('print-now').disabled) window.print();
    });
    byId('print-sheet-now').addEventListener('click', () => {renderSheet(); window.print();});
    window.addEventListener('beforeprint', () => {
        if (stage === 'sheet') {renderSheet(); return;}
        if (stage === 'edit') commitEditor();
        if (stage !== 'print') renderPrint();
        fitPrint();
    });
    function renderSheet() {
        document.body.dataset.printLayout = 'sheet';
        byId('print-page-style').textContent = '@page{size:letter portrait;margin:.4in}';
        const root = byId('knowledge-sheet'), title = make('h1', '', deck.title || 'Knowledge Sheet'); title.dir = 'auto';
        const table = make('table'), head = make('thead'), header = make('tr'), body = make('tbody');
        const includeInformation = deck.cards.some(hasInformation);
        for (const label of ['Question','Answer',...(includeInformation ? ['Additional Information'] : [])]) {const th=make('th','',label);th.scope='col';header.append(th);}
        head.append(header);
        for (const card of deck.cards) {
            const row=make('tr'), question=make('td'), answer=make('td');answer.dir='auto';
            if (card.picture?.answerTargets) answer.append(cardContent(card,true,true));
            else answer.innerHTML=formattedTextHTML(card.answer,card.textFormatting?.answer);
            question.append(cardContent(card,false,true));row.append(question,answer);
            if(includeInformation){const info=make('td');info.dir='auto';info.innerHTML=formattedTextHTML(card.additionalInformation,card.textFormatting?.additionalInformation);row.append(info);}
            body.append(row);
        }
        table.append(head,body);root.replaceChildren(title,table);
    }
    workflow = window.PeninaKnowledgeWorkflow.mount({
        getDeck: () => deck, studentMode, setStage, openPublishedDeck, renderQuestion: card => cardContent(card,false),
        changed: () => {if(editingId)openEditor(deck.cards.find(card=>card.id===editingId));persist();}
    });
    function restoreDraft(saved) {
        deck = normalizeDeck(saved.deck);
        if (saved.deck.title === '') deck.title = '';
        byId('set-title').value = deck.title;
        const editor = saved.editor;
        openEditor(deck.cards.find(card => card.id === editor?.editingId) || null);
        if (editor?.dirty) {
            setText(editor);
            picture = editor.picture || null;
            upgradeAnswerMarkers(picture);
            byId('picture-alt').value = picture?.alt || '';
            dirty = true;
            renderEditorPicture();
        }
    }
    async function initialize() {
        if (studentMode) {
            try {
                const saved=JSON.parse(embedded.textContent);deck=normalizeDeck(saved.deck);
                document.body.dataset.student='true';
                if(document.querySelector('.brand h1'))document.querySelector('.brand h1').textContent=deck.title;
                if(byId('student-practice'))byId('student-practice').hidden=!workflow.hasPractice();
                const nav=document.querySelector('.workflow-nav');nav.replaceChildren();
                for(const [name,label] of [['study','Flashcards'],['quiz','Practice'],['sheet','Knowledge Sheet'],['print','Paper Flashcards']]) {
                    if(name==='quiz' && !workflow.hasPractice())continue;
                    const button=make('button','',label);button.type='button';button.dataset.stage=name;button.onclick=()=>setStage(name);nav.append(button);
                }
                if(typeof saved.homeUrl==='string' && /^\/(?!\/)/.test(saved.homeUrl)){
                    const link=make('a','home-link');link.innerHTML=window.PeninaStudyLayout.classHomeButtonContent;link.target='_blank';link.rel='noopener';link.href='https://www.penina-hebrew.org'+saved.homeUrl;app.prepend(link);
                }
                const language=window.PeninaKnowledgeCards.practiceCards(deck,'english').length?'english':'hebrew';byId('quiz-language').value=language;
                setStage(['print','sheet','quiz'].includes(location.hash.slice(1))?location.hash.slice(1):'study');
            } catch (_) {byId('save-status').textContent='This knowledge set could not be opened.';byId('edit-stage').hidden=true;}
            return;
        }
        app.inert = true;
        try {
            db = await new Promise((resolve, reject) => {
                const request = indexedDB.open('penina-knowledge-builder', 1);
                request.onupgradeneeded = () => request.result.createObjectStore('drafts');
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
                request.onblocked = () => reject(new Error('Storage blocked'));
            });
            const saved = await new Promise((resolve, reject) => {
                const request = db.transaction('drafts').objectStore('drafts').get('current');
                request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
            });
            if (saved?.deck?.title || saved?.deck?.cards?.length || saved?.editor?.dirty) {
                resumeDraft.hidden = false;
                resumeDraft.onclick = () => {
                    try {
                        restoreDraft(saved);
                        dismissResume();
                        storageMessage('Restored your draft from this browser.');
                    } catch (_) {storageMessage('This browser draft could not be opened.', true);}
                };
            }
        } catch (_) {storageMessage('Browser saving is unavailable. Save your draft to keep your work.', true);}
        finally {app.inert = false; renderList();}
    }
    initialize();
})();
