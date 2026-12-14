(function () {
    'use strict';
    const {normalizeDeck, arrowMarkup, validCuts, rectanglePoints, rectangleOutline, targetMarkup, pictureTargets, pictureForSide, fullSizePictureButton, normalizeTextFormat, formattedTextHTML, hebrewPhraseRanges, protectHebrew, fitCardLines} = typeof module !== 'undefined' && module.exports ? require('../PeninaPlus-knowledge-builder/cards') : window.PeninaKnowledgeCards;

    const fullscreenControl = typeof module !== 'undefined' && module.exports ? require('./game-fullscreen') : window.mountGameFullscreen;

    function escapeHtml(value) {
        return String(value || '').replace(/[&<>"']/g, character => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[character]);
    }

    function classHomeButtonContent() {
        return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/><path d="M2 10 12 2l10 8"/></svg><span>Return to Class Home</span>';
    }

    function classHomeButtonStyles() {
        return `.home-link{display:inline-flex;align-items:center;justify-content:center;gap:9px;box-sizing:border-box;max-width:100%;min-height:44px;margin-bottom:16px;padding:10px 14px;border:1px solid #d8c79d;border-radius:10px;background:#fff;color:#302c25;text-decoration:none;font:700 14px/1.3 system-ui,-apple-system,"Segoe UI",Arial,sans-serif;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,.08)}
.home-link:visited{color:#302c25}.home-link:hover{background:#f8f4e9;border-color:#b9a775}.home-link:focus-visible{outline:3px solid #4353ff;outline-offset:3px}.home-link svg{flex:none}`;
    }

    function renderStudyQuestion(node, row) {
        if (row.questionFormatting) node.innerHTML = formattedTextHTML(row.term, row.questionFormatting);
        else node.textContent = row.term;
        node.dir = 'auto';
        if (row.picture) appendStudyPicture(node, row.picture);
    }
    function appendStudyPicture(node, picture) {
        if (!picture || !/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(picture.src || '')) return;
        const doc=node.ownerDocument, outer=doc.createElement('span'),frame=doc.createElement('span'),img=doc.createElement('img');
        outer.className='study-picture';outer.style.cssText='display:block;margin:8px auto;text-align:center;line-height:0';
        frame.style.cssText='display:inline-block;position:relative;max-width:100%;line-height:0';
        img.src=picture.src;img.alt=picture.alt || 'Question picture';img.draggable=false;
        img.style.cssText='display:block;max-width:100%;width:auto;max-height:160px;height:auto;margin:auto;object-fit:contain';frame.append(img);
        const targets=(Array.isArray(picture.targets)?picture.targets:picture.target?[picture.target]:[]).slice(0,5).filter(target=>target&&[target.x,target.y].every(v=>Number.isFinite(v)&&v>=0&&v<=1));
        targets.forEach((target,i)=>{
            if(target.type==='arrow'){frame.insertAdjacentHTML('beforeend',arrowMarkup(target,targets.length>1?'ABCDE'[i]:''));return;}
            frame.insertAdjacentHTML('beforeend',targetMarkup(target,targets.length>1?'ABCDE'[i]:''));
        });
        if (targets.length) outer.style.padding='20px 40px';
        outer.append(frame);node.append(outer);
    }

    function pictureMarkup(picture, maxHeight = 160, sheetIndex) {
        if (!picture || !/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(picture.src || '')) return '';
        const targets=(Array.isArray(picture.targets)?picture.targets:picture.target?[picture.target]:[]).slice(0,10).filter(target=>target&&[target.x,target.y].every(value=>Number.isFinite(value)&&value>=0&&value<=1));
        const source = Number.isInteger(sheetIndex) ? 'data-sheet-index="'+sheetIndex+'"' : 'src="'+escapeHtml(picture.src)+'"';
        const marker=targets.map((target,i)=>target.type==='arrow'?arrowMarkup(target,targets.length>1?'ABCDEFGHIJ'[i]:''):targetMarkup(target,targets.length>1?'ABCDEFGHIJ'[i]:'')).join('');
        return '<span class="study-picture" style="display:block;margin:8px auto;text-align:center;line-height:0;padding:'+(targets.length?'20px 40px':'0')+'"><span style="display:inline-block;position:relative;max-width:100%;line-height:0"><img '+source+' alt="'+escapeHtml(picture.alt || 'Question picture')+'" style="display:block;max-width:100%;max-height:'+maxHeight+'px;width:auto;height:auto;margin:auto">'+marker+'</span></span>';
    }

    // Keep the original knowledge fields alongside the shared study/game fields.
    function fromKnowledgeDeck(deck, pathname = '') {
        if (deck?.format !== 'penina-knowledge-cards' || deck.version !== 1 || !Array.isArray(deck.cards)) throw new Error('One selected knowledge set could not be read.');
        if (deck.cards.some(card => Number.isInteger(card.picture?.src))) deck = normalizeDeck(deck);
        return deck.cards.map((card,index) => ({
            ...card, n:index+1, kind:'knowledge', sourceId:pathname+'#'+card.id,
            term:card.question, english:card.answer, hebrew:card.answer,
            alternativeAnswers:Object.fromEntries(Object.entries(card.distractors || {}).map(([language,answers])=>[language,{term:card.question,definition:card.answer,answers}]))
        }));
    }

    function safeFileName(value) {
        return String(value || 'Vocabulary Cards')
            .replace(/\.[^.]+$/, '')
            .replace(/[\\/:*?"<>|]+/g, '')
            .replace(/\s+/g, ' ')
            .trim() || 'Vocabulary Cards';
    }

    function normalizeRuns(value, runs) {
        const text = String(value || '');
        if (!Array.isArray(runs)) return [];
        const normalized = runs
            .map(run => ({ text: String(run && run.text || ''), bold: !!(run && run.bold) }))
            .filter(run => run.text);
        return normalized.map(run => run.text).join('') === text ? normalized : [];
    }

    function toCards(rows) {
        const displayValue = value => String(value === undefined || value === null ? '' : value).trim().toLowerCase() === 'n' ? '' : String(value || '');
        return rows.map((row, index) => ({
            n: index + 1,
            term: displayValue(row.term),
            hebrew: displayValue(row.hebrewTermTranslation),
            english: displayValue(row.englishTermTranslation),
            contextQuote: displayValue(row.contextQuote),
            contextQuoteRuns: normalizeRuns(displayValue(row.contextQuote), row.contextQuoteRuns),
            hebrewTranslation: displayValue(row.hebrewContextTranslation),
            hebrewTranslationRuns: normalizeRuns(displayValue(row.hebrewContextTranslation), row.hebrewContextTranslationRuns),
            englishTranslation: displayValue(row.englishContextTranslation),
            englishTranslationRuns: normalizeRuns(displayValue(row.englishContextTranslation), row.englishContextTranslationRuns),
            sourceHebrew: displayValue(row.hebrewCitation),
            sourceEnglish: displayValue(row.englishCitation),
            ...(row.alternativeAnswers ? { alternativeAnswers: row.alternativeAnswers } : {})
        }));
    }

    // Saved answers are tied to the exact term/definition the teacher reviewed.
    function practiceRows(cards, language) {
        const clean = value => typeof value === 'string' && value.trim().toUpperCase() !== 'N' ? value.trim() : '';
        const key = value => (typeof value==='string'?value.trim():'').normalize('NFKC').toLowerCase().replace(/[\u0591-\u05c7]/g, '').replace(/[^\p{L}\p{N}]/gu, '');
        return cards.flatMap((card, id) => {
            const saved = card.alternativeAnswers?.[language];
            const value=card.kind==='knowledge'?v=>typeof v==='string'?v.trim():'':clean;
            const term = value(card.term);
            const definition = value(card[language]) || value(card.english) || value(card.hebrew);
            if (!term || !definition || saved?.term !== term || saved?.definition !== definition
                || !Array.isArray(saved.answers) || (card.kind === 'knowledge' ? saved.answers.length < 1 || saved.answers.length > 5 : saved.answers.length !== 4)) return [];
            const answers = saved.answers.map(value), keys = answers.map(answer=>key(answer));
            if (new Set(keys).size !== answers.length || answers.some((answer, i) => !keys[i] || answer.length > 500
                || (card.kind !== 'knowledge' && keys[i] === key(term)) || keys[i] === key(definition))) return [];
            const questionFormatting = card.kind === 'knowledge' ? normalizeTextFormat(term,card.questionFormatting || card.textFormatting?.question) : null;
            return [{ id, term, definition, answers, ...(card.kind==='knowledge'?{kind:'knowledge',sourceId:card.sourceId,picture:card.picture,...(questionFormatting ? {questionFormatting} : {})}:{}), ...(card.studySet ? { studySet: card.studySet, studyDate: card.studyDate, studyWeight: card.studyWeight } : {}) }];
        });
    }

    // Dates are assigned by the server in the class's calendar timezone.
    function scheduleClassTerms(rows, random = Math.random) {
        const shuffle = values => {
            const result = values.slice();
            for (let i = result.length - 1; i > 0; i--) {
                const j = Math.floor(random() * (i + 1));
                [result[i], result[j]] = [result[j], result[i]];
            }
            return result;
        };
        if (!rows.some(row => row.studySet)) return shuffle(rows);
        const groups = new Map();
        for (const row of rows) {
            const key = row.studySet || 'ungrouped';
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(row);
        }
        if (groups.size === 1) return shuffle(rows);
        const pools = [...groups.values()].map(values => ({
            rows: shuffle(values), weight: [1, 2, 3].includes(values[0].studyWeight) ? values[0].studyWeight : 1
        }));
        const rounds = Math.max(...pools.map(pool => Math.ceil(pool.rows.length / pool.weight)));
        const result = [];
        for (let round = 0; round < rounds; round++) {
            const cycle = [];
            for (const pool of pools) {
                for (let i = 0; i < pool.weight; i++) cycle.push(pool.rows[(round * pool.weight + i) % pool.rows.length]);
            }
            result.push(...shuffle(cycle));
        }
        return result.map((row, id) => ({ ...row, id, scheduled: true }));
    }

    function makeClassGames(title, cards, options = {}) {
        const groups = Object.fromEntries(['english', 'hebrew'].map(language => [language, practiceRows(cards, language)]).filter(([, rows]) => rows.length));
        const allDisabled = ['quiz', 'lines', 'cards', 'asteroids', 'flappy', 'chomp', 'snowblaster'].every(id => (options.disabledGames || []).includes(id));
        if (allDisabled) Object.keys(groups).forEach(key => delete groups[key]);
        return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} — Gamify</title><style>body{font:16px Arial,sans-serif;background:#faf7ff;color:#241632;max-width:960px;margin:32px auto;padding:20px}button{border:1px solid #cab5e0;border-radius:12px;background:white;padding:12px;font:inherit}a{color:#7024b5}.games-dialog{box-sizing:border-box}${classHomeButtonStyles()}</style></head><body><a class="home-link" target="_blank" rel="noopener" href="${escapeHtml(options.homeUrl)}">${classHomeButtonContent()}</a><h1>${escapeHtml(title)} — Gamify!</h1><p>Practice across your class sets, using your teacher’s list emphasis.</p>${Object.keys(groups).length ? '<button id="gamify" type="button">Choose a game</button>' : '<p>No games are currently available for this class.</p>'}<script id="peninaClassConfig" type="application/json">${JSON.stringify({leaderboardUrl:options.leaderboardUrl,matchingUrl:options.matchingUrl}).replace(/</g, '\\u003c')}</script>${gamesMarkup(groups, options.disabledGames)}</body></html>`;
    }

    // Pure game state: no DOM, timers, or network. Also embedded in offline files.
    function createAsteroids(random = Math.random) {
        const width = 900, height = 500;
        const sizes = { large: { radius: 42, points: 20, next: 'medium' }, medium: { radius: 25, points: 50, next: 'small' }, small: { radius: 13, points: 100 } };
        const state = { width, height, score: 300, fuel: 0, jets: 0, thrustActive: false, wave: 1, hits: 0, correct: 0, incorrect: 0,
            phase: 'question', rocks: [], enemies: [], enemyShots: [], bullets: [], effects: [], cooldown: 0,
            ship: { x: width / 2, y: height / 2, vx: 0, vy: 0, angle: -Math.PI / 2, shield: 2 } };
        const wrap = (value, limit) => (value % limit + limit) % limit;
        function distance(a, b) {
            const { width, height } = state;
            const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
            return Math.hypot(Math.min(dx, width - dx), Math.min(dy, height - dy));
        }
        function rock(size, x, y) {
            const angle = random() * Math.PI * 2, speed = (size === 'large' ? 35 : size === 'medium' ? 55 : 80) + random() * 25;
            return { size, radius: sizes[size].radius, x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
                angle: random() * Math.PI * 2, spin: random() - .5,
                outline: Array.from({ length: 10 }, () => .75 + random() * .25) };
        }
        // Preserve positions and game progress when the visible flight area changes shape.
        function resize(newWidth, newHeight) {
            const { width, height } = state;
            if (width === newWidth && height === newHeight) return;
            for (const item of [state.ship, ...state.rocks, ...state.enemies, ...state.enemyShots, ...state.bullets, ...state.effects]) {
                item.x *= newWidth / width;
                item.y *= newHeight / height;
            }
            state.width = newWidth;
            state.height = newHeight;
        }
        function populate() {
            const { width, height } = state;
            state.enemyShots=[];
            if(state.wave>=2) for(let i=0;i<2+state.wave;i++) state.enemies.push({x:(40+i*170)*width/900,y:30,radius:18,kind:state.wave===2?'martian':'ship',cooldown:1+i*.35});
            for (let i = 0; i < Math.min(2 + state.wave, 7); i++) {
                // New waves arrive at the edge, away from the ship's starting position.
                state.rocks.push(rock('large', i % 2 ? random() * width : 20, i % 2 ? 20 : random() * height));
            }
        }
        function damage(cause) {
            const { width, height } = state;
            state.score = Math.max(0, state.score - 150);
            state.effects.push({x:state.ship.x,y:state.ship.y,points:-150,ttl:1});state.lastDamage={cause,number:(state.lastDamage?.number||0)+1};
            state.ship.x=width/2;state.ship.y=height/2;state.ship.vx=state.ship.vy=0;state.ship.shield=2;
            if (!state.score) state.phase='gameover';
        }
        function answer(correct) {
            if (state.phase !== 'question') return false;
            if (correct) { state.fuel = 10; state.jets = 5; state.thrustActive = false; state.correct++; state.phase = 'ready'; }
            else { state.score = Math.max(0,state.score-25); state.incorrect++; state.phase = state.score ? 'review' : 'gameover'; }
            return true;
        }
        function nextQuestion() {
            if (state.phase !== 'review') return false;
            state.phase = 'question'; return true;
        }
        function launch() {
            if (state.phase !== 'ready' && state.phase !== 'paused') return false;
            if (state.fuel <= 0 && !state.bullets.length) return false;
            if(state.phase==='ready')state.ship.shield=Math.max(state.ship.shield,3);
            state.phase = 'flying'; return true;
        }
        function pause() { if (state.phase === 'flying') state.phase = 'paused'; }
        function shoot() {
            if (state.phase !== 'flying' || state.fuel <= 0 || state.cooldown > 0) return false;
            const ship = state.ship, dx = Math.cos(ship.angle), dy = Math.sin(ship.angle);
            state.bullets.push({ x: ship.x + dx * 19, y: ship.y + dy * 19, vx: dx * 520 + ship.vx, vy: dy * 520 + ship.vy, ttl: 1.1 });
            state.fuel--; state.cooldown = .18; return true;
        }
        function tick(seconds, controls = {}) {
            const { width, height } = state;
            if (state.phase !== 'flying') return;
            // One press-and-hold is one jet burst; ask after the fifth burst is released.
            if (!controls.thrust && state.thrustActive && !state.jets) { state.thrustActive=false; state.phase='question'; return; }
            if (controls.thrust && !state.thrustActive) {
                if (!state.jets) { state.phase='question'; return; }
                state.jets--;
            }
            state.thrustActive=!!controls.thrust;
            const dt = Math.min(Math.max(seconds, 0), .035), ship = state.ship;
            state.cooldown = Math.max(0, state.cooldown - dt);
            ship.angle += ((controls.right ? 1 : 0) - (controls.left ? 1 : 0)) * 3.5 * dt;
            if (controls.thrust) { ship.vx += Math.cos(ship.angle) * 220 * dt; ship.vy += Math.sin(ship.angle) * 220 * dt; }
            const speed = Math.hypot(ship.vx, ship.vy);
            if (speed > 280) { ship.vx *= 280 / speed; ship.vy *= 280 / speed; }
            ship.vx *= Math.exp(-.5 * dt); ship.vy *= Math.exp(-.5 * dt);
            ship.x = wrap(ship.x + ship.vx * dt, width); ship.y = wrap(ship.y + ship.vy * dt, height);
            ship.shield = Math.max(0, ship.shield - dt);
            if (controls.fire) shoot();
            state.rocks.forEach(item => { item.x = wrap(item.x + item.vx * dt, width); item.y = wrap(item.y + item.vy * dt, height); item.angle += item.spin * dt; item.arming=Math.max(0,(item.arming||0)-dt); });
            state.bullets.forEach(bullet => { bullet.x += bullet.vx * dt; bullet.y += bullet.vy * dt; bullet.ttl -= dt; if(bullet.x<0||bullet.x>width||bullet.y<0||bullet.y>height)bullet.ttl=0; });
            for (const enemy of state.enemies) {
                const angle=Math.atan2(ship.y-enemy.y,ship.x-enemy.x), speed=enemy.kind==='martian'?55:32;
                enemy.x+=Math.cos(angle)*speed*dt;enemy.y+=Math.sin(angle)*speed*dt;
                if(enemy.kind==='ship' && (enemy.cooldown-=dt)<=0){
                    state.enemyShots.push({x:enemy.x,y:enemy.y,vx:Math.cos(angle)*170,vy:Math.sin(angle)*170,ttl:4});enemy.cooldown=2.1;
                }
            }
            state.enemyShots.forEach(shot=>{shot.x+=shot.vx*dt;shot.y+=shot.vy*dt;shot.ttl-=dt;if(!ship.shield&&shot.ttl>0&&shot.x>=0&&shot.x<=width&&shot.y>=0&&shot.y<=height&&Math.hypot(shot.x-ship.x,shot.y-ship.y)<14){shot.ttl=0;damage('Enemy fire');}});
            state.enemyShots=state.enemyShots.filter(shot=>shot.ttl>0&&shot.x>=0&&shot.x<=width&&shot.y>=0&&shot.y<=height);
            if(state.phase==='gameover')return;
            for (const bullet of state.bullets) {
                if (bullet.ttl <= 0) continue;
                const index = state.rocks.findIndex(item => Math.hypot(item.x-bullet.x,item.y-bullet.y) < item.radius + 3);
                if (index < 0) {
                    const enemyIndex=state.enemies.findIndex(enemy=>Math.hypot(enemy.x-bullet.x,enemy.y-bullet.y)<enemy.radius+3);
                    if(enemyIndex>=0){const enemy=state.enemies.splice(enemyIndex,1)[0];bullet.ttl=0;const points=enemy.kind==='martian'?125:200;state.score+=points;state.effects.push({x:enemy.x,y:enemy.y,points,ttl:.7});}
                    continue;
                }
                const hit = state.rocks.splice(index, 1)[0], spec = sizes[hit.size];
                bullet.ttl = 0; state.score += spec.points; state.hits++;
                state.effects.push({ x: hit.x, y: hit.y, points: spec.points, ttl: .7 });
                if (spec.next) for (let i = 0; i < 2; i++) state.rocks.push({...rock(spec.next, hit.x, hit.y),arming:.35});
            }
            state.bullets = state.bullets.filter(bullet => bullet.ttl > 0);
            state.effects = state.effects.filter(effect => (effect.ttl -= dt) > 0);
            if(state.phase==='gameover')return;
            if (!ship.shield && state.rocks.some(item => !item.arming && distance(item, ship) < item.radius + 10)) damage('Asteroid collision');
            if (!ship.shield && state.enemies.some(item=>distance(item,ship)<item.radius+10)) damage('Enemy collision');
            if(state.phase==='gameover')return;
            if (!state.rocks.length && !state.enemies.length) {
                if(state.wave===3){state.phase='won';return;}
                state.wave++; populate(); ship.shield=2;
            }
            // Let the last shot finish before freezing for the next vocabulary question.
            if (!state.fuel && !state.bullets.length) state.phase = 'question';
        }
        populate();
        return { state, answer, nextQuestion, launch, pause, shoot, tick, resize };
    }

    function mountGameReader(reader) {
        const pages = reader.querySelector('.asteroids-pages');
        const prev = reader.querySelector('[data-prev]'), next = reader.querySelector('[data-next]');
        let page = 0;
        function turnPage(index) {
            if (!reader.open || !pages.clientWidth) return;
            const count = Math.max(1, Math.ceil((pages.scrollWidth - 1) / pages.clientWidth));
            page = Math.max(0, Math.min(index, count - 1));
            pages.scrollLeft = page * pages.clientWidth;
            prev.disabled = page === 0;
            next.disabled = page === count - 1;
            reader.querySelector('[role=status]').textContent = (page + 1) + ' / ' + count;
        }
        prev.onclick = () => turnPage(page - 1);
        next.onclick = () => turnPage(page + 1);
        reader.querySelector('[data-return]').onclick = () => reader.close();
        pages.addEventListener('load', () => turnPage(page), true);
        new ResizeObserver(() => turnPage(page)).observe(pages);
        return function showPages(title, content) {
            reader.querySelector('h3').textContent = title;
            pages.replaceChildren(...content);
            reader.showModal();
            turnPage(0);
        };
    }

    function mountAsteroids({ board, rows, createEngine, setFeedback, setProgress, showReader }) {
        const doc = board.ownerDocument, game = createEngine(), state = game.state;
        board.innerHTML = `
<div class="asteroids-hud">
    <span>Score <b id="asteroidScore">300</b></span><span>Fuel cells <b id="asteroidFuel">0</b> / 10</span>
    <span>Jet bursts <b id="asteroidJets">0</b> / 5</span><span>Round <b id="asteroidWave">1</b></span>
    <button id="asteroidGuide" type="button">How to play</button><button id="asteroidPause" type="button" disabled>Pause</button>
</div>
<div class="asteroids-arena">
    <canvas id="asteroidCanvas" width="900" height="500" tabindex="0" aria-label="Asteroids play area. Left and right arrows turn, up arrow thrusts, space fires. Press P to pause."></canvas>
    <div id="asteroidOverlay" class="asteroids-overlay"><section id="asteroidQuestion" class="asteroids-question" aria-labelledby="asteroidQuestionTitle"></section></div>
    <div class="asteroids-corner"><button type="button" id="asteroidRead" hidden>Read full card</button></div>
</div>
<div class="asteroids-controls" aria-label="Spaceship controls">
    <button type="button" data-flight="left" aria-label="Turn left">↶ Left</button><button type="button" data-flight="thrust" aria-label="Thrust">↑ Thrust</button>
    <button type="button" data-flight="right" aria-label="Turn right">Right ↷</button><button type="button" data-flight="fire" aria-label="Fire">● Fire</button>
</div>
<div class="asteroids-navigation"><p class="asteroids-rules">You can also hold the buttons above.</p><div class="asteroids-actions"></div></div>
`;
        const find = id => board.querySelector('#' + id);
        const canvas = find('asteroidCanvas'), ctx = canvas.getContext('2d');
        const overlay = find('asteroidOverlay'), question = find('asteroidQuestion'), pause = find('asteroidPause');
        const keyboard = new Set(), pointers = new Map(), aborter = new AbortController();
        const listen = (target, type, handler) => target.addEventListener(type, handler, { signal: aborter.signal });
        let frame, stopped = false, previous = 0, deck = [], lastRow = null, seenPhase = '', damageSeen = 0;
        const stars = Array.from({ length: 80 }, (_, i) => ({ x: (i * 137.7 % 900) / 900, y: (i * 71.3 % 500) / 500 }));
        const arena = board.querySelector('.asteroids-arena'), read = find('asteroidRead');
        const reader = doc.getElementById('gameReader');
        function showPages(title, content) {
            if (state.phase === 'flying') showPause();
            showReader(title, content);
        }
        question.addEventListener('load', updateReadButton, {capture:true, signal:aborter.signal});
        read.onclick = () => {
            const term = question.querySelector('.asteroids-term').cloneNode(true);
            term.className = '';
            const choices = [...question.querySelectorAll('.asteroids-options button')].map((option, i) => {
                const row = el('p', ''), wording = el('bdi', option.textContent);
                row.append(String.fromCharCode(65 + i) + '. ', wording);
                return row;
            });
            const result = question.querySelector('.asteroids-result').textContent;
            if (result) choices.push(el('p', result));
            showPages('Question and answers', [term, ...choices]);
        };
        find('asteroidGuide').onclick = () => showPages('How to play', [
            el('p', doc.getElementById('gameHelp').textContent),
            el('p', 'Arrows or W/A/D to fly · Space to fire · P to pause. Each thrust press-and-hold uses one jet burst. Release the fifth burst to answer a new question.'),
            el('p', 'Large asteroid: 20 points · Medium: 50 · Small: 100 · Martian: 125 · Enemy ship: 200. Start with 300 points.'),
            el('p', doc.getElementById('gameProgress').textContent)
        ]);
        function fitArena() {
            const aspect = arena.clientWidth / arena.clientHeight;
            if (!(aspect > 0 && Number.isFinite(aspect))) return;
            // Keep the playable area constant and the artwork proportional on rotation.
            const w = Math.round(Math.sqrt(900 * 500 * aspect)), h = Math.round(w / aspect);
            if (canvas.width !== w || canvas.height !== h) {
                game.resize(w, h);
                canvas.width = w;
                canvas.height = h;
            }
        }
        function updateReadButton() {
            const items = question.querySelectorAll('.asteroids-term,.asteroids-options button,.asteroids-result');
            if (!overlay.hidden) fitCardLines(items, 10);
            read.hidden = overlay.hidden || !question.querySelector('.asteroids-term') ||
                !Array.from(items).some(node => node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1);
        }
        function shuffled(values) {
            const result = values.slice();
            for (let i = result.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [result[i], result[j]] = [result[j], result[i]]; }
            return result;
        }
        function clearControls() { keyboard.clear(); pointers.clear(); }
        function update() {
            find('asteroidScore').textContent = state.score;
            find('asteroidFuel').textContent = state.fuel;
            find('asteroidJets').textContent = state.jets;
            find('asteroidWave').textContent = state.wave;
            const progress = `${state.correct} correct answers · ${state.incorrect} incorrect · ${state.hits} asteroids hit`;
            setProgress(progress);
            if(state.lastDamage && state.lastDamage.number!==damageSeen){damageSeen=state.lastDamage.number;setFeedback(state.lastDamage.cause+' — −150 points. Shield restored briefly.');}
            pause.disabled = !['flying', 'paused'].includes(state.phase);
            pause.textContent = state.phase === 'paused' ? 'Resume' : 'Pause';
            board.querySelectorAll('[data-flight]').forEach(node => { node.disabled = state.phase !== 'flying'; });
        }
        function el(tag, text, className) {
            const node = doc.createElement(tag); node.textContent = text;
            if (className) node.className = className;
            return node;
        }
        function action(text, onClick) {
            const node = el('button', text, 'asteroids-continue'); node.type = 'button'; node.onclick = onClick; return node;
        }
        function resume() {
            if (!game.launch()) return;
            clearControls(); overlay.hidden = true; read.hidden = true; setFeedback(''); seenPhase = state.phase;
            update(); canvas.focus(); previous = 0;
        }
        function ask() {
            clearControls(); overlay.hidden = false; question.replaceChildren(); setFeedback('');
            if (!deck.length) {
                deck = rows.some(row => row.scheduled) ? rows.slice() : shuffled(rows);
                if (!rows.some(row => row.scheduled) && deck.length > 1 && deck[0].id === lastRow?.id) [deck[0], deck[1]] = [deck[1], deck[0]];
            }
            const row = deck.shift(); lastRow = row;
            const heading = el('h3', state.correct || state.incorrect ? 'Refuel: 10 shots and 5 jet bursts' : 'Answer a word to launch');
            heading.id = 'asteroidQuestionTitle'; heading.tabIndex = -1;
            const term = el('p', row.term, 'asteroids-term'); renderStudyQuestion(term,row);
            heading.setAttribute('aria-label', heading.textContent + '. Choose the correct definition.');
            const options = el('div', '', 'asteroids-options');
            const result = el('p', '', 'asteroids-result'); result.setAttribute('role', 'status');
            shuffled([row.definition, ...row.answers]).forEach((answer, index) => {
                const node = el('button', answer); node.type = 'button'; node.dir = 'auto'; node.dataset.letter = String.fromCharCode(65 + index);
                node.onclick = () => {
                    const correct = answer === row.definition;
                    if (!game.answer(correct)) return;
                    options.querySelectorAll('button').forEach(choice => {
                        choice.disabled = true;
                        if (choice.textContent === row.definition) choice.classList.add('correct');
                    });
                    if (!correct) node.classList.add('wrong');
                    if(state.phase==='gameover'){showEnd();update();return;}
                    if(correct){resume();setFeedback('Correct! 10 shots and 5 jet bursts. Fly!');return;}
                    const message = correct ? 'Correct! You earned 10 fuel cells.' : `Incorrect. −25 points. The correct answer is: ${row.definition}. No new fuel.`;
                    result.textContent = message;
                    const proceed = action('Next question', () => {
                        if (game.nextQuestion()) { ask(); update(); }
                    });
                    question.append(proceed); update(); updateReadButton(); proceed.focus({preventScroll:true});
                };
                options.append(node);
            });
            question.append(heading, term, options, result);
            update(); heading.focus({preventScroll:true}); updateReadButton();
        }
        function showPause() {
            game.pause(); clearControls();
            if (state.phase !== 'paused') return;
            overlay.hidden = false; read.hidden = true;
            const heading = el('h3', 'Paused'); heading.id = 'asteroidQuestionTitle';
            const resumeButton = action('Resume flight', resume);
            question.replaceChildren(heading, el('p', 'Your ship, score, and fuel cells are waiting.'), resumeButton);
            seenPhase = state.phase; update(); resumeButton.focus();
        }
        pause.onclick = () => state.phase === 'paused' ? resume() : showPause();
        const keys = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'thrust', KeyW: 'thrust', Space: 'fire' };
        listen(doc, 'keydown', event => {
            if (reader.open) return;
            if (event.code === 'KeyP' && ['flying', 'paused'].includes(state.phase) && !event.repeat) { event.preventDefault(); pause.click(); return; }
            // Keep Tab, button activation, and all question controls native.
            if (state.phase !== 'flying' || !keys[event.code] || event.target !== canvas) return;
            event.preventDefault(); keyboard.add(event.code);
            if(keys[event.code]==='fire'&&!event.repeat)game.shoot();
        });
        listen(doc, 'keyup', event => { keyboard.delete(event.code); });
        listen(canvas, 'blur', () => keyboard.clear());
        listen(window, 'blur', showPause);
        listen(doc, 'visibilitychange', () => { if (doc.hidden) showPause(); });
        board.querySelectorAll('[data-flight]').forEach(node => {
            listen(node, 'pointerdown', event => {
                if (state.phase !== 'flying' || event.button !== 0) return;
                event.preventDefault(); node.setPointerCapture(event.pointerId);
                pointers.set(event.pointerId, node.dataset.flight);if(node.dataset.flight==='fire')game.shoot();canvas.focus();
            });
            ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type => listen(node, type, event => pointers.delete(event.pointerId)));
            listen(node, 'click', event => {
                // Keyboard users can activate these controls as well as the canvas shortcuts.
                if (event.detail !== 0 || state.phase !== 'flying') return;
                if (node.dataset.flight === 'fire') game.shoot();
                else game.tick(.035, { [node.dataset.flight]: true });
                update();
            });
        });
        function draw(controls) {
            ctx.fillStyle = '#0c1026'; ctx.fillRect(0, 0, state.width, state.height);
            for (const star of stars) { ctx.fillStyle = '#c4c5ee88'; ctx.fillRect(star.x * state.width, star.y * state.height, 1.6, 1.6); }
            for (const rock of state.rocks) {
                ctx.save(); ctx.translate(rock.x, rock.y); ctx.rotate(rock.angle);
                ctx.beginPath(); rock.outline.forEach((scale, i) => {
                    const angle = i / rock.outline.length * Math.PI * 2, x = Math.cos(angle) * rock.radius * scale, y = Math.sin(angle) * rock.radius * scale;
                    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
                }); ctx.closePath(); ctx.fillStyle = '#292541'; ctx.fill(); ctx.strokeStyle = rock.size === 'small' ? '#ffec55' : '#b1a1e6'; ctx.lineWidth = 2; ctx.stroke(); ctx.restore();
            }
            ctx.fillStyle = '#ffec55';
            state.bullets.forEach(bullet => { ctx.beginPath(); ctx.arc(bullet.x, bullet.y, 3, 0, Math.PI * 2); ctx.fill(); });
            for(const enemy of state.enemies){
                ctx.save();ctx.translate(enemy.x,enemy.y);ctx.fillStyle=enemy.kind==='martian'?'#72f5a9':'#ff859c';
                ctx.beginPath();ctx.ellipse(0,0,enemy.kind==='martian'?15:23,12,0,0,Math.PI*2);ctx.fill();
                ctx.fillStyle='#11152f';ctx.fillRect(-8,-3,5,5);ctx.fillRect(3,-3,5,5);
                if(enemy.kind==='ship'){ctx.strokeStyle='#fff';ctx.strokeRect(-9,-17,18,9);}ctx.restore();
            }
            ctx.fillStyle='#ff718a';state.enemyShots.forEach(shot=>{ctx.beginPath();ctx.arc(shot.x,shot.y,4,0,Math.PI*2);ctx.fill();});
            const ship = state.ship;
            ctx.save(); ctx.translate(ship.x, ship.y); ctx.rotate(ship.angle);
            if (controls.thrust && state.phase === 'flying') {
                ctx.beginPath(); ctx.moveTo(-10, -5); ctx.lineTo(-24, 0); ctx.lineTo(-10, 5); ctx.fillStyle = '#ffc45c'; ctx.fill();
            }
            ctx.beginPath(); ctx.moveTo(17, 0); ctx.lineTo(-11, -10); ctx.lineTo(-6, 0); ctx.lineTo(-11, 10); ctx.closePath();
            ctx.fillStyle = '#8253d2'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
            if (ship.shield > 0) { ctx.beginPath(); ctx.arc(0, 0, 25, 0, Math.PI * 2); ctx.strokeStyle = '#73e4dd88'; ctx.stroke(); }
            ctx.restore();
            ctx.textAlign = 'center'; ctx.font = 'bold 24px system-ui';
            state.effects.forEach(effect => { ctx.fillStyle = '#ffec55'; ctx.fillText((effect.points>0?'+':'') + effect.points, effect.x, effect.y - (1 - effect.ttl) * 30); });
        }
        function showEnd() {
            clearControls();overlay.hidden=false;read.hidden=true;
            const won=state.phase==='won', heading=el('h3',won?'Congratulations captain!':'Game over');heading.id='asteroidQuestionTitle';heading.tabIndex=-1;
            question.replaceChildren(heading,el('p',`Final score: ${state.score}`));
            const config=doc.getElementById('peninaClassConfig');
            const settings=config?JSON.parse(config.textContent):{};
            if(won && settings.leaderboardUrl && window.location.protocol!=='file:'){
                const status=el('p','Saving score automatically…');question.append(status);
                const result={initials:board.dataset.initials,score:state.score,rounds:3,runId};
                fetch(settings.leaderboardUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(result)}).then(async response=>{const data=await response.json();if(!response.ok)throw new Error(data.error||'Could not save score.');status.textContent='Only the top three scores appear on the class board.';showBoard(data.scores);}).catch(error=>{status.textContent=error.message;});
            }
            heading.focus();
        }
        const runId = typeof crypto!=='undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
        function showBoard(scores) {
            const boardTitle = 'Class Asteroids board — Top 3 all time';
            const list = el('ol', '');
            for (const entry of scores.slice(0, 3)) {
                list.append(el('li', entry.initials + ' · ' + entry.score.toLocaleString() + ' points'));
            }
            const standings = scores.length ? list : el('p', 'Be the first captain on the board!');
            const leaderboard = el('section', '', 'asteroids-leaderboard');
            leaderboard.append(el('h3', boardTitle), standings);
            const openScores = action('Class scores', () => showPages(boardTitle, [standings.cloneNode(true)]));
            openScores.classList.add('asteroids-open-scores');
            question.append(leaderboard, openScores);
        }
        function animate(time) {
            if (stopped) return;
            const controls = {};
            keyboard.forEach(code => { controls[keys[code]] = true; }); pointers.forEach(control => { controls[control] = true; });
            game.tick(previous ? (time - previous) / 1000 : 0, controls); previous = time;
            if (state.phase === 'question' && seenPhase === 'flying') ask();
            if(['won','gameover'].includes(state.phase) && seenPhase!==state.phase)showEnd();
            seenPhase = state.phase;
            draw(controls); update();
            frame = requestAnimationFrame(animate);
        }
        if (!ctx) {
            board.replaceChildren(el('p', 'Asteroids needs a browser with canvas support. Please try another browser or choose a different practice game.'));
            return () => aborter.abort();
        }
        const surface = doc.getElementById('gameSurface');
        surface.classList.add('asteroids-active');
        function syncFlightFocus() {
            if (state.phase === 'flying' && !reader.open) canvas.focus({preventScroll:true});
        }
        // Includes the in-page fullscreen fallback.
        const viewChange = new MutationObserver(syncFlightFocus);
        viewChange.observe(surface, {attributes:true, attributeFilter:['class']});
        const resize = new ResizeObserver(() => { fitArena(); updateReadButton(); });
        resize.observe(arena); resize.observe(question);
        fitArena();
        ask(); seenPhase = state.phase; frame = requestAnimationFrame(animate);
        return () => {
            viewChange.disconnect(); resize.disconnect();
            if (reader.open) reader.close();
            surface.classList.remove('asteroids-active');
            stopped = true;
            cancelAnimationFrame(frame);
            clearControls();
            aborter.abort();
        };
    }

    // Embedded in each published or downloaded set; uses its reviewed answer choices.
    function mountChomp({ board, rows: vocabulary }) {
        board.innerHTML = "<div id=\"chomp-game\" aria-label=\"Chomp and Charge vocabulary game\">\n<style>\n#chomp-game{--cc-bg:light-dark(#fff4e6,#211934);--cc-panel:light-dark(#ffffff,#202c41);--cc-text:light-dark(#182b46,#edf3ff);--cc-muted:light-dark(#52647e,#b1c0d7);--cc-line:light-dark(#d7e1ef,#384863);--cc-blue:light-dark(#245cce,#8bb1ff);--cc-maze:light-dark(#f0eaff,#1d163a);--cc-wall:light-dark(#9872e5,#875adb);--cc-dot:light-dark(#516997,#b6c9ed);--cc-yellow:light-dark(#f3aa12,#ffcf49);--cc-pink:light-dark(#e84c91,#ff78b5);--cc-teal:light-dark(#159eaa,#4cdbcf);--cc-orange:light-dark(#e88422,#ffaf5f);font:16px/1.45 system-ui,sans-serif;color:var(--cc-text);max-width:660px;margin:auto;background:var(--cc-bg);border:1px solid var(--cc-line);border-radius:20px;overflow:hidden}\n#chomp-game *{box-sizing:border-box}#chomp-game header{padding:20px 22px 12px;display:flex;justify-content:space-between;align-items:center;gap:12px}#chomp-game h2{font-size:23px;letter-spacing:-.6px;margin:0;font-weight:600}#chomp-game .eyebrow{font-size:11px;letter-spacing:1.5px;color:var(--cc-muted);margin-bottom:4px}#chomp-game button{font:inherit;cursor:pointer;border:1px solid var(--cc-line);background:var(--cc-panel);color:var(--cc-text);border-radius:10px;min-height:44px;padding:9px 14px}#chomp-game button:disabled{opacity:.5;cursor:default}#chomp-game button:hover:not(:disabled){border-color:var(--cc-blue)}#chomp-game .primary{background:var(--cc-blue);color:light-dark(#fff,#12213b);border-color:transparent}#chomp-game .stats{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:0 22px 12px;font-size:13px}#chomp-game .stats b{font-weight:600}#chomp-game .energy{padding:0 22px 16px}#chomp-game .energy-label{display:flex;justify-content:space-between;font-size:12px;margin-bottom:7px;color:var(--cc-muted)}#chomp-game .track{height:7px;border-radius:8px;background:var(--cc-line);overflow:hidden}#chomp-game .fill{height:100%;background:linear-gradient(90deg,var(--cc-pink),var(--cc-yellow));width:0%}#chomp-game .arena{position:relative;margin:0 14px;background:var(--cc-maze);border-radius:12px;overflow:hidden;min-height:340px;display:grid;align-items:center}#chomp-game canvas{display:block;width:100%;height:auto;grid-area:1/1}#chomp-game .shade{position:relative;grid-area:1/1;align-self:stretch;display:grid;place-items:center;background:light-dark(#e9f0fcbb,#121e35bb);padding:12px}#chomp-game [hidden]{display:none!important}#chomp-game .dialog{width:100%;max-width:340px;background:var(--cc-panel);border:1px solid var(--cc-line);border-radius:16px;padding:20px;text-align:center;box-shadow:0 12px 32px #0002}#chomp-game .dialog h3{margin:2px 0 7px;font-size:16px;font-weight:500}#chomp-game .word{font-size:40px;line-height:1.3;margin:4px 0 14px}#chomp-game .choices{display:grid;grid-template-columns:1fr 1fr;gap:8px}#chomp-game .feedback{font-size:13px;margin:12px 0 0;color:var(--cc-muted)}#chomp-game .controls{padding:14px 22px 18px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}#chomp-game .hint{font-size:12px;color:var(--cc-muted);max-width:220px}#chomp-game .pad{display:flex;gap:5px}#chomp-game .pad button{padding:8px 12px}#chomp-game .legend{font-size:12px;color:var(--cc-muted);padding:0 22px 16px}#chomp-game .recap{font-size:14px;white-space:pre-line;margin:12px 0 16px}@media(max-width:420px){#chomp-game header{padding:16px 14px 12px}#chomp-game h2{font-size:20px}#chomp-game .dialog{padding:14px}#chomp-game .controls{padding:12px 14px}#chomp-game .hint{max-width:none}#chomp-game .arena{margin:0 8px}}\n#chomp-game .power-status{margin:0 14px 10px;padding:10px 12px;border-radius:10px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:13px;background:var(--cc-panel);color:var(--cc-text)}#chomp-game .power-status[data-active=\"true\"]{background:var(--cc-yellow);color:#241a08;font-weight:600}#chomp-game #cc-bonus{font-weight:600}\n#chomp-game .wrong-mark{font-size:72px;line-height:1;color:light-dark(#c12949,#ff819c);font-weight:600;margin:4px 0}#chomp-game .dialog[data-review=\"true\"] .feedback{font-size:24px;color:var(--cc-text);margin:10px 0}\n#chomp-game button{white-space:normal;overflow-wrap:anywhere}#chomp-game .word,#chomp-game .feedback{overflow-wrap:anywhere}#chomp-game .dialog{max-width:420px}#chomp-game .arena:has(.shade:not([hidden])){min-height:400px}#chomp-game .choices button{font-size:16px}#chomp-game .word{font-size:32px}#chomp-game .dialog[data-review=\"true\"] .feedback{font-size:20px}\n</style>\n<header><div><div class=\"eyebrow\">PENINA · VOCABULARY ARCADE</div><h2>Chomp &amp; Charge ✨</h2></div><button id=\"cc-pause\" disabled>Pause</button></header>\n<div class=\"stats\"><span>⭐ Score <b id=\"cc-score\">0</b></span><span>🍬 Dots <b id=\"cc-dots\">0 / 0</b></span><span>First try <b id=\"cc-accuracy\">—</b></span><span>❤️ Lives <b id=\"cc-lives\">3</b></span></div>\n<div class=\"energy\"><div class=\"energy-label\"><span id=\"cc-status\">Answer to power the maze</span><span id=\"cc-seconds\">0 / 8s</span></div><div class=\"track\" role=\"progressbar\" aria-label=\"Energy\" aria-valuemin=\"0\" aria-valuemax=\"100\" aria-valuenow=\"0\"><div class=\"fill\"></div></div></div>\n<div class=\"power-status\"><span id=\"cc-power\">⚡ Find a large dot to chase ghosts</span><span id=\"cc-bonus\" aria-live=\"polite\"></span></div><div class=\"arena\"><canvas width=\"570\" height=\"390\" role=\"img\" aria-label=\"Maze with collectible dots, four power pellets, two ghosts, and your yellow player\"></canvas><div class=\"shade\"><section class=\"dialog\" aria-label=\"Vocabulary question\"><div class=\"eyebrow\" id=\"cc-tag\">Answer to Enter Maze</div><h3 id=\"cc-prompt\" hidden></h3><div class=\"word\" dir=\"auto\"></div><div class=\"choices\"></div><div class=\"wrong-mark\" aria-label=\"Incorrect answer\" hidden>✕</div><p class=\"feedback\" aria-live=\"polite\"></p><div class=\"recap\" hidden></div><button class=\"primary\" id=\"cc-continue\" hidden>Enter the maze →</button></section></div></div>\n<div class=\"controls\"><div class=\"hint\">Move with arrow keys or WASD.<br>Clear every dot. Avoid the ghosts.</div><div class=\"pad\" aria-label=\"Movement\"><button aria-label=\"Move left\" data-dir=\"-1,0\">←</button><button aria-label=\"Move up\" data-dir=\"0,-1\">↑</button><button aria-label=\"Move down\" data-dir=\"0,1\">↓</button><button aria-label=\"Move right\" data-dir=\"1,0\">→</button></div></div>\n<div class=\"legend\">Dots +10 · Large dots +50 · Ghosts +200</div>\n</div>\n";
const root=board.querySelector('#chomp-game'), $=s=>root.querySelector(s), canvas=$('canvas'),ctx=canvas.getContext('2d');
if(!ctx){board.textContent='This game needs a browser with canvas support.';return ()=>{}}
const rows=['###################','#o.......#.......o#','#.##.###.#.###.##.#','#.................#','#.##.#.#####.#.##.#','#....#...#...#....#','####.###.#.###.####','#.................#','#.##.#.#####.#.##.#','#....#...#...#....#','#.######.#.######.#','#o...............o#','###################'];
const words=vocabulary.map(row=>[row.term,row.definition]);
const settings={charge:8};let reviewTime=0,score=0,ghostsEaten=0,bonusTime=0,dots,initial,player,ghosts,dir,next,energy,power,lives,mode,queue,question,qCount,attempts,correct,missed,failed,frameTime=0,moveClock=0,ghostClock=0,invulnerable=0;
const key=(x,y)=>x+','+y, walk=(x,y)=>rows[y]?.[x]!==undefined&&rows[y][x]!=='#';
function shuffle(a){for(let i=a.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function reset(){delete root.dataset.finished;reviewTime=0;score=0;ghostsEaten=0;bonusTime=0;$('#cc-bonus').textContent='';dots=new Map;rows.forEach((r,y)=>[...r].forEach((c,x)=>{if(c!== '#')dots.set(key(x,y),c==='o')}));player={x:9,y:11};dots.delete(key(9,11));initial=dots.size;ghosts=[{x:8,y:3,home:[8,3]},{x:10,y:7,home:[10,7]}];dir=[0,0];next=[0,0];energy=0;power=0;lives=3;queue=words.map((_,i)=>i);qCount=0;attempts=0;correct=0;missed=new Set;invulnerable=0;ask();draw()}
function hud(){ $('#cc-score').textContent=score;$('.power-status').setAttribute('data-active',power>0);$('#cc-power').textContent=power>0?'⚡ CHASE GHOSTS · '+power.toFixed(1)+'s'+(mode==='play'?'':' · paused'):'⚡ Find a large dot to chase ghosts'; $('#cc-dots').textContent=(initial-dots.size)+' / '+initial;$('#cc-lives').textContent=lives;$('#cc-accuracy').textContent=attempts?correct+' / '+attempts:'—';$('#cc-seconds').textContent=Math.ceil(energy)+' / '+settings.charge+'s';$('.fill').style.width=(energy/settings.charge*100)+'%';$('.track').setAttribute('aria-valuenow',Math.round(energy/settings.charge*100));$('#cc-pause').disabled=!['play','pause'].includes(mode);$('#cc-pause').textContent=mode==='pause'?'Resume':'Pause';$('#cc-status').textContent=mode==='play'?(power>0?'Power pellet! Chase the ghosts':'Collect dots · next question when energy runs out'):mode==='pause'?'Game paused':mode==='end'?'Round complete':qCount===1?'Answer to Enter Maze':'Maze paused · take your time';}
function ask(){$('.wrong-mark').hidden=true;$('.dialog').setAttribute('data-review','false');mode='question';energy=0;question=queue.shift();queue.push(question);qCount++;failed=false;$('.shade').hidden=false;$('.word').hidden=false;$('.choices').hidden=false;$('.recap').hidden=true;$('#cc-continue').hidden=true;$('#cc-tag').textContent=qCount===1?'Answer to Enter Maze':'CHARGE '+String(qCount).padStart(2,'0')+' · MAZE PAUSED';$('#cc-prompt').textContent='';$('#cc-prompt').hidden=true;renderStudyQuestion($('.word'),vocabulary[question]);$('.feedback').textContent='';$('.choices').replaceChildren();const answers=shuffle([words[question][1],...shuffle(vocabulary[question].answers.slice()).slice(0,3)]);answers.forEach(answer=>{const b=document.createElement('button');b.textContent=answer;b.onclick=()=>{if(mode!=='question')return;if(!failed){attempts++;if(answer===words[question][1])correct++;}if(answer!==words[question][1]){if(!failed){missed.add(question);queue.splice(2,0,question)}failed=true;mode='review';reviewTime=2;$('.choices').hidden=true;$('.wrong-mark').hidden=false;$('.dialog').setAttribute('data-review','true');$('#cc-tag').textContent='';$('.feedback').textContent='Correct Answer is: '+words[question][1];hud();return;}else{energy=settings.charge;mode='play';$('.shade').hidden=true;moveClock=0;ghostClock=0;hud();$('#cc-pause').focus();}hud()};b.dir='auto';$('.choices').append(b)});hud()}
$('#cc-continue').onclick=()=>{if(mode==='end'){reset();return}mode='play';$('.shade').hidden=true;moveClock=0;ghostClock=0;hud();$('#cc-pause').focus()};
function pause(){if(mode==='play'){mode='pause';$('.shade').hidden=false;$('#cc-tag').textContent='TAKE A BREATHER';$('#cc-prompt').hidden=false;$('#cc-prompt').textContent='Maze paused';$('.word').hidden=true;$('.choices').hidden=true;$('.feedback').textContent='Your energy and ghosts are paused.';$('#cc-continue').textContent='Resume playing →';$('#cc-continue').hidden=false;}else if(mode==='pause'){mode='play';$('.shade').hidden=true}hud()}
$('#cc-pause').onclick=pause;const onVisibility=()=>{if(document.hidden&&mode==='play')pause()};document.addEventListener('visibilitychange',onVisibility);
const directions={ArrowLeft:[-1,0],a:[-1,0],ArrowRight:[1,0],d:[1,0],ArrowUp:[0,-1],w:[0,-1],ArrowDown:[0,1],s:[0,1]};
root.addEventListener('keydown',e=>{if(mode==='play'&&directions[e.key]){e.preventDefault();next=directions[e.key]}});root.querySelectorAll('[data-dir]').forEach(b=>b.onclick=()=>{next=b.dataset.dir.split(',').map(Number)});
function end(won){mode='end';root.dataset.finished='true';$('.shade').hidden=false;$('#cc-tag').textContent=won?'MAZE COMPLETE':'ROUND COMPLETE';$('#cc-prompt').hidden=false;$('#cc-prompt').textContent=won?'🎉 Every dot collected!':'🌟 Ready for another run?';$('.word').hidden=true;$('.choices').hidden=true;$('.feedback').textContent='Vocabulary · '+correct+' of '+attempts+' correct on the first try';$('.recap').hidden=false;$('.recap').textContent='Score: '+score+' · Ghosts eaten: '+ghostsEaten+'\nDots collected: '+(initial-dots.size)+' / '+initial+(missed.size?'\nWords to revisit: '+[...missed].map(i=>words[i][0]+' = '+words[i][1]).join(' · '):'\nNo missed words this round.');$('#cc-continue').textContent='Play again';$('#cc-continue').hidden=false;hud()}
function collision(){if(invulnerable>0)return;for(const g of ghosts){if(g.x===player.x&&g.y===player.y){if(power>0){score+=200;ghostsEaten++;bonusTime=1.8;$('#cc-bonus').textContent='👻 +200!';[g.x,g.y]=g.home;invulnerable=.4;hud()}else{lives--;if(!lives){end(false);return}player={x:9,y:11};dir=[0,0];next=[0,0];ghosts.forEach(g=>[g.x,g.y]=g.home);invulnerable=2;ask();$('.feedback').textContent='A ghost caught you. Your dots are safe! Answer to recharge.';return}}}}
function step(dt){if(mode==='review'){if(document.hidden)return;reviewTime=Math.max(0,reviewTime-dt);if(reviewTime<=0){energy=settings.charge;mode='play';$('.shade').hidden=true;$('.wrong-mark').hidden=true;$('.dialog').setAttribute('data-review','false');moveClock=0;ghostClock=0;hud();$('#cc-pause').focus()}return}if(mode!=='play')return;bonusTime=Math.max(0,bonusTime-dt);if(!bonusTime)$('#cc-bonus').textContent='';energy=Math.max(0,energy-dt);power=Math.max(0,power-dt);invulnerable=Math.max(0,invulnerable-dt);if(energy===0){ask();return}moveClock+=dt;ghostClock+=dt;if(moveClock>=.26){moveClock%=.26;if(walk(player.x+next[0],player.y+next[1]))dir=next;if(walk(player.x+dir[0],player.y+dir[1])){player.x+=dir[0];player.y+=dir[1]}let k=key(player.x,player.y);if(dots.has(k)){if(dots.get(k)){power=5;score+=50}else{score+=10}dots.delete(k)}if(!dots.size){end(true);return}collision();if(mode!=='play')return}if(ghostClock>=.52){ghostClock%=.52;ghosts.forEach(g=>{let options=shuffle([[1,0],[-1,0],[0,1],[0,-1]].filter(([x,y])=>walk(g.x+x,g.y+y)));if(Math.random()<.65)options.sort((a,b)=>{const dist=d=>Math.abs(g.x+d[0]-player.x)+Math.abs(g.y+d[1]-player.y);return (dist(a)-dist(b))*(power>0?-1:1)});g.x+=options[0][0];g.y+=options[0][1]});collision()}hud()}
function draw(){const cs=getComputedStyle(root),color=n=>cs.getPropertyValue(n).trim();/* Resolve light-dark colors through an element before canvas use. */const probe=document.createElement('span');root.append(probe);const resolve=n=>{probe.style.color=color(n);return getComputedStyle(probe).color};const wall=resolve('--cc-wall'),dot=resolve('--cc-dot'),yellow=resolve('--cc-yellow'),blue=resolve('--cc-blue'),bg=resolve('--cc-panel'),pink=resolve('--cc-pink'),teal=resolve('--cc-teal'),orange=resolve('--cc-orange');probe.remove();ctx.clearRect(0,0,570,390);rows.forEach((r,y)=>[...r].forEach((c,x)=>{if(c==='#'){ctx.fillStyle=[wall,teal,blue][Math.floor(y/4)%3];ctx.beginPath();ctx.roundRect(x*30+3,y*30+3,24,24,6);ctx.fill()}}));dots.forEach((big,k)=>{const[x,y]=k.split(',').map(Number);ctx.fillStyle=big?yellow:[pink,orange,teal][(x+y)%3];ctx.beginPath();ctx.arc(x*30+15,y*30+15,big?6:2.4,0,Math.PI*2);ctx.fill()});const angle=dir[0]<0?Math.PI:dir[1]<0?-Math.PI/2:dir[1]>0?Math.PI/2:0;ctx.save();if(power>0){ctx.shadowColor=yellow;ctx.shadowBlur=20;ctx.strokeStyle=yellow;ctx.lineWidth=3;ctx.beginPath();ctx.arc(player.x*30+15,player.y*30+15,14,0,Math.PI*2);ctx.stroke()}ctx.fillStyle=yellow;ctx.beginPath();ctx.moveTo(player.x*30+15,player.y*30+15);ctx.arc(player.x*30+15,player.y*30+15,11,angle+.35,angle+Math.PI*2-.35);ctx.closePath();ctx.fill();ctx.restore();if(invulnerable>0){ctx.strokeStyle=blue;ctx.lineWidth=2;ctx.beginPath();ctx.arc(player.x*30+15,player.y*30+15,14,0,Math.PI*2);ctx.stroke()}ghosts.forEach((g,i)=>{let x=g.x*30+15,y=g.y*30+15;ctx.fillStyle=power>0?blue:[pink,teal][i%2];ctx.beginPath();ctx.arc(x,y-2,10,Math.PI,0);ctx.lineTo(x+10,y+10);ctx.lineTo(x+5,y+6);ctx.lineTo(x,y+10);ctx.lineTo(x-5,y+6);ctx.lineTo(x-10,y+10);ctx.closePath();ctx.fill();ctx.fillStyle=bg;ctx.beginPath();ctx.arc(x-4,y-2,3,0,7);ctx.arc(x+4,y-2,3,0,7);ctx.fill();ctx.fillStyle=wall;ctx.fillRect(x-4,y-3,2,3);ctx.fillRect(x+4,y-3,2,3)})}
let stopped=false,frame;reset();let renderClock=0;function tick(t){if(stopped||!root.isConnected)return;const dt=Math.min((t-frameTime)/1000,.1);frameTime=t;step(dt);renderClock+=dt;if(renderClock>.07){draw();renderClock=0}frame=requestAnimationFrame(tick)}frame=requestAnimationFrame(tick);

return ()=>{stopped=true;cancelAnimationFrame(frame);document.removeEventListener('visibilitychange',onVisibility)};
    }

    // Serialized into downloaded HTML so all games also work offline.
    function mountFlappy({ board, rows }) {
        board.innerHTML = "<div id=\"fv-demo\">\n<style>\n#fv-demo{--paper:light-dark(#fffdf7,#202922);--ink:light-dark(#173b30,#eff8ee);--soft:light-dark(#e8efe3,#34473b);--sky:light-dark(#d9f2f3,#173d45);--green:light-dark(#398451,#65a578);--gate:light-dark(#fffef9,#263f35);--accent:light-dark(#205b42,#bce5bd);--on:light-dark(#ffffff,#163b2b);--yellow:light-dark(#ffd447,#f2c544);--wing:light-dark(#edab22,#c99524);--beak:light-dark(#ed792a,#f5a04c);--eye:light-dark(#1a322a,#182e26);--red:light-dark(#ac2e35,#ffadb0);font:16px/1.4 ui-rounded,system-ui,sans-serif;color:var(--ink)}\n#fv-demo *{box-sizing:border-box}#fv-demo .game{background:var(--paper);border:1px solid var(--soft);border-radius:20px;overflow:hidden}#fv-demo h2,#fv-demo p{margin:0}#fv-demo .header,#fv-demo .hud,#fv-demo .toolbar,#fv-demo .actions{padding:14px 20px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}#fv-demo .header{border-bottom:1px solid var(--soft)}#fv-demo .kicker{font-size:12px;letter-spacing:.1em;font-weight:700}#fv-demo h2{font-size:24px;font-weight:800}#fv-demo .preview{font-size:12px;padding:6px 10px;background:var(--soft);border-radius:20px}#fv-demo .hud{align-items:flex-start}#fv-demo .score{font-size:44px;line-height:1.1;font-weight:850;font-variant-numeric:tabular-nums}#fv-demo .lives{text-align:right}#fv-demo .hearts{color:var(--red);font-size:30px;font-weight:800;letter-spacing:4px}#fv-demo .clue{padding:8px 20px 18px;min-height:116px}#fv-demo .definition{font-size:clamp(25px,4.2vw,34px);font-weight:800;line-height:1.2;margin-top:5px}#fv-demo button{font:inherit;font-weight:700;color:var(--ink);background:var(--soft);border:0;border-radius:11px;padding:11px 16px;min-height:44px;cursor:pointer}#fv-demo button.primary,#fv-demo button[aria-pressed=\"true\"]{background:var(--accent);color:var(--on)}#fv-demo button:disabled{opacity:.45;cursor:default}#fv-demo .speeds{display:flex;align-items:center;gap:6px}#fv-demo .bonus{font-weight:700}#fv-demo .toolbar{padding-top:0}#fv-demo .world{height:436px;position:relative;background:var(--sky);overflow:hidden;touch-action:manipulation;user-select:none}#fv-demo .cloud{position:absolute;font-size:72px;color:var(--gate);opacity:.65;pointer-events:none}#fv-demo .hill{position:absolute;bottom:-95px;width:75%;height:140px;border-radius:50%;background:var(--green);opacity:.2}#fv-demo .bird{position:absolute;left:17%;top:187px;width:74px;height:58px;z-index:4;pointer-events:none;transform-origin:center}#fv-demo .bird-body{position:absolute;inset:4px 8px 3px 0;border-radius:50% 52% 48% 45%;background:var(--yellow);box-shadow:inset 0 -6px 0 var(--wing)}#fv-demo .eye{position:absolute;right:15px;top:13px;width:10px;height:13px;border-radius:50%;background:var(--eye)}#fv-demo .beak{position:absolute;right:0;top:29px;width:19px;height:13px;background:var(--beak);border-radius:0 80% 70% 0}#fv-demo .wing{position:absolute;left:7px;top:27px;width:37px;height:24px;background:var(--wing);border-radius:65% 25% 70% 40%;transform-origin:85% 25%;transform:rotate(-25deg)}#fv-demo .flying .wing{animation:fv-flap .24s ease-in-out infinite alternate}#fv-demo .tail{position:absolute;left:-6px;top:25px;width:16px;height:20px;background:var(--wing);transform:rotate(-25deg);border-radius:3px 2px 3px 15px}@keyframes fv-flap{from{transform:rotate(-65deg) scaleY(.7)}to{transform:rotate(45deg) scaleY(1)}}#fv-demo .gate{position:absolute;left:72%;top:0;bottom:0;width:145px}#fv-demo .pipe{position:absolute;width:100%;background:var(--green);border-left:8px solid color-mix(in srgb,var(--gate) 20%,transparent);border-right:8px solid color-mix(in srgb,var(--ink) 12%,transparent);border-radius:7px}#fv-demo .p1{top:0;height:28px;border-radius:0 0 7px 7px}#fv-demo .p2{top:140px;height:24px}#fv-demo .p3{top:276px;height:24px}#fv-demo .p4{top:412px;bottom:0;border-radius:7px 7px 0 0}#fv-demo .answer{position:absolute;width:100%;height:112px;display:flex;align-items:center;justify-content:center;background:var(--gate);color:var(--ink);font-size:25px;font-weight:800;border:2px dashed var(--green);border-radius:9px}#fv-demo .a{top:28px}#fv-demo .b{top:164px}#fv-demo .c{top:300px}#fv-demo .overlay{position:absolute;inset:0;z-index:6;background:var(--paper);padding:24px;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:16px;text-align:center}#fv-demo .overlay h2{font-size:30px}#fv-demo .overlay .big{font-size:46px;font-weight:850}#fv-demo .words{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}#fv-demo .word{padding:7px 10px;background:var(--soft);border-radius:9px}#fv-demo .feedback{padding:12px 20px;background:var(--soft);min-height:64px}#fv-demo .rules,#fv-demo .submitted{padding:0 20px 15px;font-size:14px}#fv-demo .submitted{font-weight:700}#fv-demo .meter{height:5px;background:var(--soft)}#fv-demo .meter span{height:100%;display:block;background:var(--accent);width:0;transition:width .2s}#fv-demo .recall{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}#fv-demo input{font:inherit;min-width:0;width:180px;padding:11px;border:1px solid var(--green);border-radius:9px;background:var(--paper);color:var(--ink)}#fv-demo [hidden]{display:none!important}@media(max-width:450px){#fv-demo .header,#fv-demo .hud,#fv-demo .toolbar,#fv-demo .actions{padding-left:12px;padding-right:12px}#fv-demo .gate{width:114px}#fv-demo .answer{font-size:22px}#fv-demo .bird{left:7%}#fv-demo .clue{padding-left:12px;padding-right:12px}#fv-demo .actions{gap:7px}#fv-demo .actions button{padding:11px 12px}}@media(prefers-reduced-motion:reduce){#fv-demo .flying .wing{animation-duration:.6s}}\n#fv-demo{--hawk:light-dark(#946345,#c5966d);--feather:light-dark(#66432f,#91674a);--chest:light-dark(#e9c99d,#e4be8e)}\n#fv-demo .bird-body{inset:12px 7px 9px 0;background:var(--hawk);border-radius:55% 55% 45% 45%;box-shadow:inset 0 -12px 0 var(--chest)}\n#fv-demo .eye{top:18px;right:16px;width:9px;height:10px}\n#fv-demo .beak{top:27px;height:17px;clip-path:polygon(0 0,100% 15%,80% 100%,63% 54%,0 55%)}\n#fv-demo .tail{left:-13px;top:21px;width:27px;height:24px;background:var(--feather);clip-path:polygon(0 0,100% 35%,100% 65%,0 100%,15% 50%)}\n#fv-demo .wing{left:-27px;top:10px;width:91px;height:49px;background:var(--feather);border-radius:0;transform-origin:80% 65%;clip-path:polygon(83% 66%,100% 47%,73% 28%,14% 0,18% 18%,0 11%,10% 31%,0 32%,16% 49%,6% 52%,28% 71%,15% 74%,44% 89%,62% 92%);transform:rotate(35deg)}\n#fv-demo .wing-back{left:-16px;top:3px;background:var(--hawk);transform:rotate(65deg) scale(.92);opacity:.85}\n#fv-demo .flying .wing{animation:fv-hawk-flap .34s ease-in-out infinite alternate}\n#fv-demo .flying .wing-back{animation:fv-hawk-back .34s ease-in-out infinite alternate}\n@keyframes fv-hawk-flap{from{transform:rotate(58deg) scaleY(1)}to{transform:rotate(-52deg) scaleY(.8)}}\n@keyframes fv-hawk-back{from{transform:rotate(77deg) scale(.92)}to{transform:rotate(-35deg) scale(.92,.7)}}\n#fv-demo .pipe{left:20%;width:60%;border-left-width:4px;border-right-width:4px;border-radius:4px}\n#fv-demo .p2{top:124px;height:32px}#fv-demo .p3{top:280px;height:32px}\n#fv-demo .answer{height:124px}#fv-demo .a{top:0}#fv-demo .b{top:156px}#fv-demo .c{top:312px;height:124px}\n@media(prefers-reduced-motion:reduce){#fv-demo .flying .wing{animation-duration:.65s}}\n#fv-demo .bird-picker{padding:16px 20px 4px}\n#fv-demo .bird-options{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:9px}\n#fv-demo .bird-choice{padding:8px 4px 10px;background:var(--soft);color:var(--ink);border:2px solid transparent}\n#fv-demo .bird-choice[aria-pressed=\"true\"]{background:var(--soft);color:var(--ink);border-color:var(--accent)}\n#fv-demo .bird-preview{display:block;position:relative;height:100px;overflow:hidden}\n#fv-demo .bird-preview .bird{left:calc(50% - 33px);top:27px;transform:scale(.70)}\n#fv-demo .bird-name{display:block;font-size:15px;font-weight:800}\n#fv-demo .bird-choice .selection{display:block;font-size:12px;font-weight:400;min-height:17px}\n#fv-demo .bird{--plume:light-dark(#3587d6,#5ba4e9);--plume-dark:light-dark(#175392,#2d6eac);--belly:light-dark(#e5f4ff,#dfedfa);--face:light-dark(#f8fcff,#eef6fc)}\n#fv-demo .bird .bird-body{inset:8px 8px 3px 0;background:var(--plume);border-radius:55% 58% 45% 46%;box-shadow:inset 0 -15px 0 var(--belly)}\n#fv-demo .bird .bird-body:before{content:'';position:absolute;right:1px;top:-17px;width:32px;height:27px;background:var(--plume);clip-path:polygon(0 100%,22% 32%,36% 61%,59% 0,100% 100%)}\n#fv-demo .bird .bird-body:after{content:'';position:absolute;right:0;top:10px;width:23px;height:24px;border-radius:55% 45% 55% 50%;background:var(--face)}\n#fv-demo .bird .eye{top:20px;right:17px;width:9px;height:10px;background:var(--eye);box-shadow:inset 2px 2px 0 var(--face)}\n#fv-demo .bird .beak{top:30px;background:var(--eye);height:12px;clip-path:polygon(0 0,100% 50%,0 100%)}\n#fv-demo .bird .wing{left:3px;top:23px;width:50px;height:26px;background:repeating-linear-gradient(12deg,var(--plume-dark) 0 9px,var(--plume) 9px 15px);clip-path:polygon(85% 80%,100% 52%,75% 29%,10% 0,18% 24%,0 15%,16% 42%,2% 40%,22% 67%,13% 69%,49% 94%,70% 95%)}\n#fv-demo .bird .wing-back{left:8px;top:16px;opacity:.7}\n#fv-demo .bird .tail{left:-22px;top:33px;width:35px;height:23px;background:var(--plume-dark);clip-path:polygon(0 0,100% 25%,100% 70%,8% 100%,22% 50%)}\n#fv-demo .bird[data-bird=\"cardinal\"]{--plume:light-dark(#e14644,#ec6761);--plume-dark:light-dark(#a62b3e,#bd3a49);--belly:light-dark(#ef7770,#f39283);--face:light-dark(#3b3037,#3a3036)}\n#fv-demo .bird[data-bird=\"cardinal\"] .bird-body{inset:10px 7px 5px 0;border-radius:65% 60% 42% 45%;box-shadow:inset 0 -10px 0 var(--belly)}\n#fv-demo .bird[data-bird=\"cardinal\"] .bird-body:before{top:-22px;right:5px;height:33px;width:30px;clip-path:polygon(0 100%,37% 0,100% 100%)}\n#fv-demo .bird[data-bird=\"cardinal\"] .eye{background:var(--gate);box-shadow:none;width:7px;height:7px;top:21px}\n#fv-demo .bird[data-bird=\"cardinal\"] .beak{background:var(--beak);width:20px;height:17px;top:27px}\n#fv-demo .bird[data-bird=\"cardinal\"] .wing{width:53px;height:23px;clip-path:polygon(85% 86%,100% 54%,73% 30%,0 0,12% 35%,3% 32%,26% 66%,18% 63%,46% 90%,67% 100%)}\n#fv-demo .bird[data-bird=\"cardinal\"] .tail{width:43px;height:17px;left:-29px;top:32px;clip-path:polygon(0 0,100% 20%,100% 80%,0 100%)}\n#fv-demo .bird[data-bird=\"owl\"]{--plume:light-dark(#e4e9ec,#d7e1e8);--plume-dark:light-dark(#96a6b6,#91a3b5);--belly:light-dark(#ffffff,#f1f4f6);--face:light-dark(#ffffff,#f1f4f6)}\n#fv-demo .bird[data-bird=\"owl\"] .bird-body{inset:0 7px 0 0;border-radius:46% 46% 44% 44%;box-shadow:inset 0 -12px 0 var(--belly)}\n#fv-demo .bird[data-bird=\"owl\"] .bird-body:before{top:5px;left:7px;width:46px;height:32px;border-radius:50%;clip-path:none;background:var(--face)}\n#fv-demo .bird[data-bird=\"owl\"] .bird-body:after{top:12px;right:12px;width:17px;height:17px;border-radius:50%;background:var(--yellow);box-shadow:-23px 0 0 var(--yellow)}\n#fv-demo .bird[data-bird=\"owl\"] .eye{top:16px;right:24px;width:7px;height:10px;box-shadow:-23px 0 0 var(--eye);background:var(--eye)}\n#fv-demo .bird[data-bird=\"owl\"] .beak{top:30px;right:32px;width:10px;height:13px;background:var(--beak);clip-path:polygon(0 0,100% 0,50% 100%)}\n#fv-demo .bird[data-bird=\"owl\"] .wing{width:50px;height:32px;left:3px;top:24px;border-radius:75% 15% 65% 25%;clip-path:polygon(100% 30%,75% 10%,20% 0,0 10%,12% 25%,1% 32%,16% 44%,4% 52%,23% 66%,17% 75%,48% 95%,72% 100%);background:repeating-linear-gradient(15deg,var(--plume) 0 12px,var(--plume-dark) 12px 16px)}\n#fv-demo .bird[data-bird=\"owl\"] .wing-back{left:10px;top:17px}\n#fv-demo .bird[data-bird=\"owl\"] .tail{width:23px;height:18px;left:7px;top:44px;background:var(--plume-dark)}\n@media(max-width:450px){#fv-demo .bird-picker{padding:12px 10px 0}#fv-demo .bird-options{gap:5px}#fv-demo .bird-preview .bird{transform:scale(.65)}#fv-demo .bird-name{font-size:13px}}\n#fv-demo .world .bird{transform:scale(.65)}\n#fv-demo .answer{font-size:18px;padding:6px;overflow-wrap:anywhere;text-align:center;line-height:1.2}#fv-demo .overlay{overflow:auto;justify-content:safe center}#fv-demo .definition{overflow-wrap:anywhere}#fv-demo .answer.long{font-size:14px}#fv-demo .answer.very-long{font-size:12px;overflow:auto}#fv-demo .submission{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}\n#fv-demo .header{display:none}\n#fv-demo .bird-picker{padding:6px 12px}\n#fv-demo .bird-picker summary{font-weight:700;min-height:28px}\n#fv-demo .bird-options{margin-top:4px}\n#fv-demo .bird-preview{height:56px}\n#fv-demo .bird-preview .bird{top:4px;transform:scale(.6)}\n#fv-demo .bird-choice{padding:2px 4px}\n#fv-demo .bird-choice .selection{display:none}\n#fv-demo .hud{padding:4px 12px;align-items:center}\n#fv-demo .hud>div{display:flex;align-items:center;gap:8px}\n#fv-demo .score{font-size:30px}\n#fv-demo .hearts{font-size:23px}\n#fv-demo .toolbar{padding:4px 12px;gap:6px}\n#fv-demo .clue{min-height:0;padding:6px 12px 9px}\n#fv-demo .definition{font-size:28px;margin-top:2px}\n#fv-demo button{padding:6px 12px}\n#fv-demo .feedback{min-height:0;padding:5px 12px;font-size:14px}\n#fv-demo .actions{padding:6px 12px;gap:6px}\n#fv-demo .rules,#fv-demo .submitted{padding:4px 12px;font-size:12px}\n#fv-demo .rules summary{min-height:28px}\n#fv-demo .aim{position:absolute;left:0;width:20px;height:20px;transform:translate(-50%,-50%);border:3px solid var(--red);background:var(--gate);border-radius:50%;z-index:2;pointer-events:none}\n#fv-demo .aim:after{content:'';position:absolute;inset:4px;border-radius:50%;background:var(--red)}\n#fv-demo .aim-a{top:62px}#fv-demo .aim-b{top:218px}#fv-demo .aim-c{top:374px}\n\n\n\n\n</style>\n<section class=\"game\" aria-label=\"Flappy Vocab playable concept\">\n<div class=\"header\"><div><div class=\"kicker\">GAMIFY / VOCAB ARCADE</div><h2>Flappy Vocab</h2></div><span class=\"preview\">Class vocabulary</span></div>\n<details class=\"bird-picker\" id=\"fv-picker\" open><summary id=\"fv-bird-label\">Choose your bird</summary><div class=\"bird-options\" aria-label=\"Bird choices\">\n<button type=\"button\" class=\"bird-choice\" data-choice=\"bluejay\" aria-pressed=\"true\"><span class=\"bird-preview\" aria-hidden=\"true\"><span class=\"bird flying\" data-bird=\"bluejay\"><span class=\"wing wing-back\"></span><span class=\"tail\"></span><span class=\"bird-body\"></span><span class=\"eye\"></span><span class=\"beak\"></span><span class=\"wing\"></span></span></span><span class=\"bird-name\">Blue Jay</span><span class=\"selection\">Selected</span></button>\n<button type=\"button\" class=\"bird-choice\" data-choice=\"cardinal\" aria-pressed=\"false\"><span class=\"bird-preview\" aria-hidden=\"true\"><span class=\"bird flying\" data-bird=\"cardinal\"><span class=\"wing wing-back\"></span><span class=\"tail\"></span><span class=\"bird-body\"></span><span class=\"eye\"></span><span class=\"beak\"></span><span class=\"wing\"></span></span></span><span class=\"bird-name\">Cardinal</span><span class=\"selection\">Choose</span></button>\n<button type=\"button\" class=\"bird-choice\" data-choice=\"owl\" aria-pressed=\"false\"><span class=\"bird-preview\" aria-hidden=\"true\"><span class=\"bird flying\" data-bird=\"owl\"><span class=\"wing wing-back\"></span><span class=\"tail\"></span><span class=\"bird-body\"></span><span class=\"eye\"></span><span class=\"beak\"></span><span class=\"wing\"></span></span></span><span class=\"bird-name\">Snowy Owl</span><span class=\"selection\">Choose</span></button>\n</div></details>\n<div class=\"hud\"><div><div class=\"kicker\">YOUR SCORE</div><div class=\"score\" id=\"fv-score\">0</div></div><div class=\"lives\"><div class=\"kicker\" id=\"fv-lives-label\">3 LIVES</div><div class=\"hearts\" id=\"fv-lives\" aria-label=\"3 lives remaining\">♥♥♥</div></div></div>\n<div class=\"toolbar\"><div class=\"speeds\" aria-label=\"Flight speed\"><span>Speed</span><button type=\"button\" data-speed=\"1\" aria-pressed=\"true\">1x</button><button type=\"button\" data-speed=\"2\" aria-pressed=\"false\">2x</button><button type=\"button\" data-speed=\"3\" aria-pressed=\"false\">3x</button></div><span class=\"bonus\" id=\"fv-bonus\">Correct: +100</span></div>\n<div class=\"clue\"><div class=\"kicker\" id=\"fv-round\">ROUND 1 / 3 · WORD 1 / 5</div><p class=\"definition\" id=\"fv-clue\">Choose your bird and start flying.</p></div>\n<div class=\"world\" id=\"fv-world\" aria-label=\"Flight area. Tap or press Space to flap upward; release to fall.\">\n<span class=\"cloud\" style=\"left:6%;top:20px\">☁</span><span class=\"cloud\" style=\"left:42%;top:245px\">☁</span><div class=\"hill\" style=\"left:-15%\"></div><div class=\"hill\" style=\"right:-20%;bottom:-85px\"></div>\n<div class=\"bird flying\" id=\"fv-bird\" aria-hidden=\"true\"><div class=\"wing wing-back\"></div><div class=\"tail\"></div><div class=\"bird-body\"></div><div class=\"eye\"></div><div class=\"beak\"></div><div class=\"wing\"></div></div>\n<div class=\"gate\" id=\"fv-gate\"><span class=\"aim aim-a\" aria-hidden=\"true\"></span><div class=\"answer a\" id=\"fv-a\">Choice 1</div><div class=\"pipe p2\"></div><span class=\"aim aim-b\" aria-hidden=\"true\"></span><div class=\"answer b\" id=\"fv-b\">Choice 2</div><div class=\"pipe p3\"></div><span class=\"aim aim-c\" aria-hidden=\"true\"></span><div class=\"answer c\" id=\"fv-c\">Choice 3</div></div>\n<div class=\"overlay\" id=\"fv-overlay\"><h2>Three paths. One right word.</h2><div class=\"words\">3 rounds · 5 words each · 3 lives total.</div><p>Correct: +100 / +200 / +300<br>Green pipe: −50 · Wrong word: −100<br>Each mistake costs one of your 3 lives.</p><button type=\"button\" class=\"primary\" id=\"fv-start\">Start flying →</button></div>\n</div>\n<div class=\"meter\"><span id=\"fv-progress\"></span></div>\n<div class=\"feedback\" id=\"fv-feedback\" aria-live=\"polite\">Tap or press Space for a small wingbeat. Aim the bird’s body at the matching word; wings can overlap the edges.</div>\n<div class=\"actions\"><button type=\"button\" class=\"primary\" id=\"fv-flap\" disabled>Flap ↑ / Space</button><button type=\"button\" id=\"fv-pause\" disabled>Pause</button></div>\n<details class=\"rules\"><summary>Scoring rules</summary>1x = +100 · 2x = +200 · 3x = +300 per correct answer. Lowest speed used for that word sets its bonus. Completed runs save automatically. Only the top three scores are listed.</details>\n<div class=\"submitted\" id=\"fv-submitted\" aria-live=\"polite\">Your completed score saves automatically. Only the top three appear on the class board.</div>\n</section>\n</div>";

const root=board.querySelector('#fv-demo'),el=id=>root.querySelector('#fv-'+id);
const ROUND_COUNT=3,WORDS_PER_ROUND=5;
const words=Array.from({length:ROUND_COUNT*WORDS_PER_ROUND},(_,i)=>{const row=rows[i%rows.length];return {word:row.definition,clue:row.term,example:row.term+' — '+row.definition,answers:row.answers,picture:row.picture,questionFormatting:row.questionFormatting};});
let destroyed=false,runId='',submitting=false,roundTimer=null;
const abort=new AbortController();
const config=document.getElementById('peninaClassConfig');
const settings=config?JSON.parse(config.textContent):{};
let scoreUrl='';
if(settings.leaderboardUrl&&window.location.protocol!=='file:'){const url=new URL(settings.leaderboardUrl,window.location.href);url.searchParams.set('game','flappy');scoreUrl=url.href;}

let index=0,score=0,lives=3,y=191,vy=0,x=0,last=0,raf=0,state='ready',speed=1,rewardSpeed=1,readTime=0,answers=[],missed=[],correct=0,recallIndex=0,recallCorrect=0,submitted=false,records=[];
let birdType='bluejay';
function birdUI(){el('bird').dataset.bird=birdType;el('bird-label').textContent='Bird: '+({bluejay:'Blue Jay',cardinal:'Cardinal',owl:'Snowy Owl'}[birdType]);root.querySelectorAll('[data-choice]').forEach(b=>{const selected=b.dataset.choice===birdType;b.setAttribute('aria-pressed',String(selected));b.querySelector('.selection').textContent=selected?'Selected':'Choose';});}
root.querySelectorAll('[data-choice]').forEach(b=>b.onclick=()=>{birdType=b.dataset.choice;birdUI();save();});
function save(){try{localStorage.setItem('penina-flappy-preferences',JSON.stringify({speed,birdType}));}catch(_){}}
try{const saved=JSON.parse(localStorage.getItem('penina-flappy-preferences')||'{}');if([1,2,3].includes(saved.speed))speed=saved.speed;if(['bluejay','cardinal','owl'].includes(saved.birdType))birdType=saved.birdType;}catch(_){}

function speedUI(){root.querySelectorAll('[data-speed]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.speed)===speed)));el('bonus').textContent='Correct: +'+100*(state==='flight'||state==='paused'?rewardSpeed:speed);}
function stats(){el('score').textContent=score;el('lives').textContent='♥'.repeat(lives)+'♡'.repeat(3-lives);el('lives').setAttribute('aria-label',lives+' lives remaining');el('lives-label').textContent=lives+' '+(lives===1?'LIFE':'LIVES');el('progress').style.width=(index/words.length*100)+'%';el('round').textContent='ROUND '+Math.min(Math.floor(index/WORDS_PER_ROUND)+1,ROUND_COUNT)+' / '+ROUND_COUNT+' · WORD '+(Math.min(index,words.length-1)%WORDS_PER_ROUND+1)+' / '+WORDS_PER_ROUND;speedUI();}
function stop(){clearTimeout(roundTimer);roundTimer=null;cancelAnimationFrame(raf);root.classList.remove('active');el('bird').classList.remove('flying');el('flap').disabled=true;el('pause').disabled=true;}
// Flight and hit testing use the same 436-unit height in every orientation.
function draw(){
 const scale=el('world').clientHeight/436;
 el('bird').style.top=((y+29)/436*100)+'%';
 el('bird').style.transform='translateY(-50%) rotate('+Math.max(-13,Math.min(18,vy/14))+'deg) scale('+(.65*scale)+')';
 const contact=el('bird').offsetLeft+37;
 const distance=Math.max(0,el('world').clientWidth-el('gate').offsetWidth-12-contact);
 el('gate').style.left=(contact+x*distance)+'px';
}
function question(keepFlying=false){cancelAnimationFrame(raf);state='flight';rewardSpeed=speed;const q=words[index];answers=[q.word,...q.answers.slice().sort(()=>Math.random()-.5).slice(0,2)].sort(()=>Math.random()-.5);['a','b','c'].forEach((id,i)=>{const node=el(id);node.hidden=i>=answers.length;node.textContent=answers[i]||'';node.dir='auto';node.classList.toggle('long',(answers[i]||'').length>40);node.classList.toggle('very-long',(answers[i]||'').length>100);});renderStudyQuestion(el('clue'),{term:q.clue,picture:q.picture,questionFormatting:q.questionFormatting});el('clue').dir='auto';el('overlay').hidden=true;el('gate').hidden=false;if(!keepFlying){y=191;vy=0;}x=1;readTime=keepFlying?0:.7;el('flap').disabled=false;el('pause').disabled=false;el('pause').textContent='Pause';el('bird').classList.add('flying');stats();draw();el('flap').focus({preventScroll:true});last=performance.now();raf=requestAnimationFrame(tick);}
// With gravity 270, a 140px/s flap rises about 36px for finer control.
function flap(){if(state==='flight'){readTime=0;vy=-140;}}
function tick(t){if(destroyed||state!=='flight')return;const dt=Math.min((t-last)/1000,.035);last=t;if(readTime>0){readTime-=dt;}else{vy=Math.min(170,vy+270*dt);y+=vy*dt;if(y<0){y=0;vy=0;}if(y>378){y=378;vy=0;}x-=speed*dt/7;draw();if(x<=0){resolve(laneAt(y));return;}}raf=requestAnimationFrame(tick);}
function laneAt(top){return [[0,124],[156,280],[312,436]].findIndex(([a,b])=>top+20>=a&&top+38<=b);}
function panel(title,message,label,action){el('overlay').hidden=false;el('overlay').innerHTML='';const h=document.createElement('h2');h.textContent=title;const p=document.createElement('p');p.textContent=message;const b=document.createElement('button');b.type='button';b.className='primary';b.textContent=label;b.onclick=action;el('overlay').append(h,p,b);}
function resolve(lane){
 if(state!=='flight')return;
 const q=words[index],ok=lane>=0&&answers[lane]===q.word;
 if(ok){
  score+=100*rewardSpeed;correct++;index++;
  el('feedback').textContent='Correct! +'+100*rewardSpeed+' points at '+rewardSpeed+'x. '+q.example;
  stats();save();
  if(index>=words.length){end('Congratulations!','All 3 rounds complete! '+correct+'/'+words.length+' vocabulary choices correct.');return;}
  if(index%WORDS_PER_ROUND===0){roundComplete();return;}
  // Keep the bird's height and momentum; the next question enters without a modal.
  question(true);
  return;
 }
 stop();state='feedback';
 const penalty=lane<0?50:100;score-=penalty;lives--;
 if(!missed.includes(q.word))missed.push(q.word);
 const message='−'+penalty+' points · −1 life. Correct answer: '+q.example+'.';
 stats();el('feedback').textContent=message;save();
 if(lives===0){end('Out of lives','Three mistakes ended this run. Start over with 3 lives and 0 points.');return;}
 panel(lane<0?'You hit the green pipe':'That was the wrong word',message,'Try this word again →',()=>question());
}
function roundComplete(){
 stop();state='countdown';
 const finished=index/WORDS_PER_ROUND,nextRound=finished+1,token=runId;
 const overlay=el('overlay');overlay.hidden=false;overlay.replaceChildren();
 const heading=document.createElement('h2');heading.textContent='Congratulations! You finished round '+finished+'!';
 const detail=document.createElement('p');detail.textContent='Round '+nextRound+' starts in';
 const count=document.createElement('div');count.className='big';count.setAttribute('role','status');count.setAttribute('aria-live','polite');count.setAttribute('aria-atomic','true');
 const recap=document.createElement('p');recap.textContent=score+' points · '+lives+' '+(lives===1?'life':'lives')+' remaining';
 overlay.append(heading,detail,count,recap);
 el('round').textContent='ROUND '+finished+' / '+ROUND_COUNT+' COMPLETE';
 el('feedback').textContent='Get ready for round '+nextRound+'!';
 let remaining=3;count.textContent=String(remaining);
 function countdown(){
  if(destroyed||state!=='countdown'||token!==runId)return;
  remaining--;
  if(remaining===0){roundTimer=null;question();el('feedback').textContent='Round '+nextRound+' — aim at the bullseye!';return;}
  count.textContent=String(remaining);roundTimer=setTimeout(countdown,1000);
 }
 roundTimer=setTimeout(countdown,1000);
}
function end(title,message){stop();state='over';root.dataset.finished='true';el('round').textContent='RUN FINISHED';panel(title,score+' points. '+message,'Start over →',start);el('feedback').textContent='Run complete. Only the top three scores appear on the class board.';save();submitScore();}
function start(){stop();delete root.dataset.finished;el('picker').open=false;runId=crypto.randomUUID();index=0;score=0;lives=3;correct=0;missed=[];recallCorrect=0;submitted=false;el('feedback').textContent='Tap or press Space for a small wingbeat. Aim at the bullseye; wings can overlap the edges.';question();save();el('flap').focus({preventScroll:true});}
async function submitScore(){
 if(submitted||submitting||state!=='over'||!scoreUrl)return;
 const initials=board.dataset.initials;if(!/^[A-Z]{1,3}$/.test(initials||''))return;
 submitting=true;const token=runId,result={initials,score,runId};
 try{const response=await fetch(scoreUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(result),signal:abort.signal});const data=await response.json();if(!response.ok)throw new Error(data.error||'Could not save score.');if(destroyed||token!==runId)return;submitted=true;el('submitted').textContent='Class top 3: '+data.scores.slice(0,3).map(entry=>entry.initials+' — '+entry.score+' points').join(' · ');}
 catch(error){if(!destroyed&&token===runId)el('submitted').textContent=error.message;}
 finally{submitting=false;}
}

// Native clicks distinguish a deliberate flap from scrolling a long answer.
el('start').onclick=start;el('flap').onclick=flap;el('world').addEventListener('click',e=>{if(!e.target.closest('.overlay')){el('flap').focus({preventScroll:true});flap();}});// Capture Space throughout this preview, including when another game button has focus.
let flightSpace=false;
function isTyping(target){return target?.closest?.('#gameFullscreen,#gameRead,#gameBack,#gameAgain,dialog.game-reader')||target?.isContentEditable||['INPUT','TEXTAREA','SELECT'].includes(target?.tagName);}
function onFlightKeyDown(e){if((e.code!=='Space'&&e.key!==' ')||isTyping(e.target)||state!=='flight')return;e.preventDefault();e.stopPropagation();flightSpace=true;if(!e.repeat)flap();}
function onFlightKeyUp(e){if((e.code==='Space'||e.key===' ')&&flightSpace){e.preventDefault();e.stopPropagation();flightSpace=false;}}
document.addEventListener('keydown',onFlightKeyDown,true);
document.addEventListener('keyup',onFlightKeyUp,true);
const flightResize=typeof ResizeObserver!=='undefined'?new ResizeObserver(draw):null;
flightResize?.observe(el('world'));
function onBlur(){flightSpace=false;if(state==='flight')el('pause').onclick();}
window.addEventListener('blur',onBlur);
el('pause').onclick=()=>{if(state==='flight'){state='paused';cancelAnimationFrame(raf);el('bird').classList.remove('flying');el('pause').textContent='Resume';el('flap').disabled=true;el('feedback').textContent='Paused.';}else if(state==='paused'){state='flight';el('bird').classList.add('flying');el('pause').textContent='Pause';el('flap').disabled=false;el('feedback').textContent='Tap or press Space to flap.';last=performance.now();raf=requestAnimationFrame(tick);}};
root.querySelectorAll('[data-speed]').forEach(b=>b.onclick=()=>{speed=Number(b.dataset.speed);if(state==='flight'||state==='paused')rewardSpeed=Math.min(rewardSpeed,speed);speedUI();save();});speedUI();birdUI();

return ()=>{destroyed=true;flightResize?.disconnect();stop();abort.abort();document.removeEventListener('keydown',onFlightKeyDown,true);document.removeEventListener('keyup',onFlightKeyUp,true);window.removeEventListener('blur',onBlur);};
    }

    function mountSnowblaster({board, rows}) {
        board.innerHTML = `<style>
.sb{--ice:#d6f4ff;background:#102e46;color:#fff;border-radius:20px;overflow:hidden;font-family:system-ui,sans-serif}.sb *{box-sizing:border-box}.sb header{display:flex;flex-wrap:wrap;gap:14px;align-items:center;justify-content:space-between;padding:14px 20px}.sb button{font:inherit;cursor:pointer}.sb .sb-prompt{margin:0;padding:12px;text-align:center;background:#1b435d;font-size:clamp(22px,4vw,32px);overflow-wrap:anywhere}.sb .sb-world{position:relative;height:480px;overflow:hidden;background:radial-gradient(ellipse at 50% 0,#b9d8e8,#668fa9 60%,#436b83);isolation:isolate}.sb .sb-moon{position:absolute;top:30px;right:9%;width:58px;height:58px;border-radius:50%;background:#f0fbff;box-shadow:0 0 50px #edfcff88}.sb .sb-trees{position:absolute;inset:32% -5% 0;display:flex;justify-content:space-around;align-items:center;opacity:.8}.sb .sb-tree{width:17%;height:55%;background:linear-gradient(145deg,#f4fbff 15%,#235b62 16%,#235b62 38%,#e4f2f7 39%,#e4f2f7 44%,#194e57 45%);clip-path:polygon(50% 0,80% 35%,67% 35%,93% 68%,77% 68%,100% 95%,56% 95%,56% 100%,44% 100%,44% 95%,0 95%,23% 68%,7% 68%,33% 35%,20% 35%)}.sb .sb-ground{position:absolute;bottom:-36px;left:-10%;width:120%;height:110px;border-radius:50%;background:#eaf8ff;box-shadow:0 -12px 40px #fff5}.sb .sb-target{position:absolute;top:0;width:29%;min-height:96px;padding:20px 9px!important;border:2px solid white!important;color:#173c52!important;background:#effbffff!important;border-radius:24% 55% 30% 48%;box-shadow:0 6px 20px #1235;white-space:normal;overflow-wrap:anywhere;font-weight:750;font-size:clamp(14px,2.2vw,20px);z-index:2;line-height:1.3}.sb .sb-target:before{content:'❄';display:block;color:#3c8caa;font-size:28px;line-height:1}.sb[data-round="2"] .sb-target{min-height:120px;border-radius:35%;background:#e0f5ff!important}.sb[data-round="3"] .sb-target{min-height:130px;border-radius:50%;background:radial-gradient(circle at 35% 25%,white,#b9d9ed)!important}.sb[data-round="3"] .sb-target:before{content:'●';color:white}.sb .sb-target:after{content:attr(data-key);position:absolute;top:5px;left:8px;font-size:12px;color:#47697c}.sb .sb-target:focus-visible{outline:4px solid #ffac37;outline-offset:4px}.sb .sb-blaster{position:absolute;bottom:-22px;left:calc(50% - 40px);width:80px;height:125px;border-radius:20px;background:linear-gradient(90deg,#18374b 20%,#e08b34 22%,#ffc75c 48%,#b56a26 75%,#173549 77%);border:7px solid #29475a;z-index:3;transform-origin:50% 100%;pointer-events:none}.sb .sb-blaster:before{content:'';position:absolute;top:-18px;left:5px;width:56px;height:28px;background:#ffd780;border:7px solid #526e7e;border-radius:10px}.sb .sb-beam{position:absolute;bottom:80px;left:50%;width:12px;height:0;background:#fff4ae;box-shadow:0 0 24px 12px #ff9422;transform-origin:bottom center;z-index:4;pointer-events:none}.sb .sb-barrage{position:absolute;inset:0;z-index:5;pointer-events:none;overflow:hidden}.sb .sb-barrage i{position:absolute;width:80px;height:80px;border-radius:50%;background:radial-gradient(circle at 30% 25%,white,#bfdaeb);animation:sb-hit .65s both}.sb .sb-drift{position:absolute;bottom:-100%;height:100%;width:100%;background:#f2fbff;border-radius:45% 40% 0 0;transition:bottom .7s;z-index:4;pointer-events:none}.sb .sb-panel{position:absolute;inset:0;background:#102e46cc;display:grid;place-content:center;text-align:center;z-index:6;padding:24px}.sb .sb-panel[hidden]{display:none}.sb .sb-panel h3{font-size:30px;margin:0 0 10px}.sb .sb-panel button,.sb .sb-save button{background:#ffc360;color:#163047;border:0;border-radius:10px;padding:12px 20px}.sb .sb-status,.sb .sb-save{padding:12px 20px;margin:0;line-height:1.6}.sb .sb-save ol{padding-left:24px}.sb .sb-pause{border:1px solid #c4eafa;border-radius:8px;padding:8px;background:#234f69;color:white}@keyframes sb-hit{from{transform:translate(var(--sx),var(--sy)) scale(.1)}to{transform:translate(0,0) scale(2)}}@media(prefers-reduced-motion:reduce){.sb .sb-barrage i{animation:none}.sb .sb-drift,.sb .sb-target.melt{transition:none}}

.sb .sb-world{height:560px}.sb .sb-targets{position:absolute;inset:0}.sb .sb-target{top:70px;width:19%;min-height:115px;padding:30px 4px!important;background:transparent!important;border:0!important;border-radius:0;box-shadow:none;text-align:center;pointer-events:none;font-size:clamp(12px,1.9vw,18px);display:grid;place-items:center}.sb .sb-target:before,.sb .sb-target:after{display:none!important}.sb .sb-target svg{position:absolute;inset:0;width:100%;height:100%;filter:drop-shadow(0 2px 3px #20466388);z-index:-1}.sb .sb-target span{display:block;max-width:100%;padding:4px 6px;border-radius:9px;background:#f5fcfff0;box-shadow:0 1px 6px #30536733;overflow-wrap:anywhere}.sb[data-round="2"] .sb-target{min-height:140px;background:transparent!important;border-radius:0}.sb[data-round="3"] .sb-target{min-height:125px;background:radial-gradient(ellipse,white 30%,#c7e4f4 64%,transparent 66%)!important;border-radius:50%}.sb[data-round="3"] .sb-target svg{display:none}.sb .sb-target.aimed span{outline:3px solid #ff9d27}.sb .sb-blaster{bottom:5px;left:calc(50% - 65px);width:130px;height:190px;border:0;border-radius:0;background:none;transform-origin:65px 115px;filter:drop-shadow(0 5px 4px #17334c66)}.sb .sb-blaster:before{display:none}.sb .sb-blaster svg{width:100%;height:100%}.sb .sb-beam{left:calc(50% - 10px);width:20px;border-radius:80% 80% 15% 15%;background:linear-gradient(to top,#fffbd7,#ffe576 40%,#ff8b1b 80%,#ff622000);clip-path:polygon(50% 0,72% 18%,58% 35%,100% 50%,72% 68%,100% 100%,0 100%,28% 64%,6% 38%,36% 27%);box-shadow:none;filter:drop-shadow(0 0 12px #ff971d)}.sb .sb-guide{position:absolute;bottom:80px;left:calc(50% - 1px);width:2px;height:650px;transform-origin:bottom center;background:repeating-linear-gradient(to top,#ffe6a5 0 8px,transparent 8px 18px);opacity:.55;z-index:1;pointer-events:none}.sb .sb-controls{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 18px;background:#193e58}.sb .sb-controls button{border:1px solid #a9cee2;border-radius:9px;background:#2c566f;color:#fff;padding:10px 16px;min-height:44px;touch-action:none}.sb .sb-controls button[aria-pressed="true"]{background:#ffc360;color:#173449;border-color:#ffc360}.sb .sb-controls .sb-fire{background:#ef862e;color:#112f45;font-weight:bold}.sb .sb-controls p{margin:0;font-size:13px}.sb .sb-panel input{display:block;margin:8px auto 16px;padding:10px;width:130px;text-align:center;font-size:24px;text-transform:uppercase;border-radius:8px;border:2px solid #badfee;background:white;color:#173449}.sb .sb-aim-controls,.sb .sb-speeds{display:flex;gap:6px;align-items:center}@media(max-width:540px){.sb .sb-world{height:510px}.sb .sb-target{font-size:12px;min-height:100px}.sb .sb-target span{padding:3px}.sb .sb-controls{padding:10px}.sb .sb-controls button{padding:10px 12px}}
.sb .sb-blaster{transform:none!important}.sb .sb-blaster svg{overflow:visible}.sb .sb-guide{bottom:88px;left:calc(50% + 16px)}.sb .sb-muzzle{opacity:0}.sb .sb-projectiles{position:absolute;inset:0;pointer-events:none;z-index:4}.sb .sb-fireball{position:absolute;left:0;top:0;width:26px;height:42px;margin:-13px 0 0 -13px;border-radius:50% 50% 45% 45%;background:radial-gradient(ellipse at 50% 30%,#fffef0 0 15%,#fff78e 25%,#ffac21 46%,#f95417 68%,transparent 73%);filter:drop-shadow(0 0 9px #ff8d1f);pointer-events:none}.sb .sb-fireball{transform-origin:13px 13px;background:radial-gradient(circle at 13px 13px,#fffef0 0 4px,#fff78e 5px,#ffac21 8px,#f95417 11px,transparent 13px)}.sb .sb-guide{opacity:.85}
.sb .sb-fireball:after{content:'';position:absolute;left:5px;top:23px;width:16px;height:34px;background:linear-gradient(#ffb13add,#ff681b99,transparent);clip-path:polygon(0 0,100% 0,75% 60%,50% 100%,25% 60%)}.sb .sb-target{top:0!important}.sb .sb-world{touch-action:none}

.sb[data-round] .sb-target.melt{background:transparent!important;pointer-events:none;transition:none;isolation:isolate}
.sb .sb-target.melt svg{transform-origin:50% 80%;animation:sb-thaw-crystal 1.25s ease-in forwards}
.sb .sb-target.melt span{animation:sb-thaw-label .8s ease-in forwards}
.sb .sb-thaw{position:absolute;left:22%;top:26%;width:56%;height:52%;border-radius:45%;background:radial-gradient(ellipse at 40% 25%,#fffde5,#e2f8ff 65%,#8bd8f6);box-shadow:0 0 18px #ffd281aa;animation:sb-thaw-core 1.25s ease-in forwards;z-index:-1}
.sb .sb-puddle{position:absolute;left:14%;top:83%;width:72%;height:13%;border-radius:50%;background:radial-gradient(ellipse,#defaff 10%,#7ad4ef 58%,#399bc5aa 75%,transparent 80%);border-top:2px solid #edffff;transform:scale(0);animation:sb-thaw-pool 1.25s ease-out forwards}
.sb .sb-drop{position:absolute;top:57%;left:var(--drop-x);width:8px;height:13px;border-radius:65% 35% 60% 40%;background:linear-gradient(135deg,#f2ffff,#73ceec);box-shadow:inset 2px 2px 1px #ffffffaa;opacity:0;animation:sb-thaw-drop .7s var(--drop-delay) ease-in forwards}
.sb .sb-steam{position:absolute;left:var(--steam-x);top:20%;width:22px;height:35px;border-radius:50%;background:#f4ffffbb;filter:blur(4px);opacity:0;animation:sb-thaw-steam 1.1s var(--steam-delay) ease-out forwards}
@keyframes sb-thaw-crystal{0%{filter:drop-shadow(0 0 9px #ffb346);opacity:1;transform:scale(1)}35%{filter:blur(1px) drop-shadow(0 0 8px #ffdd8c);transform:scale(.92,.75);opacity:.9}75%{filter:blur(3px);transform:translateY(12px) scale(.65,.2);opacity:.35}100%{transform:translateY(20px) scale(.85,.03);opacity:0}}
@keyframes sb-thaw-core{0%{opacity:.15;transform:scale(.8)}25%{opacity:.95;transform:scale(1,.9);border-radius:38% 55% 42% 62%}65%{opacity:.8;transform:translateY(20px) scale(.75,.4);border-radius:50%}100%{opacity:0;transform:translateY(40px) scale(1.2,.05)}}
@keyframes sb-thaw-label{0%,15%{opacity:1}100%{opacity:0;transform:translateY(10px);filter:blur(2px)}}
@keyframes sb-thaw-drop{0%{opacity:0;transform:translateY(0) scale(.5)}15%{opacity:1}85%{opacity:.9;transform:translateY(40px) scale(.8,1.35)}100%{opacity:0;transform:translateY(48px) scale(1.8,.25)}}
@keyframes sb-thaw-pool{0%,20%{transform:scale(.1);opacity:0}65%{transform:scale(.85);opacity:.95}100%{transform:scale(1.15,.8);opacity:.55}}
@keyframes sb-thaw-steam{0%{opacity:0;transform:translateY(0) scale(.4)}25%{opacity:.8}100%{opacity:0;transform:translateY(-65px) scale(1.7)}}
@media(prefers-reduced-motion:reduce){.sb .sb-target.melt svg,.sb .sb-target.melt span,.sb .sb-thaw,.sb .sb-drop,.sb .sb-steam{animation:none;opacity:0}.sb .sb-puddle{animation:none;transform:scale(1);opacity:.8}}

.sb .sb-panel.sb-recharge{display:flex;align-items:center;justify-content:center;padding:16px;background:#0c1026d9;text-align:left;overflow:auto;touch-action:pan-y}
.sb .sb-recharge .asteroids-question{width:min(100%,600px);max-height:100%;overflow:auto;padding:20px;border:1px solid #a089d0;border-radius:18px;background:#faf7ff;color:#241632}
.sb .sb-recharge h3{margin:0;font-size:22px}.sb .sb-recharge p{margin:12px 0}.sb .sb-recharge .asteroids-term{font-size:30px;font-weight:850;text-align:center;overflow-wrap:anywhere}
.sb .sb-recharge .asteroids-options{display:grid;grid-template-columns:1fr 1fr;gap:8px}.sb .sb-recharge .asteroids-options button{white-space:normal;overflow-wrap:anywhere;padding:10px;font-size:16px;min-height:44px;background:#fff;color:#241632;border:1px solid #c9b6dd;border-radius:10px}
.sb .sb-recharge .asteroids-options button.wrong{background:#ffe1dc;border-color:#b43d2b;color:#792519;opacity:1}.sb .sb-recharge .asteroids-result{font-weight:800;overflow-wrap:anywhere}
@media(max-width:540px){.sb .sb-panel.sb-recharge{padding:10px}.sb .sb-recharge .asteroids-question{padding:16px}.sb .sb-recharge .asteroids-options{grid-template-columns:1fr}}
</style><section class="sb" data-round="1"><header><strong>❄ SNOWBLASTER!</strong><span class="sb-round"></span><span class="sb-score"></span><span class="sb-lives"></span><span class="sb-ammo" role="status" aria-live="polite"></span><button class="sb-pause" type="button">Pause</button></header><h3 class="sb-prompt" dir="auto"></h3><div class="sb-world"><div class="sb-moon"></div><div class="sb-trees" aria-hidden="true">${Array.from({length:8},(_,i)=>'<i class="sb-tree" style="transform:scale('+(.7+(i%3)*.2)+')"></i>').join('')}</div><div class="sb-ground"></div><div class="sb-targets"></div><div class="sb-guide" aria-hidden="true"></div><div class="sb-blaster" role="img" aria-label="Winter explorer holding a flamethrower"><svg viewBox="0 0 130 190" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M40 130L37 176H56L64 136M69 136L75 176H94L89 130" fill="#20384d" stroke="#10283b" stroke-width="5"/><path d="M36 173H57V184H27Q25 176 36 173M75 173H94L105 180V185H75Z" fill="#102334"/><rect x="24" y="85" width="28" height="57" rx="12" fill="#e7aa37" stroke="#594f38" stroke-width="4"/><path d="M43 80Q64 70 86 83L94 139Q65 150 36 138Z" fill="#df642d" stroke="#753e2e" stroke-width="4"/><path d="M65 83V143M40 125H90" stroke="#ffbd6c" stroke-width="4"/><circle cx="62" cy="65" r="24" fill="#efb98d" stroke="#774a37" stroke-width="3"/><path d="M37 63Q31 28 62 30Q90 29 88 63L78 56H44Z" fill="#248e9b" stroke="#175264" stroke-width="4"/><path d="M41 57H83" stroke="#c8e5ea" stroke-width="8"/><rect x="42" y="60" width="40" height="12" rx="5" fill="#173d56" stroke="#d5edf4" stroke-width="3"/><path d="M55 80Q63 85 70 79" fill="none" stroke="#824b37" stroke-width="2"/><path d="M36 122Q16 93 53 106L80 112" fill="none" stroke="#20394a" stroke-width="6"/><g class="sb-gun"><path d="M46 97Q59 121 79 111M87 95L92 105L85 99" fill="none" stroke="#e77b3b" stroke-width="15" stroke-linecap="round"/><rect x="73" y="41" width="18" height="70" rx="5" fill="#627f8c" stroke="#173244" stroke-width="4"/><path d="M75 53H89M75 62H89M75 71H89" stroke="#c2e4ed" stroke-width="4"/><rect x="69" y="32" width="26" height="15" rx="4" fill="#203a4c"/><ellipse cx="82" cy="33" rx="8" ry="4" fill="#ffba48"/><path d="M73 107L80 103M86 92L92 93" stroke="#223f50" stroke-width="12" stroke-linecap="round"/><path class="sb-muzzle" d="M72 32L67 13L77 18L82-10L89 14L98 6L93 32Z" fill="#ffc13d" stroke="#ff7825" stroke-width="3"/></g></svg></div><div class="sb-projectiles" aria-hidden="true"></div><div class="sb-beam" hidden></div><div class="sb-drift"></div><div class="sb-barrage"></div><div class="sb-panel" hidden></div></div><div class="sb-controls"><div><div class="sb-speeds" aria-label="Snow speed"><span>Speed</span><button class="sb-speed1" type="button">1</button><button class="sb-speed2" type="button">2</button><button class="sb-speed3" type="button">3</button></div><p class="sb-reward"></p></div><div class="sb-aim-controls"><button class="sb-left" type="button" aria-label="Rotate left">←</button><button class="sb-fire" type="button">Fire · Space</button><button class="sb-right" type="button" aria-label="Rotate right">→</button></div></div><p class="sb-status" role="status" aria-live="polite"></p><section class="sb-save" aria-label="Snowblaster leaderboard"></section></section>`;
        const root=board.querySelector('.sb'), q=s=>root.querySelector('.sb-'+s);
        const shuffle=a=>{a=a.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
        let index=0,score=200,blasts=2,state='ready',raf=0,last=0,elapsed=0,dead=false,timer=null,targets=[],submitted=false,saving=false,angle=0,speed=1,rewardSpeed=1,shotTimer=null,lastShot=-Infinity,projectiles=[];
        const words=Array.from({length:24},(_,i)=>rows[i%rows.length]);
        const runId=crypto.randomUUID(),abort=new AbortController();
        const settings=JSON.parse(document.getElementById('peninaClassConfig')?.textContent||'{}');
        let scoreUrl='';
        if(settings.leaderboardUrl&&window.location.protocol!=='file:'){const url=new URL(settings.leaderboardUrl,window.location.href);url.searchParams.set('game','snowblaster');scoreUrl=url.href;}
        function status(text){q('status').textContent=text;}
        const held=new Set();
        function hud(){q('ammo').textContent=blasts+' blast'+(blasts===1?'':'s');q('fire').disabled=blasts===0;root.dataset.round=String(Math.floor(index/8)+1);q('round').textContent='Round '+Math.min(3,Math.floor(index/8)+1)+' / 3';q('score').textContent=score+' points';q('lives').textContent='Word '+(index%8+1)+' / 8';}
        function panel(title,text,action,callback){const box=q('panel');box.className='sb-panel';box.replaceChildren();const h=document.createElement('h3'),p=document.createElement('p'),b=document.createElement('button');h.textContent=title;p.textContent=text;b.textContent=action;b.type='button';b.onclick=callback;box.append(h,p,b);box.hidden=false;b.focus({preventScroll:true});}
        function question(){if(dead)return;if(index>=24){finish();return;}hud();elapsed=0;clearProjectiles();rewardSpeed=speed;held.clear();state='falling';q('panel').hidden=true;q('pause').disabled=false;q('pause').textContent='Pause';q('targets').replaceChildren();q('barrage').replaceChildren();q('beam').hidden=true;q('drift').style.bottom='-100%';renderStudyQuestion(q('prompt'),words[index]);status('Aim with your mouse or ← / →. Hold Shift for fine aim. Space or a click/tap fires along the guide. Wrong hit: −50. Missed answer: −25.');speedUI();
            targets=shuffle([words[index].definition,...shuffle(words[index].answers).slice(0,4)]).map((text,i)=>{const b=document.createElement('div');b.className='sb-target';b.dataset.answer=text;b.dir='auto';b.style.left=(.5+i*20)+'%';b.flight={phase:Math.random()*Math.PI*2,start:35+((i*2)%5)*35+Math.random()*20,rate:.86+Math.random()*.28};b.innerHTML='<svg viewBox="0 0 120 140" aria-hidden="true"><g transform="translate(60 70)" fill="none" stroke="#eafbff" stroke-width="5" stroke-linecap="round">'+Array.from({length:6},(_,j)=>'<g transform="rotate('+j*60+')"><path d="M0 0V-61M0-26L-15-39M0-26L15-39M0-45L-12-54M0-45L12-54"/></g>').join('')+'<circle r="21" fill="#eafbff"/></g></svg>';const label=document.createElement('span');label.textContent=text;b.append(label);q('targets').append(b);return b;});positionTargets(0);aim();last=performance.now();if(blasts===0)recharge();else raf=requestAnimationFrame(tick);
        }
        function origin(){return{x:q('world').clientWidth/2+17,y:q('world').clientHeight-88};}
        function aim(){q('gun').setAttribute('transform','rotate('+(angle*180/Math.PI)+' 82 107)');q('guide').style.transform='rotate('+angle+'rad)';}
        function turn(direction,seconds){angle=Math.max(-1.38,Math.min(1.38,angle+direction*seconds*(held.has('fine')?.18:.65)));aim();}
        function positionTargets(time){const world=q('world'),duration=[15,11,8][Math.floor(index/8)];let landed=false;targets.forEach(b=>{if(b.disabled)return;const flight=b.flight,progress=Math.min(1,time*flight.rate/duration),end=Math.max(0,world.clientHeight-80-b.offsetHeight),start=Math.min(flight.start,Math.max(0,end-60)),sway=Math.sin(time*.85+flight.phase)*world.clientWidth*.055;const y=Math.max(0,start+progress*(end-start)+Math.sin(time*1.6+flight.phase)*10*(1-progress));const lane=parseFloat(b.style.left)/100*world.clientWidth,x=Math.max(-lane,Math.min(world.clientWidth-lane-b.offsetWidth,sway));b.style.transform='translate('+x+'px,'+y+'px)';if(progress>=1&&b.dataset.answer===words[index].definition)landed=true;});return landed;}
        function tick(now){if(dead||state!=='falling')return;const dt=Math.min((now-last)/1000,.1);elapsed+=dt*([1,1.4,1.85][speed-1]);last=now;turn((held.has('right')?1:0)-(held.has('left')?1:0),dt);const landed=positionTargets(elapsed);moveProjectiles(dt);if(state!=='falling')return;if(blasts===0&&projectiles.length===0)recharge();else if(landed)resolve(false);else raf=requestAnimationFrame(tick);}
        // The fireball center must cross the snowflake or answer label, not its padded box.
        // Sweeping the entire segment prevents tunneling even during a slow frame.
        function collision(x,y,nx,ny){
            const arena=q('world'),world=arena.getBoundingClientRect(),sx=arena.clientWidth/world.width,sy=arena.clientHeight/world.height;
            const rect=node=>{const r=node.getBoundingClientRect();return{left:(r.left-world.left)*sx,right:(r.right-world.left)*sx,top:(r.top-world.top)*sy,bottom:(r.bottom-world.top)*sy};};
            let closest=null;
            targets.forEach((b,i)=>{
                if(b.disabled)return;
                const r=rect(b),w=r.right-r.left,h=r.bottom-r.top,cx=(r.left+r.right)/2,cy=(r.top+r.bottom)/2;
                const scale=Math.min(w/120,h/140),rx=index<16?61*scale:w*.48,ry=index<16?61*scale:h*.48;
                if(rx<=0||ry<=0)return;
                const px=(x-cx)/rx,py=(y-cy)/ry,dx=(nx-x)/rx,dy=(ny-y)/ry,a=dx*dx+dy*dy,c=px*px+py*py-1,beta=2*(px*dx+py*dy),disc=beta*beta-4*a*c;
                let distance=c<=0?0:Infinity;
                if(a>0&&disc>=0){const t=(-beta-Math.sqrt(disc))/(2*a);if(t>=0&&t<=1)distance=Math.min(distance,t);}
                const label=b.querySelector?.('span');
                if(label){
                    const box=rect(label);let near=0,far=1;
                    for(const [from,delta,min,max] of [[x,nx-x,box.left,box.right],[y,ny-y,box.top,box.bottom]]){
                        if(Math.abs(delta)<.00001){if(from<min||from>max){far=-1;break;}}
                        else{let lo=(min-from)/delta,hi=(max-from)/delta;if(lo>hi)[lo,hi]=[hi,lo];near=Math.max(near,lo);far=Math.min(far,hi);}
                    }
                    if(far>=near)distance=Math.min(distance,near);
                }
                if(distance!==Infinity&&(!closest||distance<closest.distance))closest={index:i,distance};
            });
            return closest;
        }
        function clearProjectiles(){projectiles=[];q('projectiles').replaceChildren();clearTimeout(shotTimer);shotTimer=null;q('muzzle').style.opacity='0';}
        function moveProjectiles(dt){for(const shot of projectiles.slice()){const nx=shot.x+shot.vx*dt,ny=shot.y+shot.vy*dt,hitTarget=collision(shot.x,shot.y,nx,ny);if(hitTarget){shot.node.remove();projectiles=projectiles.filter(p=>p!==shot);hit(hitTarget.index);if(state!=='falling')return;continue;}shot.x=nx;shot.y=ny;shot.node.style.transform='translate('+nx+'px,'+ny+'px) rotate('+shot.angle+'rad)';if(nx< -40||nx>q('world').clientWidth+40||ny< -60||ny>q('world').clientHeight+60){shot.node.remove();projectiles=projectiles.filter(p=>p!==shot);}}}
        function fire(){if(state!=='falling'||blasts===0||performance.now()-lastShot<260)return;blasts--;hud();lastShot=performance.now();const pivot=origin(),dx=Math.sin(angle),dy=-Math.cos(angle),node=document.createElement('i'),shot={x:pivot.x+dx*75,y:pivot.y+dy*75,vx:dx*440,vy:dy*440,angle,node};node.className='sb-fireball';node.style.transform='translate('+shot.x+'px,'+shot.y+'px) rotate('+angle+'rad)';q('projectiles').append(node);projectiles.push(shot);q('muzzle').style.opacity='1';clearTimeout(shotTimer);shotTimer=setTimeout(()=>{q('muzzle').style.opacity='0';shotTimer=null;},150);}
        function recharge(){
            if(dead||state!=='falling')return;
            state='recharging';held.clear();cancelAnimationFrame(raf);q('pause').disabled=true;
            const box=q('panel'),card=words[index];box.replaceChildren();box.className='sb-panel sb-recharge';
            const sheet=document.createElement('section'),instruction=document.createElement('p'),options=document.createElement('div');sheet.className='asteroids-question';sheet.setAttribute('aria-labelledby','sbRechargeTitle');options.className='asteroids-options';instruction.textContent='Choose the correct definition.';
            const title=document.createElement('h3'),term=document.createElement('p'),feedback=document.createElement('p');
            title.textContent='Recharge: 1 blast';title.id='sbRechargeTitle';title.tabIndex=-1;term.className='asteroids-term';feedback.className='asteroids-result';renderStudyQuestion(term,card);feedback.textContent='Out of blasts! Choose the correct answer to earn 1 blast.';feedback.setAttribute('role','status');sheet.append(title,term,instruction,options,feedback);box.append(sheet);
            const choices=shuffle([...new Set([card.definition,...card.answers])]);
            choices.forEach(answer=>{const button=document.createElement('button');button.type='button';button.dir='auto';button.textContent=answer;button.onclick=()=>{
                if(dead||state!=='recharging')return;
                if(answer!==card.definition){feedback.textContent='Try again. Choose the correct answer to recharge.';button.disabled=true;button.classList.add('wrong');return;}
                blasts++;hud();q('pause').disabled=false;status('Correct! +1 blast. Your blaster is ready.');resume();
            };options.append(button);});
            box.hidden=false;title.focus({preventScroll:true});status('Out of blasts. Answer the recharge card correctly to continue.');
        }
        function aimAt(e){const arena=q('world'),world=arena.getBoundingClientRect(),pivot=origin(),x=(e.clientX-world.left)*arena.clientWidth/world.width,y=(e.clientY-world.top)*arena.clientHeight/world.height;angle=Math.max(-1.38,Math.min(1.38,Math.atan2(x-pivot.x,pivot.y-y)));aim();}
        function melt(target){target.classList.add('melt');for(const name of ['thaw','puddle']){const part=document.createElement('i');part.className='sb-'+name;part.setAttribute('aria-hidden','true');target.append(part);}for(let i=0;i<5;i++){const drop=document.createElement('i');drop.className='sb-drop';drop.setAttribute('aria-hidden','true');drop.style.setProperty('--drop-x',(25+i*12)+'%');drop.style.setProperty('--drop-delay',(.12+i*.075)+'s');target.append(drop);}for(let i=0;i<3;i++){const steam=document.createElement('i');steam.className='sb-steam';steam.setAttribute('aria-hidden','true');steam.style.setProperty('--steam-x',(25+i*20)+'%');steam.style.setProperty('--steam-delay',(i*.08)+'s');target.append(steam);}}
        function hit(i){if(state!=='falling'||!targets[i]||targets[i].disabled)return;const b=targets[i];melt(b);b.disabled=true;if(b.dataset.answer!==words[index].definition){score-=50;hud();status('Wrong snowflake! −50 points. Keep aiming for the correct answer.');if(score<=0)bury();return;}resolve(true);}
        function speedUI(){for(let n=1;n<=3;n++)q('speed'+n).setAttribute('aria-pressed',String(speed===n));q('reward').textContent='Correct hit: +'+(100*(state==='falling'||state==='paused'?rewardSpeed:speed))+' points · Speed '+speed;}
        function setSpeed(value){speed=value;if(state==='falling'||state==='paused')rewardSpeed=Math.min(rewardSpeed,speed);speedUI();}
        function resolve(correct){if(state!=='falling')return;held.clear();clearProjectiles();state='feedback';cancelAnimationFrame(raf);q('pause').disabled=true;targets.forEach(b=>b.disabled=true);if(correct){blasts++;score+=100*rewardSpeed;status('Melted! +'+(100*rewardSpeed)+' points and +1 blast.');}else{score-=25;status('Missed! −25 points. Correct answer: '+words[index].definition);for(let i=0;i<12;i++){const ball=document.createElement('i');ball.style.left=(i%4)*30+'%';ball.style.top=Math.floor(i/4)*35+'%';ball.style.setProperty('--sx',(i%2?600:-600)+'px');ball.style.setProperty('--sy',(i%3? -450:450)+'px');ball.style.animationDelay=(i*.035)+'s';q('barrage').append(ball);}q('drift').style.bottom='-85%';}hud();if(score<=0){bury();return;}timer=setTimeout(()=>{timer=null;if(dead)return;index++;if(index===24){finish();return;}if(index%8===0){state='ready';panel('Round '+(Math.floor(index/8)+1),index===8?'Larger snow. Faster falling.':'Snowballs incoming! Stay sharp.','Ready — blast!',question);}else question();},correct?1350:2200);}
        function bury(){held.clear();clearProjectiles();state='buried';score=0;hud();cancelAnimationFrame(raf);clearTimeout(timer);q('pause').disabled=true;targets.forEach(b=>b.disabled=true);q('beam').hidden=true;q('barrage').replaceChildren();for(let i=0;i<12;i++){const ball=document.createElement('i');ball.style.left=(i%4)*30+'%';ball.style.top=Math.floor(i/4)*35+'%';ball.style.setProperty('--sx',(i%2?600:-600)+'px');ball.style.setProperty('--sy',(i%3?-450:450)+'px');ball.style.animationDelay=(i*.035)+'s';q('barrage').append(ball);}q('drift').style.bottom='0%';status('Out of heat! Zero points — game over.');timer=setTimeout(()=>{timer=null;if(!dead)finish();},1500);}
        async function saveScore(){if(dead||saving||submitted||!scoreUrl)return;saving=true;q('save').textContent='Saving your score…';try{const response=await fetch(scoreUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({initials:board.dataset.initials,score,runId}),signal:abort.signal});const data=await response.json();if(!response.ok)throw new Error(data.error||'Could not save score.');if(dead)return;submitted=true;q('save').textContent='Class leaderboard · Top 3';const list=document.createElement('ol');data.scores.forEach(entry=>{const li=document.createElement('li');li.textContent=entry.initials+' — '+entry.score+' points';list.append(li);});q('save').append(list);}catch(error){if(dead)return;q('save').textContent='Your score could not be saved. ';const b=document.createElement('button');b.textContent='Retry saving';b.onclick=saveScore;q('save').append(b);}finally{saving=false;}}
        function finish(){clearProjectiles();state='over';root.dataset.finished='true';cancelAnimationFrame(raf);q('pause').disabled=true;panel(score===0?'Snowed under! Game over':'All three rounds complete!',score===0?'Your score reached zero. Try again!':score+' points · 24 words.','View leaderboard',()=>{q('save').scrollIntoView({block:'nearest'});});status(score===0?'Game over. Your score reached zero.':'All three rounds complete!');if(scoreUrl)saveScore();else localBoard(true);}
        function pause(){held.clear();if(state==='falling'){state='paused';cancelAnimationFrame(raf);q('pause').textContent='Resume';panel('Paused','The snow is waiting.','Resume',resume);}else if(state==='paused')resume();}
        function resume(){if(dead)return;state='falling';q('panel').hidden=true;q('pause').textContent='Pause';last=performance.now();raf=requestAnimationFrame(tick);}
        function key(e){if(e.target?.closest?.('#gameFullscreen,#gameRead,#gameBack,#gameAgain,dialog.game-reader')||['INPUT','TEXTAREA','SELECT'].includes(e.target?.tagName)||e.target?.isContentEditable)return;const k=e.key;if(e.shiftKey||k==='Shift')held.add('fine');else held.delete('fine');if((k==='ArrowLeft'||k==='ArrowRight')&&state==='falling'){e.preventDefault();held.add(k==='ArrowLeft'?'left':'right');if(!e.repeat)turn(k==='ArrowLeft'?-1:1,.012);}if((e.code==='Space'||k===' ')&&state==='falling'){e.preventDefault();if(!e.repeat)fire();}if(['1','2','3'].includes(k)&&!e.repeat)setSpeed(Number(k));if(k.toLowerCase()==='p'&&!e.repeat){e.preventDefault();pause();}}
        function keyup(e){if(e.key==='Shift')held.delete('fine');if(e.key==='ArrowLeft')held.delete('left');if(e.key==='ArrowRight')held.delete('right');if(e.code==='Space'&&state==='falling')e.preventDefault();}
        function blur(){held.clear();if(state==='falling')pause();}
        function localBoard(save){let entries=[];try{const stored=JSON.parse(localStorage.getItem('penina-snowblaster-local-v2')||'[]');if(Array.isArray(stored))entries=stored.filter(x=>/^[A-Z]{1,3}$/.test(x.initials)&&Number.isInteger(x.score)&&x.score>=0&&x.score<=7400);}catch(_){}if(save&&!submitted){entries.push({initials:board.dataset.initials,score});submitted=true;}entries.sort((a,b)=>b.score-a.score);entries=entries.slice(0,3);let persisted=true;try{if(save)localStorage.setItem('penina-snowblaster-local-v2',JSON.stringify(entries));}catch(_){persisted=false;}q('save').textContent='Local leaderboard · This browser only'+(persisted?'':' · Storage unavailable; scores last for this session');const list=document.createElement('ol');entries.forEach(entry=>{const li=document.createElement('li');li.textContent=entry.initials+' — '+entry.score+' points';list.append(li);});q('save').append(list);if(!entries.length){const p=document.createElement('p');p.textContent='No scores yet. Enter your initials and play!';q('save').append(p);}}
        for(let n=1;n<=3;n++)q('speed'+n).onclick=()=>setSpeed(n);
        for(const direction of ['left','right']){const button=q(direction);button.onpointerdown=e=>{if(state!=='falling')return;e.preventDefault();button.setPointerCapture(e.pointerId);held.add(direction);};button.onpointerup=button.onpointercancel=button.onlostpointercapture=()=>held.delete(direction);button.onclick=e=>{if(e.detail===0&&state==='falling')turn(direction==='left'?-1:1,.012);};}
        // A label can scroll without spending a blast; a completed tap still aims and fires.
        q('world').onpointermove=e=>{if(state==='falling'&&e.pointerType==='mouse'&&!held.has('left')&&!held.has('right'))aimAt(e);};q('world').onclick=e=>{if(state!=='falling'||e.target.closest('.sb-panel'))return;aimAt(e);fire();};q('fire').onclick=fire;q('pause').onclick=pause;document.addEventListener('keydown',key);document.addEventListener('keyup',keyup);window.addEventListener('blur',blur);hud();speedUI();q('pause').disabled=true;
        panel('Snowblaster!','You have 2 blasts. Aim with the arrows or mouse. Press Space, click, or tap to fire. Each correct hit earns another blast.','Start blasting',()=>{if(!/^[A-Z]{1,3}$/.test(board.dataset.initials||'')){if(!initials.reportValidity())return;board.dataset.initials=initials.value.trim().toUpperCase();}question();});
        let initials;if(!/^[A-Z]{1,3}$/.test(board.dataset.initials||'')){const label=document.createElement('label');label.textContent='Your initials (1–3 letters)';initials=document.createElement('input');initials.maxLength=3;initials.pattern='[A-Za-z]{1,3}';initials.required=true;initials.autocomplete='off';initials.setAttribute('aria-label','Your initials (1–3 letters)');label.append(initials);q('panel').append(label);initials.focus();}if(!scoreUrl)localBoard(false);
        return ()=>{dead=true;cancelAnimationFrame(raf);clearTimeout(timer);clearTimeout(shotTimer);clearProjectiles();held.clear();abort.abort();document.removeEventListener('keydown',key);document.removeEventListener('keyup',keyup);window.removeEventListener('blur',blur);};
    }

    function mountGames(groups, mountAsteroids, createAsteroids, mountChomp, scheduleClassTerms, mountFlappy, mountSnowblaster) {
        const doc = document, byId = id => doc.getElementById(id);
        const dialog = byId('gamesDialog'), board = byId('gameBoard'), feedback = byId('gameFeedback');
        const title = byId('gameTitle'), progress = byId('gameProgress'), next = byId('gameNext');
        const surface = byId('gameSurface');
        const fullscreen = byId('gameFullscreen'), again = byId('gameAgain'), back = byId('gameBack');
        const windowActions = fullscreen.parentElement, brand = back.parentElement, footer = again.parentElement;
        mountGameFullscreen(fullscreen, surface);
        const reader = byId('gameReader'), read = byId('gameRead'), statusBar = byId('gameStatus');
        const showReader = mountGameReader(reader);
        const readingFields = {
            quiz: '.game-term,.game-options button',
            lines: '.game-tile-copy', cards: '.game-tile-copy',
            chomp: '.word,.choices button,.dialog .feedback,.recap',
            flappy: '#fv-clue,#fv-world:has(#fv-overlay[hidden]) .answer,#fv-overlay p,#fv-feedback',
            snowblaster: '.sb-prompt,.sb-world:has(.sb-panel[hidden]) .sb-target:not(.melt) span,.sb-panel p,.sb-recharge button,.sb-status'
        };
        let stopReading = null;
        function mountReading(game, bar) {
            const selector = readingFields[game];
            const fields = () => [...board.querySelectorAll(selector)].filter(node =>
                node.clientHeight && getComputedStyle(node).visibility === 'visible');
            let readingQuestion = null;
            function measure() {
                if (reader.open && readingQuestion && !readingQuestion.isConnected) reader.close();
                fitCardLines(fields(), 10);
                read.hidden = !fields().some(node => node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1);
            }
            function containsField(node) {
                return node.nodeType === 1 && (node.matches(selector) || node.querySelector(selector));
            }
            // A refreshed question, reveal or answer can change which text needs the reader.
            const observer = new MutationObserver(records => {
                for (const record of records) {
                    if (record.target.closest(selector) || (record.type === 'attributes' && containsField(record.target)) ||
                        [...record.addedNodes, ...record.removedNodes].some(containsField)) {
                        measure();
                        break;
                    }
                }
            });
            observer.observe(board, {subtree:true, childList:true, attributes:true, attributeFilter:['hidden']});
            const resize = new ResizeObserver(measure);
            resize.observe(board);
            board.addEventListener('load', measure, true);
            let resume = null;
            function returnToPlay() {
                if (resume?.textContent === 'Resume') resume.click();
                resume = null; readingQuestion = null;
            }
            reader.addEventListener('close', returnToPlay);
            read.textContent = ['cards','lines'].includes(game) ? 'Read board' : 'Read full card';
            read.onclick = () => {
                const visible = fields();
                if (game === 'quiz' || game === 'lines' || game === 'cards') readingQuestion = visible[0];
                const content = visible.map(field => {
                    const row = element('div', undefined, 'game-reading-item');
                    row.dir = field.dir || 'auto';
                    row.append(...Array.from(field.childNodes, child => child.cloneNode(true)));
                    return row;
                });
                const pause = board.querySelector('#fv-pause,.sb-pause');
                if (pause && !pause.disabled && pause.textContent === 'Pause') {
                    pause.click();
                    resume = pause;
                }
                showReader(read.textContent, content);
            };
            bar.append(read);
            measure();
            return () => {
                observer.disconnect(); resize.disconnect();
                board.removeEventListener('load', measure, true);
                reader.removeEventListener('close', returnToPlay);
                if (reader.open) reader.close();
                read.onclick = null; read.hidden = true;
                statusBar.append(read);
            };
        }
        function restoreNavigation() {
            stopReading?.(); stopReading = null;
            delete surface.dataset.playing;
            windowActions.prepend(fullscreen);
            footer.append(again);
            brand.append(back);
        }
        function placeNavigation(game) {
            const controls = {asteroids:'.asteroids-corner',chomp:'.controls',flappy:'.actions',snowblaster:'.sb-controls'};
            const target = controls[game] && board.querySelector(controls[game]);
            const bar = target || statusBar;
            surface.dataset.playing = game;
            if (readingFields[game]) stopReading = mountReading(game, bar);
            bar.append(fullscreen);
            (board.querySelector('.asteroids-actions') || footer).append(again, back);
        }
        const language = byId('gameLanguage');
        const shuffle = values => {
            const result = values.slice();
            for (let i = result.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [result[i], result[j]] = [result[j], result[i]];
            }
            return result;
        };
        let mode = '', rows = [], offset = 0, score = 0, attempts = 0, selected = null, matched = new Set(), drag = null;
        let stopAsteroids = null, matchingCount = 0, cardRound = 1, matchingActive = false, matchingMistakes = 0;
        let matchingRunId='',totalTerms=0, mastered=new Set(), pending=new Set(), locked=false, timer=null, startedAt=0, finishedMs=0, runToken=0;
        function later(callback,ms){const token=runToken;const id=setTimeout(()=>{pending.delete(id);if(token===runToken)callback();},ms);pending.add(id);}
        function stopPending(){runToken++;pending.forEach(clearTimeout);pending.clear();clearInterval(timer);timer=null;locked=false;doc.getElementById('gameMistake')?.remove();}
        function mistake(text='Try again', onDismiss){
            doc.getElementById('gameMistake')?.remove();
            const overlay=element('div',undefined,'game-mistake');overlay.id='gameMistake';overlay.setAttribute('role','alert');
            overlay.append(element('span','×'),element('strong',text));board.append(overlay);locked=true;
            later(()=>{overlay.remove();locked=false;onDismiss?.();},800);
        }

        const labels = { quiz: 'Quick Quiz', lines: 'Connect the Words', cards: 'Match the Cards', asteroids: 'Vocabulary Asteroids', chomp: 'Chomp & Charge', flappy: 'Flappy Vocab', snowblaster: 'Snowblaster!' };
        function element(tag, text, className) {
            const node = doc.createElement(tag);
            if (text !== undefined) node.textContent = text;
            if (className) node.className = className;
            return node;
        }
        function button(text, action, className) {
            const node = element('button', text, className);
            node.type = 'button'; node.dir = 'auto'; node.onclick = action;
            return node;
        }
        function message(text) { feedback.textContent = text; }
        function clearSelection() {
            if (selected) { selected.node.classList.remove('selected'); selected.node.setAttribute('aria-pressed', 'false'); }
            selected = null;
        }
        function summary() {
            matchingActive = false; byId('gameAgain').hidden = false;
            clearInterval(timer);timer=null;
            board.replaceChildren(element('h3', 'Well done! Practice complete.'));
            if(mode==='cards'){board.append(element('p',`Time: ${(finishedMs/1000).toFixed(1)} seconds`));submitMatching();}
            progress.textContent = mode === 'quiz' ? `${mastered.size} of ${totalTerms} terms mastered · ${attempts} attempts` : `${rows.length} pairs matched in ${attempts} attempts`;
            message('Choose Play again for a fresh shuffle, or choose another game.');
            next.hidden = true;
        }
        function submitMatching(){
            const config=doc.getElementById('peninaClassConfig'),url=config?JSON.parse(config.textContent).matchingUrl:'';
            if(!url||window.location.protocol==='file:'){board.append(element('p','Play a published set from your class page to submit a time.'));return;}
            const status=element('p','Saving time automatically…');board.append(status);
            const result={milliseconds:finishedMs,language:language.value,matched:rows.length,runId:matchingRunId,initials:board.dataset.initials},token=runToken;
            fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(result)}).then(async response=>{const data=await response.json();if(!response.ok)throw new Error(data.error||'Could not save time.');if(token!==runToken)return;status.textContent='Top 3 fastest times';const set=new URL(url,window.location.href).searchParams.get('set');const entries=data.boards.find(group=>group.pathname===set&&group.language===result.language)?.scores||[];const ranking=element('ol');entries.slice(0,3).forEach(entry=>ranking.append(element('li',entry.initials+' — '+(entry.milliseconds/1000).toFixed(2)+' seconds')));board.append(ranking);}).catch(error=>{if(token===runToken)status.textContent=error.message;});
        }

        function endMatchingAfterMistakes() {
            finishedMs = Math.max(1, Math.round(performance.now() - startedAt));
            stopPending(); matchingActive = false; clearSelection();
            board.replaceChildren(element('h3', 'Game over — three incorrect matches.'), element('p', 'Choose Play again when you are ready for a new game.'));
            next.hidden = true; byId('gameAgain').hidden = false;
            updateProgress(); message('Your game has ended. It will not restart automatically.');
        }

        function updateProgress() {
            progress.textContent = mode === 'quiz' ? `${mastered.size} of ${totalTerms} terms mastered · ${attempts} attempts` : `${Math.min(rows.length,offset + matched.size)} of ${rows.length} pairs matched · ${attempts} attempts`+(mode==='cards'?` · Round ${cardRound} · ${Math.max(0,3-matchingMistakes)} attempts remaining · ${((finishedMs||performance.now()-startedAt)/1000).toFixed(1)} seconds`:'');
        }
        function quiz() {
            const row = rows[offset];
            const prompt=element('h3', row.term, 'game-term');renderStudyQuestion(prompt,row);board.append(prompt);
            const choices = element('div', undefined, 'game-options');
            let answered = false, tries=0;
            function showCorrectAnswer(feedbackText) {
                choices.querySelectorAll('button').forEach(choice => {
                    choice.disabled = true;
                    if (choice.textContent === row.definition) choice.classList.add('matched');
                });
                message(feedbackText);
                later(() => {
                    offset++;
                    render();
                }, 3000);
            }
            shuffle([row.definition, ...row.answers]).forEach(answer => {
                const node = button(answer, () => {
                    if (answered || locked || node.disabled) return;
                    tries++; attempts++;
                    const correct = answer === row.definition;
                    if(!correct){
                        node.disabled=true;node.classList.add('incorrect');
                        if(tries===1){mistake();message('Try again — one more chance.');updateProgress();return;}
                        answered=true;rows.splice(Math.min(rows.length,offset+3),0,row);
                        mistake('We’ll practice this one again', () => {
                            showCorrectAnswer('The correct definition is: '+row.definition+'. This term will return later.');
                        });
                        updateProgress();return;
                    }
                    answered=true;mastered.add(row.id);score++;
                    showCorrectAnswer('Correct! Great work.');
                    updateProgress();
                }, 'game-tile');
                choices.append(node);
            });
            board.append(choices);

        }

        function match(first, second) {
            if (locked || (mode === 'cards' && !matchingActive) || first.node.disabled || second.node.disabled || first.side === second.side) return;
            attempts++;
            // Match what is displayed: canonical Unicode and collapsed whitespace
            // are equivalent. Preserve case, punctuation, and Hebrew vowel marks.
            const definitions = [first.row.definition, second.row.definition].map(text => text.normalize('NFC').replace(/\s+/gu, ' ').trim());
            if (definitions[0] === definitions[1]) {
                const term = first.side === 'term' ? first : second;
                matched.add(term.row.id);
                [first.node, second.node].forEach(node => { node.disabled = true; node.classList.add('matched'); node.setAttribute('aria-pressed', 'false'); });
                if (mode === 'lines') {
                    const link = element('div', undefined, 'game-link');
                    board.querySelector('.game-lines').append(link);
                    link._ends = [first.node, second.node];
                    drawLines();
                }
                if(mode==='cards')[first.node,second.node].forEach(node=>{node.classList.add('popping');later(()=>{node.classList.add('popped');node.setAttribute('aria-hidden','true');},320);});
                message('Correct match!');
            } else {
                if (mode === 'cards' && ++matchingMistakes >= 3) { endMatchingAfterMistakes(); return; }
                mistake();message('✕ Try again — those do not match.');
            }
            clearSelection(); updateProgress();
            if (matched.size === matchingCount) {
                board.querySelectorAll('.game-tile').forEach(node => {node.disabled=true;}); message('All terms matched! The extra definitions were distractors.'); if(mode==='cards'){if(offset+matchingCount===rows.length)finishedMs=Math.max(1,Math.round(performance.now()-startedAt));later(()=>{offset+=matchingCount;if(offset<rows.length)cardRound++;render();},450);}else{next.hidden = false; next.focus();}
            }
        }
        function choose(item) {
            if (locked || item.node.disabled) return;
            if (selected?.node === item.node) { clearSelection(); return; }
            if (selected && selected.side !== item.side) { match(selected, item); return; }
            clearSelection(); selected = item;
            item.node.classList.add('selected'); item.node.setAttribute('aria-pressed', 'true');
            message(item.side === 'term' ? 'Now choose its definition.' : 'Now choose its term.');
        }
        function drawLine(line, a, b) {
            const box = board.getBoundingClientRect();
            const x = a.x - box.left, y = a.y - box.top;
            line.style.left = `${x}px`; line.style.top = `${y}px`;
            line.style.width = `${Math.hypot(b.x - a.x, b.y - a.y)}px`;
            line.style.transform = `rotate(${Math.atan2(b.y - a.y, b.x - a.x)}rad)`;
        }
        function center(node) {
            const box = node.querySelector('.game-dot').getBoundingClientRect();
            return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
        }
        function drawLines() {
            board.querySelectorAll('.game-link').forEach(link => {
                if (link._ends) drawLine(link, center(link._ends[0]), center(link._ends[1]));
            });
        }
        if (typeof ResizeObserver !== 'undefined') new ResizeObserver(drawLines).observe(board);
        window.addEventListener('resize', drawLines);
        function matching() {
            let group = rows.slice(offset, offset + 6);
            const seenTerms = new Set();
            const duplicate = group.findIndex(row => { const text=row.term.normalize('NFC').replace(/\s+/gu, ' ').trim(); if (seenTerms.has(text)) return true; seenTerms.add(text); return false; });
            if (duplicate > 0) group = group.slice(0, duplicate);
            const items = [];
            const key = text => text.normalize('NFKC').toLowerCase().replace(/[\u0591-\u05c7]/g, '').replace(/[^\p{L}\p{N}]/gu, '');
            function distractors() {
                const used = new Set(group.map(row => key(row.definition)));
                return shuffle(group.flatMap(row => row.answers)).filter(definition => {
                    const value=key(definition);
                    if(used.has(value))return false;
                    used.add(value);return true;
                }).slice(0,3).map((definition,i)=>({id:'extra-'+i,definition}));
            }
            let extras = distractors();
            // Reserve three decoys even when all saved alternatives belong to this vocabulary set.
            while(extras.length<3 && group.length>1){group=group.slice(0,-1);extras=distractors();}
            matchingCount = group.length;
            const makeTile = (row, side) => {
                const item = { row, side };
                item.node = button(side === 'term' ? row.term : row.definition, () => choose(item), `game-tile game-${side}`);
                item.node.setAttribute('aria-label', `${side === 'term' ? 'Term' : 'Definition'}: ${item.node.textContent}`);
                item.node.setAttribute('aria-pressed', 'false');
                const copy=element('span',side==='term'?row.term:row.definition,'game-tile-copy');
                if(side==='term')renderStudyQuestion(copy,row);
                item.node.replaceChildren(copy);
                if (mode === 'lines') {
                    const dot = element('span', undefined, 'game-dot');
                    dot.setAttribute('aria-hidden', 'true'); item.node.append(dot);
                }
                items.push(item); return item.node;
            };
            if (mode === 'cards') {
                const grid = element('div', undefined, 'game-card-grid');
                shuffle([...group.flatMap(row => [makeTile(row, 'term'), makeTile(row, 'definition')]), ...extras.map(row=>makeTile(row,'definition'))]).forEach(node => grid.append(node));
                board.append(grid);
            } else {
                const columns = element('div', undefined, 'game-columns');
                ['term', 'definition'].forEach(side => {
                    const column = element('div', undefined, 'game-column');
                    column.append(element('h3', side === 'term' ? 'Terms' : 'Definitions'));
                    shuffle(side==='term'?group:[...group,...extras]).forEach(row => column.append(makeTile(row, side)));
                    columns.append(column);
                });
                board.append(element('div', undefined, 'game-lines'), columns);
                items.forEach(item => {
                    let suppressPointerClick = false, secondaryPointerId = null;
                    item.node.onclick = (event = { detail: 0 }) => {
                        if (secondaryPointerId !== null && event.pointerId === secondaryPointerId) return;
                        if (event.detail !== 0 && suppressPointerClick) { suppressPointerClick = false; return; }
                        choose(item);
                    };
                    item.node.onpointerdown = event => {
                        if (event.isPrimary === false) { secondaryPointerId = event.pointerId; return; }
                        secondaryPointerId = null;
                        suppressPointerClick = false;
                        if (locked || drag || item.node.disabled || event.button !== 0 || !event.target.closest('.game-dot')) return;
                        drag = { item, pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, moved: false, line: element('div', undefined, 'game-link dragging') };
                        board.querySelector('.game-lines').append(drag.line);
                        item.node.setPointerCapture(event.pointerId);
                    };
                    item.node.onpointermove = event => {
                        if (!drag || drag.item !== item || drag.pointerId !== event.pointerId) return;
                        const end = { x: event.clientX, y: event.clientY };
                        if (Math.hypot(end.x - drag.start.x, end.y - drag.start.y) > 6) { drag.moved = true; clearSelection(); }
                        drawLine(drag.line, center(item.node), end);
                    };
                    item.node.onpointerup = event => {
                        if (!drag || drag.item !== item || drag.pointerId !== event.pointerId) return;
                        const moved = drag.moved;
                        drag.line.remove(); drag = null;
                        if (!moved) return;
                        const target = doc.elementFromPoint(event.clientX, event.clientY);
                        const other = items.find(candidate => candidate.node === target?.closest('.game-tile'));
                        if (other && !other.node.disabled && other.side !== item.side) match(item, other);
                        else message('Drag from the dot on a term to the dot on its definition in the other column.');
                        // Keep suppression through a delayed synthesized click. The
                        // next pointerdown resets it; keyboard activation stays native.
                        suppressPointerClick = true;
                    };
                    item.node.onpointercancel = item.node.onlostpointercapture = event => {
                        if (!drag || drag.item !== item || drag.pointerId !== event.pointerId) return;
                        suppressPointerClick = drag.moved;
                        drag.line.remove(); drag = null;
                    };
                });
            }
            next.textContent = offset + group.length === rows.length ? 'See results' : 'Next round';
            next.onclick = () => { offset += group.length; render(); };
        }
        function render() {
            clearSelection(); matched = new Set(); drag = null;
            board.replaceChildren(); message(''); next.hidden = true;
            if (offset >= rows.length) { summary(); return; }
            updateProgress(); mode === 'quiz' ? quiz() : matching();
            title.focus({preventScroll:true});
        }
        async function prepare(value) {
            if (matchingActive) return;
            restoreNavigation();
            stopPending();stopAsteroids?.();stopAsteroids=null;clearSelection();mode=value;
            byId('gameBack').hidden=false;
            byId('gameClose').hidden=true;
            dialog.setAttribute('aria-labelledby','lobbyTitle');
            byId('gameLobby').dataset.mode=value;
            byId('gameMenu').hidden=true;byId('gamePlay').hidden=true;byId('gameLobby').hidden=false;
            const heading=byId('lobbyTitle'),scores=byId('lobbyScores'),note=byId('lobbyNote');
            byId('lobbyHelp').textContent=value==='cards'?'Each round shows up to six terms. Match each term with its definition. Continue until every word is matched once. Three incorrect matches end the game.':value==='asteroids'?'There are 3 rounds: asteroids, pursuing Martians, then enemy ships.':value==='flappy'?'Choose a bird, flap through the correct answers, and earn a place in the top three. Three rounds of five words, with three lives total.':value==='snowblaster'?'Start with 2 blasts. Each correct hit earns 1 blast. When you run out, answer a recharge card correctly to earn 1 blast. Aim with the arrow keys or mouse. Hold Shift for fine aim. Press Space, click, or tap to fire. Speed 1 / 2 / 3 earns 100 / 200 / 300 points; wrong blasts lose 50 points. Play three rounds of eight words: snowflakes, heavy snow, and snowballs. Missed correct answers lose 25 points. Start with 200; zero means game over.':value==='chomp'?'Clear the maze, dodge ghosts, and power up with your vocabulary.':'';
            heading.textContent=labels[value];scores.replaceChildren();
            const ranked=value==='cards'||value==='asteroids'||value==='flappy'||value==='snowblaster';
            byId('lobbyRankingTitle').hidden=!ranked;
            note.textContent=ranked?'Loading top three…':'Ready to practice?';
            const launch=byId('gameLaunch'),token=runToken;
            let initials=byId('gameInitials');
            if(!initials){const label=element('label','Your initials (1–3 letters) ');initials=element('input');initials.id='gameInitials';initials.maxLength=3;initials.pattern='[A-Za-z]{1,3}';initials.required=true;label.append(initials);launch.before(label);}
            initials.parentNode.hidden=!ranked;
            launch.onclick=()=>{if(token!==runToken)return;if(ranked){if(!initials.reportValidity())return;board.dataset.initials=initials.value.toUpperCase();}byId('gameLobby').hidden=true;start(value);};
            heading.focus();
            if(!ranked)return;
            const config=doc.getElementById('peninaClassConfig');
            const settings=config?JSON.parse(config.textContent):{};
            let url=value==='cards'?settings.matchingUrl:settings.leaderboardUrl;if((value==='flappy'||value==='snowblaster')&&url){const target=new URL(url,window.location.href);target.searchParams.set('game',value);url=target.href;}
            if(!url||window.location.protocol==='file:'){note.textContent='Class records are available when you open a published set online.';return;}
            try{
                const response=await fetch(url,{cache:'no-store'});if(!response.ok)throw new Error();
                const data=await response.json();if(token!==runToken)return;
                const set=new URL(url,window.location.href).searchParams.get('set');
                const entries=value==='cards'?(data.boards.find(group=>group.pathname===set&&group.language===language.value)?.scores||[]):data.scores;
                entries.slice(0,3).forEach(entry=>scores.append(element('li',entry.initials+' — '+(value==='cards'?(entry.milliseconds/1000).toFixed(2)+' seconds':entry.score.toLocaleString()+' points'))));
                note.textContent=entries.length?(value==='cards'?'Fastest matching times. The timer starts when you press Launch.':'Highest scores in your class.'):'No scores yet.';
            }catch(_error){if(token===runToken)note.textContent='Scores are temporarily unavailable. You can still launch the game.';}
        }
        function start(value) {
            if (matchingActive) return;
            stopPending();stopAsteroids?.(); stopAsteroids = null;
            matchingRunId=typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
            mastered=new Set();startedAt=performance.now();finishedMs=0;totalTerms=groups[language.value].length;
            matchingActive = value === 'cards'; matchingMistakes = 0; again.hidden = false;
            cardRound = 1; mode = value; rows = scheduleClassTerms(groups[language.value]);totalTerms=rows.length; offset = score = attempts = 0;
            byId('gameMenu').hidden = true; byId('gamePlay').hidden = false;
            title.textContent = labels[mode];
            if (mode === 'snowblaster') {
                next.hidden=true;message('');progress.textContent='';byId('gameHelp').textContent='';
                stopAsteroids=mountSnowblaster({board,rows});
            } else if (mode === 'flappy') {
                next.hidden=true;message('');progress.textContent='';byId('gameHelp').textContent='';
                stopAsteroids=mountFlappy({board,rows});
            } else if (mode === 'chomp') {
                next.hidden = true; message(''); progress.textContent = '';
                byId('gameHelp').textContent = '';
                stopAsteroids = mountChomp({ board, rows });
            } else if (mode === 'asteroids') {
                board.replaceChildren(); next.hidden = true; message('');
                byId('gameHelp').textContent = 'Each correct answer refills 10 shots and 5 jet bursts. After five thrust presses, answer a new question. There are 3 rounds: asteroids, pursuing Martians, then enemy ships. Hits cost 150 points; wrong answers cost 25. Zero points means game over.';
                stopAsteroids = mountAsteroids({ board, rows, createEngine: createAsteroids, showReader, setFeedback: message, setProgress: text => { if (progress.textContent !== text) progress.textContent = text; } });
            } else {
                byId('gameHelp').textContent = mode === 'quiz' ? 'You have two chances. Miss twice and the term returns later.' : mode === 'lines'
                ? 'Match every term; extra definitions will remain unused. Drag from the dot inside a term oval to the dot inside its definition oval. You can also click or use Tab and Enter to select each pair.'
                : 'Each round shows up to six terms. Match the words in each round; emphasized lists return more often; correct pairs pop away. Three incorrect matches across the entire game end the game. Extra definitions will remain unused. Race the clock!';
                if(mode==='cards')timer=setInterval(updateProgress,100);
                render();
            }
            placeNavigation(mode);
            dialog.setAttribute('aria-labelledby','gameTitle');
        }
        function menu() {
            restoreNavigation();
            dialog.setAttribute('aria-labelledby','gamesTitle');
            matchingActive = false;
            stopAsteroids?.(); stopAsteroids = null;
            stopPending();mode = ''; clearSelection(); board.replaceChildren(); drag = null;
            byId('gameBack').hidden = true; byId('gameClose').hidden = false;
            byId('gameMenu').hidden = false; byId('gamePlay').hidden = true;byId('gameLobby').hidden=true;
            byId('gameMenu').querySelector('button')?.focus();
        }
        Object.keys(groups).forEach(value => {
            const option = element('option', `${value === 'english' ? 'English' : 'Hebrew'} (${groups[value].length} terms)`);
            option.value = value; language.append(option);
        });
        dialog.querySelectorAll('[data-game]').forEach(node => { node.onclick = () => prepare(node.dataset.game); });
        again.onclick = () => {
            // An explicit replay abandons the current timed run before returning to its lobby.
            matchingActive = false;
            prepare(mode);
        };
        byId('gameBack').onclick = menu;
        byId('gameClose').onclick = () => dialog.close();
        byId('gamify').onclick = () => { menu(); dialog.showModal(); };
        dialog.addEventListener('close', () => { menu(); byId('gamify').focus(); });
        if (window.location.hash === '#gamify') byId('gamify').click();
    }

    function gamesMarkup(groups, disabledGames = []) {
        if (!Object.keys(groups).length) return '';
        return `<style>
.asteroids-question{max-height:100%;overflow:auto}.game-tile .study-picture{pointer-events:none}.study-picture img{border-radius:6px}.sb-prompt{max-height:250px;overflow:auto}
.gamify-button{display:block;width:100%;margin-top:14px;padding:14px;border:0;border-radius:16px;background:#7024b5;color:#ffec55;font-size:25px;font-weight:950;letter-spacing:1px;text-shadow:1px 2px #421570;cursor:pointer}.gamify-button:hover{background:#591a93}.games-dialog{width:min(960px,95vw);max-height:92vh;overflow:auto;border:0;border-radius:24px;padding:24px;background:#faf7ff;color:#241632}.games-dialog::backdrop{background:#201030b8}.games-dialog button{min-height:44px;cursor:pointer}.games-dialog button:focus-visible,.games-dialog select:focus-visible{outline:3px solid #7024b5;outline-offset:3px}.games-dialog [hidden]{display:none!important}.games-heading,.game-footer{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}.games-heading{align-items:flex-start}.games-brand{display:grid;justify-items:start;gap:10px}.games-heading h2{margin:0;color:#7024b5}.game-menu-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-top:24px}.game-menu-options button{padding:22px;font-size:20px;border-color:#cab5e0}.games-dialog select{padding:10px;max-width:100%;font:inherit}.game-board{position:relative;margin:20px 0}.game-term{text-align:center;font-size:32px}.game-options{display:grid;gap:12px}.game-tile{overflow-wrap:anywhere;white-space:normal;font-size:19px;padding:16px;border:2px solid #c9b6dd;background:white;color:#241632}.game-tile.selected{border-color:#7024b5;box-shadow:0 0 0 3px #dfc5f8}.game-tile.matched{background:#dcf6e3;border-color:#21823b;color:#164f26;opacity:1}.game-tile.incorrect{background:#ffe1dc;border-color:#b43d2b;opacity:1}.game-card-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}.game-card-grid .game-tile{min-height:115px}.game-term.game-tile{font-size:23px}.game-columns{display:grid;grid-template-columns:1fr 1fr;gap:60px;position:relative}.game-column{display:grid;gap:12px;align-content:start;min-width:0}.game-column h3{text-align:center}.game-column .game-tile{position:relative;touch-action:none;user-select:none;min-height:70px;border-radius:999px;padding:16px 38px}.game-dot{position:absolute;top:50%;transform:translateY(-50%);width:18px;height:18px;border-radius:50%;background:#7024b5;box-shadow:0 0 0 5px #7024b51a;cursor:crosshair}.game-term .game-dot{right:10px}.game-definition .game-dot{left:10px}.game-lines{position:absolute;inset:0;pointer-events:none}.game-link{z-index:1;position:absolute;height:4px;background:#21823b;transform-origin:0 50%;border-radius:4px}.game-link.dragging{background:#7024b5;z-index:2}.game-feedback{min-height:28px;font-weight:800}.game-footer{margin-top:20px}@media(max-width:540px){.games-dialog{padding:16px}.game-card-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.game-columns{gap:24px}.game-tile{padding:10px;font-size:16px}}@media print{.games-dialog,.gamify-button{display:none!important}}
.game-lobby{max-width:480px;margin:24px auto;text-align:center}.game-lobby ol{padding:0;list-style-position:inside}.game-lobby li{padding:12px;border-bottom:1px solid #e2d7ed;font-size:20px;font-weight:750}.game-lobby p{color:#675772;line-height:1.5}.game-launch{display:block;width:100%;margin-top:22px;background:#7024b5;color:#fff;font-size:22px;font-weight:850}.game-mistake{position:fixed;inset:0;z-index:100;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#fff3f0e8;color:#c52638;pointer-events:auto;text-align:center}.game-mistake span{font-size:min(55vh,300px);line-height:.9;font-weight:900}.game-mistake strong{font-size:clamp(24px,5vw,44px)}@keyframes card-pop{35%{transform:scale(1.12);background:#b0f2c9}100%{transform:scale(.1);opacity:0}}.game-tile.popping{animation:card-pop .32s ease-out forwards;pointer-events:none}.game-tile.popped{visibility:hidden;pointer-events:none}@media(prefers-reduced-motion:reduce){.game-tile.popping{animation:none;opacity:0}}.game-menu-intro{font-size:20px;color:#514169}.game-menu-options button{display:flex;flex-direction:column;align-items:flex-start;text-align:left;gap:10px;min-height:170px;padding:24px!important;background:linear-gradient(135deg,#f2e7ff,#e5f5ff);border:2px solid #cbb4ef;box-shadow:0 8px 20px #39225714}.game-menu-options button:nth-child(2){background:linear-gradient(135deg,#dcfaf1,#e5f5ff)}.game-menu-options button:nth-child(3){background:linear-gradient(135deg,#fff0d7,#ffe6ed)}.game-menu-options button:nth-child(4){background:linear-gradient(135deg,#291447,#243d79);color:white}.game-menu-options strong{font-size:22px}.game-menu-options small{font-size:14px;line-height:1.5}.game-icon{font-size:34px}.asteroids-hud{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:12px 16px;background:#26163e;color:#fff;border-radius:16px 16px 0 0}.asteroids-hud b{font-size:23px;color:#ffec55;margin-left:5px}.asteroids-hud button{background:#fff;color:#26163e}.asteroids-arena{position:relative;background:#0c1026;border-radius:0 0 16px 16px;overflow:hidden}.asteroids-arena canvas{display:block;width:100%;height:auto;min-height:250px;object-fit:contain;outline-offset:-4px}.asteroids-arena canvas:focus-visible{outline:3px solid #ffec55}.asteroids-overlay{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:16px;background:#0c1026d9;overflow:auto}.asteroids-question{width:min(100%,600px);max-height:100%;overflow:auto;padding:20px;border:1px solid #a089d0;border-radius:18px;background:#faf7ff;color:#241632}.asteroids-question h3{margin:0;font-size:22px}.asteroids-question p{margin:12px 0}.asteroids-question .asteroids-term{font-size:30px;font-weight:850;text-align:center}.asteroids-options{display:grid;grid-template-columns:1fr 1fr;gap:8px}.asteroids-options button{white-space:normal;overflow-wrap:anywhere;padding:10px;font-size:16px;min-height:44px}.asteroids-options button.correct{background:#dcf6e3;border-color:#21823b;color:#164f26;opacity:1}.asteroids-options button.wrong{background:#ffe1dc;border-color:#b43d2b;color:#792519;opacity:1}.asteroids-result{font-weight:800;overflow-wrap:anywhere}.asteroids-continue{background:#7024b5;color:#ffec55;width:100%;font-weight:850}.asteroids-controls{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:12px}.asteroids-controls button{touch-action:none;user-select:none;background:#eee4fc;color:#351454;font-size:16px;padding:12px 4px}.asteroids-controls button[data-flight=fire]{background:#7024b5;color:#ffec55}.asteroids-rules{font-size:13px;line-height:1.7;color:#5e526f}@media(max-width:540px){.game-menu-options{grid-template-columns:1fr}.asteroids-arena canvas{min-height:240px}.asteroids-overlay{position:relative;padding:10px}.asteroids-overlay[hidden]{display:none!important}.asteroids-arena:has(.asteroids-overlay:not([hidden])) canvas{display:none}.asteroids-question{padding:16px}.asteroids-options{grid-template-columns:1fr}.asteroids-controls button{font-size:13px}.asteroids-hud{padding:10px;font-size:13px}.asteroids-hud b{font-size:20px}}

/* Keep each game's reading panels and playing field anchored as content changes.
   Long questions/answers scroll; their font does not shrink to fit a word box. */
#gamesDialog{height:92svh;scrollbar-gutter:stable}
#gamesDialog:has(>.game-fullscreen){inset:0;box-sizing:border-box;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border-radius:0;scrollbar-gutter:auto}
#gameSurface.game-fullscreen{box-sizing:border-box;width:100%;height:100%;padding:clamp(12px,2vw,24px);overflow:auto;background:#faf7ff;color:#241632}
.games-window-actions{display:flex;flex-wrap:wrap;gap:8px}
#gamesDialog .game-board{min-width:0}
#gamesDialog #gameProgress:not(:empty){height:3.9em;line-height:1.3;overflow:auto;overscroll-behavior:contain}
#gamesDialog .game-feedback{height:54px;overflow:auto;overscroll-behavior:contain}
#gamesDialog .game-board>h3.game-term{height:144px;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;margin:8px 0 12px;font-size:24px;line-height:1.35}
#gamesDialog .game-options{grid-template-rows:repeat(6,64px);align-content:start}
#gamesDialog .game-options .game-tile{height:64px;min-height:64px;overflow:auto;overscroll-behavior:contain;padding:8px 12px;font-size:18px;line-height:1.3}
#gamesDialog .game-card-grid{grid-auto-rows:160px}
#gamesDialog .game-card-grid .game-tile{height:160px;min-height:0}
#gamesDialog .game-column{grid-template-rows:32px;grid-auto-rows:128px}
#gamesDialog .game-column h3{margin:0}
#gamesDialog .game-column .game-tile{height:128px;min-height:0;padding:10px 28px;touch-action:pan-y}
#gamesDialog .game-tile-copy{display:block;max-height:100%;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;font-size:18px;line-height:1.3;touch-action:pan-y}
#gamesDialog .game-dot{touch-action:none}
#gamesDialog .asteroids-question{box-sizing:border-box;height:680px;max-height:100%}
#gamesDialog .asteroids-term{height:128px;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;font-size:24px;line-height:1.35}
#gamesDialog .asteroids-options{grid-template-rows:repeat(3,64px)}
#gamesDialog .asteroids-options button{height:64px;overflow:auto;font-size:18px;line-height:1.3}
#gamesDialog .asteroids-result{height:64px;overflow:auto}
#gamesDialog #chomp-game .arena{height:520px;min-height:520px}
#gamesDialog #chomp-game canvas{max-height:100%;object-fit:contain}
#gamesDialog #chomp-game .shade{height:100%;overflow:auto;align-items:start}
#gamesDialog #chomp-game .dialog{height:480px;overflow:auto}
#gamesDialog #chomp-game .word{height:128px;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;font-size:24px;line-height:1.35}
#gamesDialog #chomp-game .choices{grid-template-rows:repeat(2,88px)}
#gamesDialog #chomp-game .choices button{height:88px;overflow:auto;font-size:18px;line-height:1.3;padding:8px}
#gamesDialog #chomp-game .feedback{height:64px;overflow:auto}
#gamesDialog #fv-demo .clue{height:180px;min-height:180px}
#gamesDialog #fv-clue{height:128px;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;font-size:24px;line-height:1.35}
#gamesDialog #fv-demo .answer{align-items:safe center;overscroll-behavior:contain;touch-action:pan-y}
#gamesDialog .sb .sb-prompt{height:144px;max-height:144px;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;font-size:24px;line-height:1.35;touch-action:pan-y}
#gamesDialog .sb .sb-target span{max-height:120px;overflow:auto;overscroll-behavior:contain;touch-action:pan-y;pointer-events:auto}
#gamesDialog .sb .sb-status{height:54px;overflow:auto}
@media(max-width:540px){
 #gamesDialog .asteroids-options{grid-template-rows:repeat(6,64px)}
}
#gameLobby[data-mode]{margin:8px auto}
#gameLobby[data-mode] :is(h2,h3,p,ol){margin:4px 0}
#gameLobby[data-mode] li{padding:3px;font-size:16px}
#gameLobby[data-mode] .game-launch{margin-top:6px}
@media(max-height:560px){
 #gamesDialog:has(#gameLobby[data-mode]:not([hidden])){box-sizing:border-box;height:100vh;height:100dvh;max-height:100dvh;padding:4px 8px}
 #gameSurface:has(#gameLobby[data-mode]:not([hidden])) .games-brand{display:flex;align-items:center}
 #gameLobby[data-mode]{max-width:700px;line-height:1.1}
 #gameLobby[data-mode] li{display:inline-block;padding:3px 8px}
}
/* Asteroids keeps the flight controls and navigation in view while the arena takes the remaining height. */
#gamesDialog:has(>.asteroids-active:not(.game-fullscreen)){box-sizing:border-box;height:94vh;height:94dvh;max-height:100dvh;padding:clamp(6px,1.5vmin,16px);overflow:hidden;scrollbar-gutter:auto}
#gameSurface.asteroids-active,.asteroids-active #gamePlay{height:100%;min-height:0;display:flex;flex-direction:column}
.asteroids-active .games-heading,.asteroids-active .game-footer,.asteroids-active #gameHelp{display:none}
.asteroids-active #gameProgress,.asteroids-active #gameFeedback{position:absolute;width:1px;height:1px!important;overflow:hidden;clip-path:inset(50%);margin:0;padding:0}
.asteroids-active #gameTitle{margin:0 0 4px;font-size:clamp(15px,2.8vmin,24px);line-height:1.1}
.asteroids-active #gameBoard{flex:1;min-height:0;margin:0;display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr) auto auto}
.asteroids-active .asteroids-hud{gap:3px 10px;padding:4px 8px;font-size:clamp(11px,2vmin,15px);line-height:1.1}
.asteroids-active .asteroids-hud span{white-space:nowrap}
.asteroids-active .asteroids-hud b{font-size:1.2em;margin:0}
.asteroids-active .asteroids-hud button,.asteroids-active .asteroids-actions button,.asteroids-corner button,.asteroids-page-tools button{font:600 14px/1.15 system-ui;min-height:36px;padding:5px 10px;width:auto}
.asteroids-active .asteroids-arena{min-height:0}
.asteroids-active .asteroids-arena canvas{width:100%;height:100%;min-height:0;object-fit:fill}
.asteroids-active .asteroids-overlay{position:absolute;inset:0 0 46px;box-sizing:border-box;overflow:hidden;padding:4px}
#gamesDialog .asteroids-active .asteroids-question{box-sizing:border-box;min-width:0;width:min(100%,820px);height:100%;max-height:100%;padding:clamp(3px,1vmin,10px);margin:0;overflow:hidden;display:flex;flex-direction:column;justify-content:center;gap:4px}
#gamesDialog .asteroids-active .asteroids-question:has(.asteroids-options){display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr) minmax(0,2fr);justify-content:stretch;align-content:stretch}
.asteroids-active .asteroids-question h3{font-size:clamp(14px,2.6vmin,21px);line-height:1.1}
#gamesDialog .asteroids-active .asteroids-term{height:auto;min-height:0;margin:0;scrollbar-gutter:auto;overflow:auto;font-size:clamp(16px,3vmin,24px);line-height:1.2;align-content:safe center}
#gamesDialog .asteroids-active .asteroids-options{min-height:0;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:none;grid-auto-rows:minmax(0,1fr);gap:4px}
#gamesDialog .asteroids-active .asteroids-options button{height:auto;min-height:0;overflow:auto;font-size:clamp(14px,2.5vmin,19px);line-height:1.15;padding:3px 6px}
.asteroids-active .asteroids-options button::before{content:attr(data-letter) ". " / "";font-weight:bold}
#gamesDialog .asteroids-active .asteroids-result{height:auto;max-height:2.6em;margin:0;font-size:14px;line-height:1.2}
.asteroids-active .asteroids-result:empty,.asteroids-active .asteroids-open-scores{display:none}
.asteroids-active .asteroids-leaderboard ol{margin:4px 0;padding-inline-start:2em}
.asteroids-active .asteroids-question>p:not(.asteroids-term){margin:2px 0}
.asteroids-active .asteroids-question .asteroids-continue{min-height:30px;padding:4px}
.asteroids-corner{position:absolute;bottom:max(4px,env(safe-area-inset-bottom));right:max(4px,env(safe-area-inset-right));display:flex;gap:5px;z-index:2}
.asteroids-corner button{background:#1c2344;color:#fff;border:1px solid #abb4d8;border-radius:8px}
.asteroids-active .asteroids-controls{gap:4px;margin:0}
.asteroids-active .asteroids-controls button{min-height:40px;padding:4px}
.asteroids-navigation{text-align:left}
.asteroids-active .asteroids-rules{margin:3px 0;font-size:13px;line-height:1.15}
.asteroids-actions,.asteroids-page-tools{display:flex;align-items:center;gap:6px}
#gamesDialog:has(>.asteroids-active.game-fullscreen){height:100dvh}
#gameSurface.asteroids-active.game-fullscreen{padding:0;overflow:hidden;background:#0c1026}
.asteroids-active.game-fullscreen #gameBoard{grid-template-rows:minmax(0,1fr) auto}
.asteroids-active.game-fullscreen #gameTitle,.asteroids-active.game-fullscreen .asteroids-navigation,.asteroids-active.game-fullscreen .asteroids-hud{display:none}
.asteroids-active.game-fullscreen .asteroids-arena{border-radius:0}
.asteroids-active.game-fullscreen .asteroids-controls{padding:0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}
/* During flight, keep the instruments and Pause inside the arena without making a header row. */
.asteroids-active.game-fullscreen #gameBoard:has(#asteroidOverlay[hidden]) .asteroids-hud{display:flex;position:absolute;z-index:1;top:env(safe-area-inset-top);left:env(safe-area-inset-left);max-width:100%;box-sizing:border-box;border-radius:0 0 8px 0;background:#0c1026c9;pointer-events:none}
.asteroids-active.game-fullscreen .asteroids-hud button{pointer-events:auto}
.asteroids-reader{box-sizing:border-box;width:min(90vw,700px);height:min(84vh,600px);height:min(84dvh,600px);margin:auto;padding:12px;background:#faf7ff;color:#241632;border:1px solid #a089d0;border-radius:12px}
.asteroids-reader[open]{display:grid;grid-template-rows:auto minmax(0,1fr) auto;gap:8px;overflow:hidden}
.asteroids-reader::backdrop{background:#0c1026c9}
.asteroids-reader h3,.asteroids-pages p{margin:0 0 6px}
.asteroids-pages{column-count:1;column-gap:0;column-fill:auto;overflow:hidden;overflow-wrap:anywhere;white-space:pre-wrap;font:17px/1.4 system-ui}
.asteroids-page-tools{flex-wrap:wrap;justify-content:center}
@media(max-width:600px),(max-height:560px){
 #gamesDialog:has(>.asteroids-active:not(.game-fullscreen)){width:100%;max-width:none;height:100vh;height:100dvh;margin:0;border-radius:0}
 .asteroids-active .asteroids-hud{justify-content:flex-start;gap:3px 6px}
}
@media(orientation:landscape) and (max-height:560px){
 .asteroids-active #gameTitle,.asteroids-active .asteroids-leaderboard{display:none}
 .asteroids-active .asteroids-open-scores{display:block}
 .asteroids-navigation{display:flex;align-items:center;gap:8px}
 .asteroids-active .asteroids-overlay{inset:0 104px 0 0}
 .asteroids-corner{align-items:flex-end;flex-direction:column}
 #gamesDialog .asteroids-active .asteroids-question:has(.asteroids-options){grid-template-columns:minmax(0,2fr) minmax(0,3fr);grid-template-rows:auto minmax(0,1fr) auto auto}
 .asteroids-active .asteroids-options{grid-column:2;grid-row:1 / -1}
 .asteroids-active .asteroids-term,.asteroids-active .asteroids-result,.asteroids-active .asteroids-continue{grid-column:1}
}
/* Keep the active board and its controls within one viewport. The menu and rules live outside play. */
#gameStatus{display:contents}
.game-board>.game-mistake{position:absolute}
#gamesDialog:has(>[data-playing]:not(.game-fullscreen)){box-sizing:border-box;height:94vh;height:94dvh;max-height:100dvh;padding:clamp(6px,1.5vmin,16px);overflow:hidden;scrollbar-gutter:auto}
#gameSurface[data-playing]:not(.asteroids-active),#gameSurface[data-playing]:not(.asteroids-active) #gamePlay{box-sizing:border-box;height:100%;min-height:0;display:flex;flex-direction:column;gap:4px}
#gameSurface[data-playing] .games-heading{display:none}
#gameSurface[data-playing] #gameTitle{margin:0;font-size:clamp(17px,2.7vmin,24px);line-height:1.15}
#gameSurface[data-playing] #gameBoard{flex:1;min-height:0;margin:0}
#gameSurface[data-playing] #gameHelp{margin:0;font-size:13px;line-height:1.2}
#gameSurface[data-playing] :is(#gameHelp,#gameProgress):empty{display:none}
#gameSurface[data-playing] #gameProgress:not(:empty){height:2.45em;margin:0;font-size:14px;line-height:1.2;font-variant-numeric:tabular-nums}
#gameSurface[data-playing] .game-footer{margin:0;justify-content:flex-start;align-items:center;gap:6px;flex-wrap:nowrap}
#gameSurface[data-playing] :is(#gameAgain,#gameBack,#gameNext,#gameFullscreen,#gameRead){width:auto;min-height:36px;margin:0;padding:4px 9px;font:650 14px/1.15 system-ui;border-radius:8px}
#gameSurface[data-playing] #gameFullscreen{margin-inline-start:auto;background:#28203b;color:white;border:1px solid #a89bbc;white-space:nowrap}
#gameSurface[data-playing].game-fullscreen:not(.asteroids-active){padding:max(4px,env(safe-area-inset-top)) max(6px,env(safe-area-inset-right)) max(4px,env(safe-area-inset-bottom)) max(6px,env(safe-area-inset-left));overflow:hidden}
#gameSurface[data-playing].game-fullscreen :is(#gameTitle,#gameHelp,.game-footer){display:none}
#gameSurface[data-playing]:has(:is(#chomp-game,#fv-demo,.sb)) :is(#gameTitle,#gameStatus){display:none}
#gameSurface:is([data-playing=quiz],[data-playing=cards],[data-playing=lines]) #gameBoard{overflow:auto;overscroll-behavior:contain}
#gameSurface:is([data-playing=quiz],[data-playing=cards],[data-playing=lines]) #gameStatus{display:flex;align-items:center;gap:6px}
#gameSurface[data-playing] #gameStatus .game-feedback{flex:1;min-width:0;height:2.45em;min-height:0;margin:0;font-size:14px;line-height:1.2}
#gameSurface[data-playing] #gameBoard:has(>.game-options){display:grid;grid-template-rows:minmax(0,1fr) minmax(0,2fr);gap:6px}
#gameSurface[data-playing] #gameBoard>h3.game-term{height:auto;min-height:0;margin:0;align-content:safe center}
#gameSurface[data-playing] .game-options{min-height:0;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:none;grid-auto-rows:minmax(0,1fr);align-content:stretch;gap:6px}
#gameSurface[data-playing] .game-options .game-tile{box-sizing:border-box;height:auto;min-height:0}
#gameSurface[data-playing] :is(.game-columns,.game-card-grid){height:100%;min-height:0}
#gameSurface[data-playing] .game-card-grid{grid-template-columns:repeat(3,minmax(0,1fr));grid-auto-rows:minmax(0,1fr);gap:5px}
#gameSurface[data-playing] .game-columns{grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(24px,5vw,60px)}
#gameSurface[data-playing] .game-column{min-height:0;grid-template-rows:auto;grid-auto-rows:minmax(0,1fr);align-content:stretch;gap:3px}
#gameSurface[data-playing] .game-column h3{font-size:16px;line-height:1.1}
#gameSurface[data-playing] :is(.game-column,.game-card-grid) .game-tile{box-sizing:border-box;height:auto;min-height:0;min-width:0;margin:0;padding:3px 6px;overflow:hidden}
#gameSurface[data-playing] .game-column .game-term{padding-right:26px}
#gameSurface[data-playing] .game-column .game-definition{padding-left:26px}
#gameSurface[data-playing] .game-dot{width:14px;height:14px}
#gameSurface[data-playing] .game-tile-copy{scrollbar-gutter:auto;font-size:clamp(15px,2.35vmin,21px);line-height:1.18}
#gameSurface[data-playing] :is(.game-term,.game-tile-copy) .study-picture img{max-width:100%}

#gamesDialog #chomp-game,#gamesDialog #fv-demo,#gamesDialog #fv-demo .game,#gamesDialog .sb{box-sizing:border-box;width:100%;max-width:none;height:100%;min-height:0;margin:0;display:flex;flex-direction:column}
#gamesDialog :is(#chomp-game,#fv-demo,.sb) button{min-height:32px}
#gamesDialog #chomp-game header,#gamesDialog #chomp-game .stats,#gamesDialog #chomp-game .power-status,#gamesDialog #chomp-game .energy{margin:0;padding:2px 8px;gap:2px 8px}
#gamesDialog #chomp-game header .eyebrow,#gamesDialog #fv-demo .header{display:none}
#gamesDialog #chomp-game header h2{margin:0;font-size:18px}
#gamesDialog #chomp-game .energy-label{margin:0}
#gamesDialog #chomp-game .arena{flex:1;min-height:0;height:auto;display:block}
#gamesDialog #chomp-game canvas{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
#gamesDialog #chomp-game .shade{position:absolute;inset:0;height:auto;padding:4px;min-height:0;overflow:hidden;align-items:stretch}
#gamesDialog #chomp-game .dialog{box-sizing:border-box;min-height:0;height:100%;max-width:780px;padding:4px 8px;display:flex;flex-direction:column;justify-content:safe center;gap:3px}
#gamesDialog #chomp-game .dialog:has(.choices:not([hidden])){display:grid;justify-content:stretch;grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr) minmax(0,2fr)}
#gamesDialog #chomp-game .word,#gamesDialog #chomp-game .feedback{height:auto;min-height:0;margin:0}
#gamesDialog #chomp-game .choices{min-height:0;grid-template-rows:none;grid-auto-rows:minmax(0,1fr);gap:4px}
#gamesDialog #chomp-game .choices button{height:auto;min-height:0;padding:3px}
#gamesDialog #chomp-game .dialog :is(.feedback,.eyebrow):empty{display:none}
#gamesDialog #chomp-game .controls{order:1;margin:0;padding:3px 6px;gap:4px;flex-wrap:nowrap}
#gamesDialog #chomp-game .pad{gap:3px}
#gamesDialog #chomp-game .pad button{padding:4px 8px}
#gamesDialog #chomp-game .legend{margin:0;padding:2px 8px;font-size:12px}

#gamesDialog #fv-demo .game{display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-rows:auto auto clamp(48px,11dvh,110px) minmax(0,1fr) auto auto auto auto auto}
#gamesDialog #fv-demo .game>*{grid-column:1/-1;min-width:0}
#gamesDialog #fv-demo .hud{grid-column:1;padding:2px 6px;align-items:center;justify-content:flex-start;gap:8px}
#gamesDialog #fv-demo .hud>div{display:flex;align-items:center;gap:4px}
#gamesDialog #fv-demo .score,#gamesDialog #fv-demo .hearts{font-size:16px;line-height:1}
#gamesDialog #fv-demo .toolbar{grid-column:2;padding:2px 6px;gap:5px}
#gamesDialog #fv-demo .clue{height:auto;min-height:0;display:flex;flex-direction:column;padding:2px 8px}
#gamesDialog #fv-clue{flex:1;height:auto;min-height:0;margin:0;font-size:clamp(16px,2.6vmin,24px);line-height:1.15}
#gamesDialog #fv-world{height:auto;min-height:0}
#gamesDialog #fv-demo :is(.a,.b,.c){height:28.4404%;overflow:auto}
#gamesDialog #fv-demo .b{top:35.7798%}
#gamesDialog #fv-demo .c{top:71.5596%}
#gamesDialog #fv-demo :is(.p2,.p3){height:7.3394%}
#gamesDialog #fv-demo .p2{top:28.4404%}
#gamesDialog #fv-demo .p3{top:64.2202%}
#gamesDialog #fv-demo .aim-a{top:14.2202%}
#gamesDialog #fv-demo .aim-b{top:50%}
#gamesDialog #fv-demo .aim-c{top:85.7798%}
#gamesDialog #fv-demo .overlay{padding:4px 10px;gap:4px}
#gamesDialog #fv-demo .overlay :is(h2,p){margin:0}
#gamesDialog #fv-demo .overlay p,#gamesDialog #chomp-game .recap,#gamesDialog #chomp-game .dialog .feedback{min-height:0;overflow:auto;overscroll-behavior:contain}
#gamesDialog #fv-demo .overlay button,#gamesDialog #chomp-game #cc-continue{flex:none}
#gameSurface:not(.game-fullscreen) :is(#chomp-game[data-finished] #cc-continue,#fv-demo[data-finished] .overlay button){display:none}
#gamesDialog #fv-demo .feedback{height:2.55em;min-height:0;padding:1px 6px;line-height:1.2;overflow:auto}
#gamesDialog #fv-demo .actions button{flex:none}
#gamesDialog #fv-demo #gameRead[hidden]{display:inline-flex!important;visibility:hidden}
#gameSurface.game-fullscreen #fv-demo .rules,#gameSurface.game-fullscreen #fv-demo:not([data-finished]) .submitted,#gameSurface.game-fullscreen .sb:not([data-finished]) .sb-save{display:none}
#gamesDialog #fv-demo .actions{grid-row:9;margin:0;padding:3px 6px;justify-content:flex-start;gap:4px;flex-wrap:nowrap}
#gamesDialog #fv-demo .rules,#gamesDialog #fv-demo .submitted{padding:1px 6px;line-height:1.15}
#gamesDialog #fv-demo .rules summary{min-height:0}
#gamesDialog #fv-demo .submitted{overflow-wrap:anywhere}
#gamesDialog #fv-demo .bird-choice{min-height:30px}
#gamesDialog #fv-demo .bird-picker{padding:1px 6px}

#gamesDialog .sb header{padding:3px 8px;gap:3px 9px;font-size:14px}
#gamesDialog .sb .sb-prompt{height:clamp(40px,10dvh,96px);min-height:0;margin:0;padding:2px 8px;font-size:clamp(17px,2.8vmin,24px);line-height:1.15}
#gamesDialog .sb .sb-world{flex:1;min-height:0;height:auto}
#gamesDialog .sb .sb-controls{order:1;padding:3px 6px;gap:4px;flex-wrap:nowrap}
#gamesDialog .sb .sb-controls button{padding:4px 6px}
#gamesDialog .sb .sb-controls .sb-reward{margin:0;font-size:12px}
#gamesDialog .sb .sb-status{height:2.55em;min-height:0;font-size:13px;line-height:1.2;padding:1px 6px}
#gamesDialog .sb .sb-save{padding:2px 6px;font-size:13px;line-height:1.2}
#gamesDialog .sb .sb-save:empty{display:none}
#gamesDialog .sb .sb-save :is(p,ol){margin:0}
#gamesDialog .sb .sb-save li{display:inline-block;margin-inline-end:10px}
#gamesDialog .sb .sb-panel{box-sizing:border-box;align-content:safe center;overflow:auto;padding:4px 8px}
#gamesDialog .sb .sb-panel :is(h3,p){margin:2px 0}
#gamesDialog .sb .sb-recharge .asteroids-question{box-sizing:border-box;display:grid;grid-template-rows:auto minmax(0,1fr) auto minmax(0,2fr) auto;gap:2px;height:100%;min-height:0;padding:4px}
#gamesDialog .sb .sb-recharge .asteroids-term{height:auto;min-height:0;font-size:18px;margin:0}
#gamesDialog .sb .sb-recharge .asteroids-options{min-height:0;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:none;grid-auto-rows:minmax(0,1fr);gap:3px}
#gamesDialog .sb .sb-recharge .asteroids-options button{height:auto;min-height:0;padding:2px;font-size:15px}
#gamesDialog .sb .sb-recharge .asteroids-result{height:auto;margin:0;font-size:13px}

@media(max-width:700px),(max-height:560px){
 #gamesDialog:has(>[data-playing]:not(.game-fullscreen)){width:100%;max-width:none;height:100vh;height:100dvh;margin:0;border-radius:0}
 #gamesDialog #chomp-game .hint{display:none}
 #gamesDialog #fv-demo .toolbar .bonus{display:none}
 #gamesDialog #fv-demo .actions{display:grid;grid-template-columns:minmax(0,1fr) auto auto auto;gap:3px}
 #gamesDialog #fv-demo .actions button{min-width:0;min-height:34px;padding:3px 5px;font:650 13px/1.1 system-ui;white-space:normal}
 #gamesDialog #fv-demo .actions #gameFullscreen{grid-column:4;justify-self:end}
 #gamesDialog #fv-demo .speeds{gap:3px}
 #gamesDialog #fv-demo .speeds button{padding:3px 6px}
 #gamesDialog #fv-demo .hud{gap:4px}
 #gamesDialog #fv-demo .bird-preview{height:28px}
 #gamesDialog #fv-demo .bird-preview .bird{top:-13px;transform:scale(.45)}
 #gamesDialog .sb .sb-controls{flex-wrap:wrap}
 #gamesDialog .sb .sb-controls .sb-reward{display:none}
 #gamesDialog .sb .sb-aim-controls,#gamesDialog .sb .sb-speeds{gap:2px}
}
@media(orientation:landscape) and (max-height:560px){
 #gameSurface[data-playing]:not(.asteroids-active) #gamePlay{gap:2px}
 #gameSurface[data-playing] #gameTitle{font-size:15px}
 #gameSurface[data-playing] #gameBoard:has(>.game-options){grid-template-columns:minmax(0,1fr) minmax(0,1.7fr);grid-template-rows:minmax(0,1fr)}
 #gameSurface[data-playing] .game-card-grid{grid-template-columns:repeat(5,minmax(0,1fr))}
 #gameSurface[data-playing] .game-tile-copy{font-size:14px}
 #gamesDialog #chomp-game header h2{font-size:14px;line-height:1.12}
 #gamesDialog #chomp-game .stats{font-size:12px;line-height:1.12}
 #gamesDialog #cc-pause{min-height:28px;padding:2px 6px}
 #gamesDialog #chomp-game .energy-label,#gamesDialog #chomp-game .power-status,#gamesDialog #chomp-game .legend{font-size:11px;line-height:1.1}
 #gamesDialog #chomp-game .dialog:has(.choices:not([hidden])){grid-template-columns:minmax(0,1fr) minmax(0,1.65fr);grid-template-rows:auto minmax(0,1fr)}
 #gamesDialog #chomp-game .choices{grid-column:2;grid-row:1 / -1}
 #gamesDialog #fv-demo .bird-preview{display:none}
 #gamesDialog #fv-demo .overlay :is(h2,.big),#gamesDialog .sb .sb-panel h3{font-size:18px}
 #gamesDialog #fv-demo .game{grid-template-rows:auto auto 36px minmax(0,1fr) auto auto auto auto auto}
 #gamesDialog #fv-demo .feedback,#gamesDialog .sb .sb-status{height:1.35em}
 #gamesDialog .sb .sb-target{min-height:0;height:30%;padding:0!important}
 #gamesDialog .sb .sb-target span{max-height:100%}
}
#gamesDialog .game-menu-options{margin-top:10px;gap:8px}
#gamesDialog .game-menu-options button{min-height:clamp(62px,11dvh,125px);padding:clamp(6px,1.5vmin,15px)!important;gap:4px}
#gameReader .game-reading-item{margin:0 0 8px;white-space:pre-wrap}
#gameReader .asteroids-pages img{max-width:100%;max-height:40dvh;object-fit:contain}
@media(max-width:600px) and (orientation:portrait){
 #gamesDialog .sb .sb-controls{display:grid;grid-template-columns:minmax(0,1fr) auto}
 #gamesDialog .sb-controls #gameRead{grid-column:1;justify-self:start}
 #gamesDialog .sb-controls #gameFullscreen{grid-column:2;grid-row:2;justify-self:end}
}
@media(max-width:400px){
 #gamesDialog #chomp-game .pad{gap:2px}
 #gamesDialog #chomp-game .pad button{padding:2px 5px}
 #gameSurface[data-playing] :is(#gameRead,#gameFullscreen){font-size:13px;padding-inline:6px}
}
/* On a short screen, give the playing field the full height beside its instruments. */
@media(orientation:landscape) and (max-height:560px){
 #gamesDialog #chomp-game,#gamesDialog #fv-demo .game,#gamesDialog .sb{
  display:grid;grid-template-columns:minmax(135px,29%) minmax(0,1fr);column-gap:4px
 }
 #gamesDialog #chomp-game{grid-template-rows:auto auto auto minmax(0,1fr) auto auto}
 #gamesDialog #chomp-game>*{grid-column:1;min-width:0}
 #gamesDialog #chomp-game .arena{grid-column:2;grid-row:1/6;margin:0}
 #gamesDialog #chomp-game .controls{grid-column:1/-1;grid-row:6}
 #gamesDialog #fv-demo .game{grid-template-rows:auto auto auto minmax(0,1fr) auto auto auto auto auto}
 #gamesDialog #fv-demo .game>*{grid-column:1}
 #gamesDialog #fv-demo .toolbar{grid-column:1}
 #gamesDialog #fv-demo .clue{min-height:0;height:auto}
 #gamesDialog #fv-demo #fv-world{grid-column:2;grid-row:1/9}
 #gamesDialog #fv-demo .actions{grid-column:1/-1}
 #gamesDialog #fv-demo .bird-options{gap:2px}
 #gamesDialog #fv-demo .bird-name{font-size:11px}
 #gamesDialog .sb{grid-template-rows:auto minmax(0,1fr) auto auto auto}
 #gamesDialog .sb>*{grid-column:1;min-width:0}
 #gamesDialog .sb .sb-prompt{height:auto}
 #gamesDialog .sb .sb-world{grid-column:2;grid-row:1/5}
 #gamesDialog .sb .sb-controls{grid-column:1/-1;grid-row:5}
}
@media(max-width:700px),(max-height:800px){
 #gamesDialog:has(#gameMenu:not([hidden])),#gamesDialog:has(#gameLobby:not([hidden])){box-sizing:border-box;width:100%;max-width:none;max-height:100vh;max-height:100dvh;height:100vh;height:100dvh;margin:0;padding:6px 8px}
 #gameSurface:has(#gameMenu:not([hidden])) .games-heading,#gameSurface:has(#gameLobby:not([hidden])) .games-heading{gap:4px}
 #gamesDialog .game-menu-intro{display:none}
 #gamesDialog .game-menu-options{grid-template-columns:repeat(2,minmax(0,1fr));gap:5px;margin-top:6px}
 #gamesDialog .game-menu-options button{min-height:42px;padding:5px 8px!important;gap:2px}
 #gamesDialog .game-menu-options strong{font-size:16px}
 #gamesDialog .game-menu-options small{font-size:12px;line-height:1.15}
 #gamesDialog .game-icon{font-size:19px}
 #gamesDialog #gameLobby[data-mode]{margin:3px auto}
 #gamesDialog #gameLobby[data-mode] p{font-size:14px;line-height:1.2}
}
@media(max-width:420px) and (max-height:700px){
 #gamesDialog .game-menu-options .game-icon{display:none}
}
@media(max-height:560px){
 #gamesDialog .game-menu-options{grid-template-columns:repeat(3,minmax(0,1fr))}
 #gamesDialog .game-menu-options button{min-height:38px;align-items:center;justify-content:center}
 #gamesDialog .game-menu-options :is(small,.game-icon){display:none}
 #gamesDialog #gameLobby[data-mode] :is(h2,h3,p,ol){margin:2px 0}
 #gamesDialog #gameLobby[data-mode] :is(h2,h3){font-size:18px}
 #gamesDialog #gameLobby[data-mode] .game-launch{min-height:34px;margin-top:3px}
}
</style>
<dialog id="gamesDialog" class="games-dialog" aria-labelledby="gamesTitle"><div id="gameSurface"><div class="games-heading"><div class="games-brand"><h2 id="gamesTitle">Gamify!</h2><button id="gameBack" type="button" hidden>Choose another game</button></div><div class="games-window-actions"><button id="gameFullscreen" type="button" data-exit-label="Exit">Full screen</button><button id="gameClose" type="button">Close</button></div></div><section id="gameMenu"><p class="game-menu-intro">Choose your challenge. Build your skills. Beat your best.</p><label>Answer language <select id="gameLanguage"></select></label><div class="game-menu-options"><button type="button" data-game="quiz"><span class="game-icon">⚡</span><strong>Quick Quiz</strong><small>Trust your knowledge. Find the right definition.</small></button><button type="button" data-game="lines"><span class="game-icon">🔗</span><strong>Connect the Words</strong><small>Draw the connections. Outsmart the distractors.</small></button><button type="button" data-game="cards"><span class="game-icon">🧩</span><strong>Match the Cards</strong><small>Find every pair. Leave the decoys behind.</small></button><button type="button" data-game="asteroids"><span class="game-icon">🚀</span><strong>Vocabulary Asteroids</strong><small>Fuel up. Survive three rounds. Become captain.</small></button><button type="button" data-game="flappy"><span class="game-icon">🐦</span><strong>Flappy Vocab</strong><small>Choose your bird. Fly through the answers. Beat your best.</small></button><button type="button" data-game="snowblaster"><span class="game-icon">❄️</span><strong>Snowblaster!</strong><small>Melt the right answers. Brave the blizzard. Survive three rounds.</small></button><button type="button" data-game="chomp"><span class="game-icon">👻</span><strong>Chomp &amp; Charge</strong><small>Chomp the dots. Chase the ghosts. Power up with words.</small></button></div></section><section id="gameLobby" class="game-lobby" hidden><h2 id="lobbyTitle" tabindex="-1"></h2><p id="lobbyHelp"></p><h3 id="lobbyRankingTitle">Top 3</h3><ol id="lobbyScores"></ol><p id="lobbyNote" role="status"></p><button id="gameLaunch" class="game-launch" type="button">Launch</button></section><section id="gamePlay" hidden><h2 id="gameTitle" tabindex="-1"></h2><p id="gameProgress" role="status"></p><div id="gameBoard" class="game-board"></div><div id="gameStatus"><p id="gameFeedback" class="game-feedback" role="status" aria-live="polite"></p><button id="gameNext" type="button" hidden>Next</button><button id="gameRead" type="button" hidden>Read full card</button></div><p id="gameHelp"></p><div class="game-footer"><button id="gameAgain" type="button">Play again</button></div></section><dialog id="gameReader" class="asteroids-reader game-reader" aria-labelledby="gameReaderTitle">
    <h3 id="gameReaderTitle"></h3><div class="asteroids-pages"></div>
    <div class="asteroids-page-tools"><button type="button" data-prev>Previous</button><span role="status"></span><button type="button" data-next>Next</button><button type="button" data-return>Back to game</button></div>
</dialog></div></dialog>
<script>${fullscreenControl.toString()}
${mountGameReader.toString()}
${arrowMarkup.toString()}
${validCuts.toString()}
${rectanglePoints.toString()}
${rectangleOutline.toString()}
${targetMarkup.toString()}
${appendStudyPicture.toString()}
${normalizeTextFormat.toString()}
${formattedTextHTML.toString()}
${renderStudyQuestion.toString()}
${hebrewPhraseRanges.toString()}
${protectHebrew.toString()}
${fitCardLines.toString()}
(${mountGames.toString()})(${JSON.stringify(groups).replace(/</g, '\\u003c')}, ${mountAsteroids.toString()}, ${createAsteroids.toString()}, ${mountChomp.toString()}, ${scheduleClassTerms.toString()}, ${mountFlappy.toString()}, ${mountSnowblaster.toString()});</script>`.replace(/<button type="button" data-game="([a-z]+)">[\s\S]*?<\/button>/g,
            (button, id) => disabledGames.includes(id) ? '' : button);
    }

    // Exclude unpublished content from the artifact itself, including game answers.
    // Copies preserve the teacher's complete generated data for later publishing.
    function publicationCards(cards, options = {}) {
        return cards.map(card => {
            const result = { ...card };
            if (card.alternativeAnswers) result.alternativeAnswers = { ...card.alternativeAnswers };
            for (const language of ['english', 'hebrew']) {
                if (options[language] !== false) continue;
                result[language] = '';
                result[language + 'Translation'] = '';
                result[language + 'TranslationRuns'] = [];
                // The Hebrew source identifies the original quote independently of translations.
                if (language === 'english') result.sourceEnglish = '';
                if (result.alternativeAnswers) delete result.alternativeAnswers[language];
            }
            if (options.context === false) {
                for (const key of ['contextQuote', 'hebrewTranslation', 'englishTranslation', 'sourceHebrew', 'sourceEnglish']) result[key] = '';
                for (const key of ['contextQuoteRuns', 'hebrewTranslationRuns', 'englishTranslationRuns']) result[key] = [];
            }
            return result;
        });
    }

    function fitText(element, minimum=0){
        const box=element.parentElement;
        if(!box||!box.clientHeight||!box.clientWidth)return;
        element.style.fontSize='';
        element.style.setProperty('--text-scale',1);
        const maximum=parseFloat(getComputedStyle(element).fontSize);
        const height=box.classList.contains('card-content')?parseFloat(getComputedStyle(box).maxHeight):box.clientHeight;
        const fits=()=>element.scrollHeight<=height&&element.scrollWidth<=box.clientWidth;
        const apply=size=>{element.style.fontSize=size+'px';element.style.setProperty('--text-scale',size/maximum)};
        const sizeBox=()=>{
            if(!box.classList.contains('card-content'))return;
            // Centered lettering can extend below the line box. Leave equal
            // clearance above it so centering doesn't push it past the frame.
            const extra=Math.max(0,element.scrollHeight-element.clientHeight);
            box.style.height=Math.min(height,element.scrollHeight+extra)+'px';
        };
        if(fits()){sizeBox();return;}
        let low=Math.min(minimum,maximum),high=maximum;
        for(let step=0;step<18;step++){
            const size=(low+high)/2;apply(size);
            if(fits())low=size;else high=size;
        }
        apply(low);
        sizeBox();
    }

    // Shared by vocabulary cards and the published knowledge-card viewer.
    function studyStyles() {
        return `:root{--bg:#f7f6f3;--panel:#fff;--ink:#1d232a;--muted:#667085;--line:#d9dee7;--accent:#4353ff;--accent2:#eef0ff;--shadow:0 18px 50px rgba(21,28,43,.11);--radius:24px}
*{box-sizing:border-box}body{margin:0;min-height:100vh;color:var(--ink);background:radial-gradient(circle at top left,rgba(67,83,255,.12),transparent 34rem),linear-gradient(180deg,#fbfaf8,var(--bg));font-family:Inter,system-ui,-apple-system,"Segoe UI",Arial,sans-serif}.app{max-width:1180px;margin:auto;padding:18px 20px 40px}
header{margin-bottom:14px}h1{margin:0;font-size:clamp(24px,3vw,32px);letter-spacing:-.03em;line-height:1.15}.subtitle{margin:10px 0 0;color:var(--muted);line-height:1.45}.badge{display:inline-flex;gap:4px;margin-top:8px;font-size:14px;background:#fff;border:1px solid var(--line);border-radius:999px;padding:9px 13px;font-weight:800;white-space:nowrap}
.layout{display:grid;grid-template-columns:350px minmax(0,1fr);gap:20px;align-items:start}.sidebar{min-width:0}.panel,.stage{background:rgba(255,255,255,.9);border:1px solid var(--line);box-shadow:var(--shadow);border-radius:var(--radius)}.panel{padding:18px;position:sticky;top:16px;align-self:start}.stage{min-height:590px;padding:clamp(16px,2.5vw,28px);display:flex;flex-direction:column}.section-title{font-size:13px;color:var(--muted);text-transform:uppercase;letter-spacing:.12em;font-weight:800;margin:0 0 10px}
button{border:1px solid var(--line);background:#fff;color:var(--ink);border-radius:14px;padding:11px 12px;font-weight:750;cursor:pointer}button:hover{transform:translateY(-1px);border-color:#b7c0d3}button.primary,button.active{background:var(--accent);border-color:var(--accent);color:#fff}.language-options{display:grid;gap:8px;margin:0 0 18px;border:0;padding:0}.language-choice{display:flex;align-items:center;gap:9px;font-size:14px;font-weight:750;cursor:pointer}.language-choice input{width:18px;height:18px;margin:0;accent-color:var(--accent);cursor:pointer}.orders{display:grid;gap:9px;margin:14px 0}.actions,.controls,.ratings,.stats{display:grid;gap:9px}.actions{grid-template-columns:1fr 1fr}.controls,.ratings,.stats{grid-template-columns:repeat(3,1fr)}
.hebrew{direction:rtl;unicode-bidi:isolate;font-family:"Noto Sans Hebrew","SBL Hebrew","Arial Hebrew",Arial,sans-serif}
.topbar{display:flex;align-items:center;gap:14px;margin-bottom:18px;color:var(--muted);font-weight:700}.progress{height:10px;background:#edf0f5;border-radius:999px;overflow:hidden;flex:1}.bar{height:100%;background:var(--accent);transition:width .2s}.card-area{display:grid;place-items:center;min-height:335px}.card{width:min(100%,570px);height:323px;min-height:323px;overflow:hidden;position:relative;border:1px solid var(--line);border-radius:24px;background:#fff;box-shadow:0 18px 52px rgba(21,28,43,.12);padding:32px;display:flex;flex-direction:column;justify-content:center;cursor:pointer;transition:transform .18s}.card.flipping{transform:rotateY(90deg)}.corner{position:absolute;top:18px;left:20px;color:var(--muted);font-weight:850;font-size:13px}.side{position:absolute;top:18px;right:20px;color:var(--accent);background:var(--accent2);border-radius:999px;padding:7px 11px;font-size:12px;font-weight:900}.label{color:var(--muted);font-size:13px;text-transform:uppercase;letter-spacing:.11em;font-weight:850;text-align:center;margin-bottom:12px}.main{font-size:clamp(28px,5vw,52px);line-height:1.15;text-align:center;font-weight:850}${classHomeButtonStyles()}.main>div+div{margin-top:calc(18px * var(--text-scale,1))}.card-content{display:flex;align-items:center;justify-content:center;flex:0 1 auto;max-height:185px;min-height:0;min-width:0;overflow:hidden}.card-content>.main{white-space:pre-wrap;width:100%;min-width:0;overflow-wrap:anywhere}.card>.label{flex:none}#cardContext[hidden]{display:flex;visibility:hidden}.main.hebrew{font-size:clamp(34px,6vw,58px)}
.context-slot{min-width:0;height:180px;padding-top:20px}.context{height:160px;min-width:0;overflow:hidden;display:flex;flex-direction:column;overflow-wrap:anywhere;border:1px solid var(--line);background:#fff;border-radius:18px;padding:18px 20px;text-align:center}.context .label{text-align:left;margin-bottom:12px;font-size:11px;flex:none}.context-body{flex:1;min-height:0;overflow:hidden}.context-text{font-size:19px}.context p{margin:0;line-height:1.5}.context p+p{margin-top:calc(16px * var(--text-scale,1))}.context p:empty{display:none}.context-he{font-size:1em}.context-he-translation{font-size:calc(15px * var(--text-scale,1));color:#384152}.context-en{font-size:calc(14px * var(--text-scale,1));color:#384152}.citation{display:flex;align-items:baseline;justify-content:space-between;gap:calc(14px * var(--text-scale,1));direction:ltr;color:var(--muted);font-size:calc(12px * var(--text-scale,1));margin-top:calc(16px * var(--text-scale,1))}.citation>span{min-width:0;overflow-wrap:anywhere}.citation .hebrew{text-align:right}.controls{margin-top:18px}.ratings{margin-top:10px}.know{background:#16824f;color:#fff}.almost{background:#c6a300;color:#fff}.learning{background:#c93737;color:#fff}.stats{margin-top:14px}.stat{border:1px solid var(--line);border-radius:14px;padding:10px;text-align:center}.stat b{display:block;font-size:20px}.stat span,.note{color:var(--muted);font-size:12px}.note{line-height:1.45;font-size:13px}
.print-options-dialog{width:min(92vw,560px);padding:0;border:1px solid var(--line);border-radius:22px;background:#fff;color:var(--ink);box-shadow:0 24px 80px rgba(21,28,43,.28)}.print-options-dialog::backdrop{background:rgba(21,28,43,.52);backdrop-filter:blur(3px)}.print-options-form{padding:24px}.print-options-form h2{margin:0 0 6px;font-size:26px}.print-options-intro{margin:0 0 20px;color:var(--muted);line-height:1.45}.print-option-group{display:grid;gap:10px;margin:0;padding:16px 0;border:0;border-top:1px solid var(--line)}.print-option-group legend{padding:16px 0 0;font-weight:850}.print-option-choice{display:flex;align-items:center;gap:9px;font-size:15px;font-weight:700;cursor:pointer}.print-option-choice input{width:18px;height:18px;margin:0;accent-color:var(--accent);cursor:pointer}.print-dialog-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:20px}.print-dialog-actions .primary{background:var(--accent);border-color:var(--accent);color:#fff}.print-preview{display:none;min-height:100vh;padding:24px;background:#eceae5}.print-toolbar{position:sticky;z-index:5;top:0;display:flex;max-width:8.5in;align-items:center;gap:12px;margin:0 auto 22px;padding:14px 16px;border:1px solid var(--line);border-radius:16px;background:#fff;box-shadow:var(--shadow)}.print-toolbar-copy{flex:1}.print-toolbar strong{display:block;margin-bottom:3px}.print-toolbar small{display:block;color:var(--muted);line-height:1.4}.print-toolbar button{white-space:nowrap}.print-toolbar .print-now{background:var(--accent);border-color:var(--accent);color:#fff}.sheet-caption{width:8.5in;margin:18px auto 7px;color:#555d69;font-size:13px;font-weight:850}.paper-sheet{display:grid;width:8.5in;height:11in;grid-template-columns:repeat(2,1fr);margin:0 auto 24px;padding:.25in;background:#fff;box-shadow:0 12px 38px rgba(21,28,43,.18)}.paper-sheet.four-up{grid-template-rows:repeat(2,1fr)}.paper-sheet.six-up{grid-template-rows:repeat(3,1fr)}.paper-sheet.eight-up{grid-template-rows:repeat(4,1fr)}.paper-card{position:relative;display:flex;min-width:0;min-height:0;align-items:flex-start;justify-content:center;overflow:hidden;border:.75pt dashed #7a7a7a;padding:.16in;text-align:center}.paper-card-content{display:flex;width:100%;height:100%;flex-direction:column;align-items:center;justify-content:safe center;overflow:hidden}.paper-card-front{flex-direction:column;padding:.08in .1in .16in}.paper-card-header{display:flex;flex:none;width:100%;align-items:flex-start;justify-content:space-between;gap:.1in;direction:ltr;color:#858585;font-size:7pt;font-weight:800;line-height:1.2}.paper-card-title{min-width:0;text-align:left;overflow-wrap:anywhere}.paper-card-number{flex:none;direction:ltr;text-align:right;white-space:nowrap}.paper-card-front .paper-card-content{flex:1;min-height:0;height:auto}.paper-term{font-size:25pt;font-weight:850;line-height:1.15}.paper-translation{width:100%;font-size:17pt;font-weight:750;line-height:1.22}.paper-translation .hebrew{font-size:17pt}.paper-translation-block+.paper-translation-block{margin-top:10pt}.paper-context{width:100%;margin-top:10pt;padding-top:7pt;border-top:.5pt solid #bbb;font-size:8.5pt;font-weight:400;line-height:1.25}.paper-context p{margin:0}.paper-context p+p{margin-top:10pt}.paper-context .context-quote{font-size:10pt}.paper-context .context-citation{margin-top:4pt;color:#555;font-size:6.8pt}.paper-empty{background:#fff}
/* Combined decks keep the existing vocabulary card and context frame sizes. */
.card.knowledge-card{padding-top:64px}
.knowledge-card .card-content{flex:none;height:225px!important;max-height:225px;align-items:safe center;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;touch-action:pan-y}
.knowledge-main{font-size:clamp(28px,5vw,52px);font-weight:400;white-space:pre-wrap;line-height:1.4}
.knowledge-main .picture-new-tab{font:600 12px/1.25 Arial,sans-serif;padding:4px 8px;text-decoration:underline}.knowledge-main .knowledge-wording{display:block}#cardContent:has(.study-picture){max-height:224px}
.knowledge-main:has(.study-picture){display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);align-items:center;gap:10px;direction:ltr}
.knowledge-main .study-picture{grid-area:1/1;width:100%;margin:0!important;padding:16px 24px 16px 12px!important}
.knowledge-main .study-picture img{max-height:190px!important}
.knowledge-main .picture-new-tab{position:absolute;top:12px;left:50%;transform:translateX(-50%);white-space:nowrap}
.knowledge-context .context-body{overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;touch-action:pan-y}
.knowledge-context .context-text{font-size:17px;white-space:pre-wrap;text-align:start}
.knowledge-context .context-en{font-size:inherit;margin-top:0}
.knowledge-context .citation{display:none}
#cardContent:focus-visible,#contextBody:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.paper-card-knowledge .paper-term{width:100%;font-size:16pt;font-weight:400;line-height:1.3;white-space:pre-wrap;overflow-wrap:anywhere}.paper-card-knowledge .paper-translation{font-size:15pt;font-weight:400;white-space:pre-wrap;overflow-wrap:anywhere}.paper-card-knowledge .paper-context{white-space:pre-wrap;overflow-wrap:anywhere;text-align:start}
body.print-preview-open .app{display:none}body.print-preview-open .print-preview{display:block}
@media(max-width:880px){header{grid-template-columns:1fr}.layout{grid-template-columns:1fr}.panel{position:static}.controls,.ratings{grid-template-columns:1fr}}
@media(max-width:850px){.print-preview{overflow:auto}.print-toolbar{width:100%;flex-wrap:wrap}.print-toolbar-copy{flex-basis:100%}.paper-sheet,.sheet-caption{margin-left:0}}
@page{size:letter portrait;margin:0}
@media print{body.print-preview-open{background:#fff}body.print-preview-open .app,body.print-preview-open .print-toolbar,body.print-preview-open .sheet-caption{display:none!important}body.print-preview-open .print-preview{display:block!important;padding:0;background:#fff}body.print-preview-open .paper-sheet{margin:0;box-shadow:none;break-after:page;page-break-after:always}body.print-preview-open .paper-sheet:last-child{break-after:auto;page-break-after:auto}}`;
    }

    function makeApp(title, cards, options = {}) {
        if (options.publicationOptions) cards = publicationCards(cards, options.publicationOptions);
        const groups = options.hideGames ? {} : Object.fromEntries(['english', 'hebrew'].map(language => [language, practiceRows(cards, language)]).filter(([, rows]) => rows.length));
        const safeTitle = escapeHtml(title);
        const homeUrl = /^(https?:\/\/|\/(?!\/))/.test(options.homeUrl || '') ? options.homeUrl : '/PeninaPlus-vocab-builder/flash-cards/';
        const cardData = JSON.stringify(cards).replace(/</g, '\\u003c');
        return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle}</title>
<style>
${studyStyles()}
</style>
</head>
<body><div class="app">
<a class="home-link" target="_blank" rel="noopener" href="${escapeHtml(homeUrl)}">${classHomeButtonContent()}</a>
<main class="layout"><div class="sidebar"><header><h1>${safeTitle}</h1><div class="badge"><span id="count">${cards.length}</span><span>cards</span></div></header><aside class="panel">

<p class="section-title" style="margin-top:16px">Flip order</p><div class="orders"><button id="termFirst" class="active">Term - Definition</button><button id="translationFirst">Definition - Term</button></div>
<div class="actions"><button id="shuffle">Shuffle</button><button id="reset">Reset</button></div>
<div class="stats"><div class="stat"><b id="knownCount">0</b><span>Know</span></div><div class="stat"><b id="almostCount">0</b><span>Almost</span></div><div class="stat"><b id="learningCount">0</b><span>Learning</span></div></div>
<p class="note">Keyboard: space flips to the next side; arrow keys move between cards.</p>
<p class="section-title" style="margin-top:16px">Paper Flashcards</p><button id="paperCards" style="width:100%">Print Paper Flashcards</button>
${Object.keys(groups).length ? '<button id="gamify" class="gamify-button" type="button">Gamify!</button>' : ''}
</aside></div><section class="stage"><div class="topbar"><span id="position"></span><div class="progress"><div id="bar" class="bar"></div></div></div>
<div class="card-area"><article id="card" class="card" tabindex="0"><div id="cardNumber" class="corner"></div><div id="sideNumber" class="side"></div><div id="sideLabel" class="label"></div><div id="cardContent" class="card-content" aria-label="Flashcard content"><div id="mainText" class="main"></div></div></article></div>
<div id="contextSlot" class="context-slot"><div id="cardContext" class="context" hidden><div id="contextLabel" class="label">Use in Context</div><div id="contextBody" class="context-body" aria-labelledby="contextLabel"><div id="contextText" class="context-text"><p id="contextQuote" class="context-he hebrew"></p><p id="hebrewContext" class="context-he-translation hebrew"></p><p id="englishContext" class="context-en"></p><div class="citation"><span id="englishSource"></span><span id="hebrewSource" class="hebrew"></span></div></div></div></div></div>
<div class="controls"><button id="previous">← Previous</button><button id="flip" class="primary">Flip</button><button id="next">Next →</button></div><div class="ratings"><button class="know" data-rating="known">I know it</button><button class="almost" data-rating="almost">Almost</button><button class="learning" data-rating="learning">Still learning</button></div>
</section></main></div>

<section id="printPreview" class="print-preview"><div class="print-toolbar"><div class="print-toolbar-copy"><strong id="printLayoutTitle">Eight paper flashcards per sheet</strong><small>Choose your scale in the browser print dialog. For double-sided cards, use the same scale for both sides, choose Flip on long edge, and turn off headers and footers.</small></div><button id="closePrintPreview" type="button">Back to Study Cards</button><button id="printNow" class="print-now" type="button">Print Flashcards</button></div><div id="printPages"></div></section>
<script id="peninaClassConfig" type="application/json">${JSON.stringify({leaderboardUrl:options.leaderboardUrl||'',matchingUrl:options.matchingUrl||''}).replace(/</g, '\\u003c')}</script>
<script id="peninaCardData" type="application/json">${cardData}</script>
<script>
${arrowMarkup.toString()}
${validCuts.toString()}
${rectanglePoints.toString()}
${rectangleOutline.toString()}
${targetMarkup.toString()}
${normalizeTextFormat.toString()}
${formattedTextHTML.toString()}
const pictureTargets=${pictureTargets.toString()};
${pictureForSide.toString()}
${fullSizePictureButton.toString()}
const pictureMarkup=${pictureMarkup.toString()};
const originalCards=${cardData};let cards=[...originalCards],index=0,sideIndex=0,termFirst=true,ratings={},animating=false,flipVersion=0;
const byId=id=>document.getElementById(id);const esc=value=>String(value||'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const escapeHtml=esc;
function rich(value,runs){const text=String(value||''),valid=Array.isArray(runs)&&runs.map(run=>String(run&&run.text||'')).join('')===text;if(!valid)return esc(text);return runs.map(run=>(run&&run.bold?'<strong>':'')+esc(run&&run.text||'')+(run&&run.bold?'</strong>':'')).join('')}
// Fit text inside fixed boxes; content never determines the card or context height.
${fitText.toString()}
${hebrewPhraseRanges.toString()}
${protectHebrew.toString()}
${fitCardLines.toString()}
function fitStudyText(){
    protectHebrew(byId('mainText'));protectHebrew(byId('contextText'));
    fitText(byId('mainText'));fitText(byId('contextText'))
}
if(window.addEventListener)window.addEventListener('resize',fitStudyText);
if(typeof ResizeObserver!=='undefined'){
    const textResizeObserver=new ResizeObserver(fitStudyText);
    textResizeObserver.observe(byId('card'));textResizeObserver.observe(byId('cardContext'));
}
if(window.addEventListener)byId('mainText').addEventListener('load',fitStudyText,true);
if(document.fonts)document.fonts.ready.then(fitStudyText);
function order(card){return termFirst?['term','definition']:['definition','term']}
function filterCards(){cards=originalCards.filter(card=>ratings[card.n]!=='known');if(index>=cards.length)index=0;byId('count').textContent=cards.length}
function renderStats(){const values=Object.values(ratings);byId('knownCount').textContent=values.filter(value=>value==='known').length;byId('almostCount').textContent=values.filter(value=>value==='almost').length;byId('learningCount').textContent=values.filter(value=>value==='learning').length}
function setVisible(id,visible){byId(id).hidden=!visible}
function printTerm(card,settings){return '<div class="paper-card-header"><span class="paper-card-title" dir="auto">'+esc(document.title)+'</span><span class="paper-card-number">#'+card.n+'</span></div><div class="paper-card-content"><div class="paper-term '+(card.kind==='knowledge'?'':'hebrew')+'" dir="auto">'+(card.kind==='knowledge'?formattedTextHTML(card.question,card.textFormatting?.question):esc(card.term))+'</div>'+(card.kind==='knowledge'?pictureMarkup(card.picture,160):'')+(!termFirst?printContext(card,settings):'')+'</div>'}
function getPrintSettings(){return {count:originalCards.some(card=>card.kind==='knowledge')?4:8,translation:'both',originalQuote:true,hebrewContext:true,englishContext:true}}
function printTranslations(card,settings){if(card.kind==='knowledge')return '<div class="paper-card-content"><div class="paper-translation" dir="auto">'+formattedTextHTML(card.answer,card.textFormatting?.answer)+'</div>'+pictureMarkup(pictureForSide(card.picture,true),160)+(card.additionalInformation?'<div class="paper-context" dir="auto">'+formattedTextHTML(card.additionalInformation,card.textFormatting?.additionalInformation)+'</div>':'')+'</div>';let main=[];if(settings.translation!=='english'&&card.hebrew)main.push('<div class="paper-translation-block hebrew">'+esc(card.hebrew)+'</div>');if(settings.translation!=='hebrew'&&card.english)main.push('<div class="paper-translation-block">'+esc(card.english)+'</div>');return '<div class="paper-card-content"><div class="paper-translation">'+(main.join('')||'<div class="paper-translation-block">No translation available</div>')+'</div>'+(termFirst?printContext(card,settings):'')+'</div>'}
function printContext(card,settings){if(card.kind==='knowledge')return '';let context=[];if(settings.originalQuote&&card.contextQuote)context.push('<p class="context-quote hebrew">'+rich(card.contextQuote,card.contextQuoteRuns)+'</p>');if(settings.hebrewContext&&card.hebrewTranslation)context.push('<p class="hebrew">'+rich(card.hebrewTranslation,card.hebrewTranslationRuns)+'</p>');if(settings.englishContext&&card.englishTranslation)context.push('<p>'+rich(card.englishTranslation,card.englishTranslationRuns)+'</p>');const citations=[];if(settings.englishContext&&card.sourceEnglish)citations.push(card.sourceEnglish);if((settings.originalQuote||settings.hebrewContext)&&card.sourceHebrew&&!citations.includes(card.sourceHebrew))citations.push(card.sourceHebrew);if(context.length&&citations.length)context.push('<p class="context-citation">'+citations.map(esc).join(' · ')+'</p>');return context.length?'<div class="paper-context">'+context.join('')+'</div>':''}
function paperCard(card,side,settings){if(!card)return '<article class="paper-card paper-empty" aria-hidden="true"></article>';return '<article class="paper-card'+(card.kind==='knowledge'?' paper-card-knowledge':'')+(side==='term'?' paper-card-front':'')+'">'+(side==='term'?printTerm(card,settings):printTranslations(card,settings))+'</article>'}
function paperSheet(group,side,back,settings){const front=Array.from({length:settings.count},(_,position)=>position),positions=back?front.map(position=>position%2===0?position+1:position-1):front;return '<div class="sheet-caption">'+(side==='term'?'Term':'Definition')+' side</div><section class="paper-sheet '+(settings.count===4?'four-up':settings.count===6?'six-up':'eight-up')+'">'+positions.map(position=>paperCard(group[position],side,settings)).join('')+'</section>'}
function buildPrintPreview(){if(!originalCards.length)return;const settings=getPrintSettings();let pages='';for(let start=0;start<originalCards.length;start+=settings.count){const group=originalCards.slice(start,start+settings.count);pages+=paperSheet(group,termFirst?'term':'translation',false,settings)+paperSheet(group,termFirst?'translation':'term',true,settings)}byId('printLayoutTitle').textContent=(settings.count===4?'Four':settings.count===6?'Six':'Eight')+' paper flashcards per sheet';byId('printPages').innerHTML=pages;document.body.classList.add('print-preview-open');
    for(const box of document.querySelectorAll('.paper-card-content')){
        protectHebrew(box);
        const pieces=Array.from(box.querySelectorAll('.paper-term,.paper-translation,.paper-translation .hebrew,.paper-context,.paper-context p'));
        const sizes=pieces.map(el=>parseFloat(getComputedStyle(el).fontSize));
        let low=0, high=1;
        const fits=()=>box.scrollHeight<=box.clientHeight+1 && box.scrollWidth<=box.clientWidth+1;
        const scale=factor=>pieces.forEach((el,i)=>{el.style.fontSize=sizes[i]*factor+'px'});
        if(!fits()){for(let i=0;i<14;i++){const mid=(low+high)/2;scale(mid);if(fits())low=mid;else high=mid;}scale(low);}
    }
    window.scrollTo(0,0)}
function render(){
    filterCards();renderStats();
    byId('cardContent').scrollTop=0;byId('contextBody').scrollTop=0;
    if(!cards.length){setVisible('cardContext',false);byId('position').textContent='0 / 0';byId('bar').style.width='0%';byId('mainText').textContent='No cards remaining';byId('sideLabel').textContent='';byId('sideNumber').textContent='';fitStudyText();return;}
    const card=cards[index],sides=order(card),knowledge=card.kind==='knowledge';
    if(sideIndex>=sides.length)sideIndex=0;const side=sides[sideIndex];
    byId('position').textContent=(index+1)+' / '+cards.length;byId('bar').style.width=((index+1)/cards.length*100)+'%';byId('cardNumber').textContent='Card #'+card.n;byId('sideNumber').textContent=(sideIndex+1)+' / '+sides.length;
    byId('card').className='card'+(knowledge?' knowledge-card':'');
    byId('cardContent').tabIndex=knowledge?0:-1;byId('contextBody').tabIndex=knowledge?0:-1;
    byId('mainText').className=knowledge?'main knowledge-main':'main';byId('mainText').dir='auto';
    byId('sideLabel').hidden=knowledge;
    byId('sideLabel').textContent=knowledge?'':(side==='term'?'Term':'Definition');
    byId('cardContext').className='context'+(knowledge?' knowledge-context':'');
    byId('contextSlot').className='context-slot'+(knowledge?' knowledge-context-slot':'');
    byId('contextLabel').textContent=knowledge?'Additional Information':'Use in Context';
    if(knowledge){
        byId('mainText').style.fontSize='';byId('contextText').style.fontSize='';byId('contextText').style.setProperty('--text-scale',1);
        const field=side==='term'?'question':'answer';
        const picture=pictureForSide(card.picture,side!=='term');
        byId('mainText').innerHTML='<span class="knowledge-wording" dir="auto">'+formattedTextHTML(card[field],card.textFormatting?.[field])+'</span>'+pictureMarkup(picture,320);
        if(picture) byId('mainText').append(fullSizePictureButton(picture));
        setVisible('cardContext',side==='definition'&&!!card.additionalInformation);
        byId('contextQuote').textContent='';byId('hebrewContext').textContent='';
        byId('englishContext').innerHTML=formattedTextHTML(card.additionalInformation,card.textFormatting?.additionalInformation);byId('englishContext').dir='auto';
        byId('hebrewSource').textContent='';byId('englishSource').textContent='';
        fitStudyText();
        return;
    }
    if(side==='term'){byId('mainText').textContent=card.term||'No term available';byId('mainText').className='main hebrew';}
    else byId('mainText').innerHTML=(card.hebrew?'<div class="hebrew">'+esc(card.hebrew)+'</div>':'')+(card.english?'<div dir="ltr">'+esc(card.english)+'</div>':'')||'No definition available';
    setVisible('cardContext',sideIndex===1&&!!(card.contextQuote||card.hebrewTranslation||card.englishTranslation||card.sourceHebrew||card.sourceEnglish));
    byId('contextQuote').innerHTML=rich(card.contextQuote,card.contextQuoteRuns);byId('hebrewContext').innerHTML=rich(card.hebrewTranslation,card.hebrewTranslationRuns);byId('englishContext').innerHTML=rich(card.englishTranslation,card.englishTranslationRuns);byId('hebrewSource').textContent=card.sourceHebrew;byId('englishSource').textContent=card.sourceEnglish;fitStudyText();
}
function resetSide(){flipVersion++;sideIndex=0;animating=false;byId('card').classList.remove('flipping')}
function move(amount){if(cards.length){index=(index+amount+cards.length)%cards.length;resetSide();render()}}function flip(){if(!cards.length||animating)return;const sides=order(cards[index]);if(sides.length<2)return;animating=true;const version=++flipVersion;byId('card').classList.add('flipping');setTimeout(()=>{if(version!==flipVersion)return;sideIndex=(sideIndex+1)%sides.length;render();byId('card').classList.remove('flipping');setTimeout(()=>{if(version===flipVersion)animating=false},190)},180)}
byId('termFirst').onclick=()=>{termFirst=true;resetSide();byId('termFirst').classList.add('active');byId('translationFirst').classList.remove('active');render()};byId('translationFirst').onclick=()=>{termFirst=false;resetSide();byId('translationFirst').classList.add('active');byId('termFirst').classList.remove('active');render()};byId('previous').onclick=()=>move(-1);byId('next').onclick=()=>move(1);byId('flip').onclick=flip;byId('card').onclick=flip;byId('shuffle').onclick=()=>{originalCards.sort(()=>Math.random()-.5);index=0;resetSide();render()};byId('reset').onclick=()=>{ratings={};originalCards.sort((a,b)=>a.n-b.n);index=0;resetSide();render()};byId('paperCards').onclick=buildPrintPreview;byId('closePrintPreview').onclick=()=>{document.body.classList.remove('print-preview-open');window.scrollTo(0,0)};byId('printNow').onclick=async()=>{await Promise.all(Array.from(byId('printPages').querySelectorAll('img'),image=>image.decode().catch(()=>{})));window.print();};document.querySelectorAll('[data-rating]').forEach(button=>button.onclick=()=>{if(!cards[index])return;ratings[cards[index].n]=button.dataset.rating;button.dataset.rating==='known'?(resetSide(),render()):move(1)});document.addEventListener('keydown',event=>{if(document.getElementById('gamesDialog')?.open)return;if(document.body.classList.contains('print-preview-open')&&event.key==='Escape'){document.body.classList.remove('print-preview-open');return}if(event.target&&['INPUT','TEXTAREA'].includes(event.target.tagName))return;if(event.key==='ArrowRight')move(1);if(event.key==='ArrowLeft')move(-1);if(event.key===' '){event.preventDefault();flip()}});render();if(window.location && window.location.hash==='#print')buildPrintPreview();
<\/script>${gamesMarkup(groups)}
</body></html>`;
    }

    function download(options) {
        const rows = Array.isArray(options && options.rows) ? options.rows : [];
        if (!rows.length) throw new Error('There are no vocabulary rows to download.');
        const title = safeFileName(options && options.title);
        const blob = new Blob([makeApp(title, toCards(rows), { publicationOptions: options.publicationOptions })], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = title + ' - Offline Study Cards.html';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 0);
    }

    const api = { studyStyles, fitText, classHomeButtonContent, pictureMarkup, fromKnowledgeDeck, appendStudyPicture, renderStudyQuestion, scheduleClassTerms, makeClassGames, download, makeApp, toCards, publicationCards, practiceRows, createAsteroids, mountChomp, mountFlappy, mountSnowblaster };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.PeninaOfflineStudyCards = api;
})();
