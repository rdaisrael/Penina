"use strict";
// Shared presentation; existing correction forms remain responsible for saving grades.
window.QuizCorrection = (() => {
    const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    function compareStudents(a, b) {
        const parts = student => {
            const name = String(student.name || '').trim().replace(/\s+/g, ' ');
            if (name.includes(',')) {
                const [last, ...first] = name.split(',');
                return [last.trim(), first.join(',').trim()];
            }
            const words = name.split(' ');
            return [words.pop(), words.join(' ')];
        };
        const [lastA, firstA] = parts(a), [lastB, firstB] = parts(b);
        const compare = (x, y) => x.localeCompare(y, undefined, {sensitivity:'base'});
        return compare(lastA, lastB) || compare(firstA, firstB) || compare(String(a.id || ''), String(b.id || ''));
    }
    function state(score, max) {
        if (score === null || score === undefined) return ['pending', 'Teacher will correct'];
        if (score >= max) return ['correct', '✓ Correct'];
        if (score === 0) return ['incorrect', '✕ Incorrect'];
        return ['partial', '◐ Partial credit'];
    }
    function correctionArrow(position = 'next') {
        return `<button type="button" class="next-correction${position==='first'?' first-correction':''}" aria-label="Go to ${position} question requiring teacher correction" title="${position==='first'?'First':'Next'} question requiring teacher correction"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M12 2v20M2 12l10 10 10-10" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
    }
    function question(q, i, answers, auto, manual, step) {
        const grade = auto || manual, max = grade.max, [kind, label] = state(grade.score, grade.correctnessMax ?? max);
        const reference = auto ? auto.correctAnswer : manual.modelAnswer;
        const handCorrected = kind !== 'pending' && (!auto || auto.overridden);
        return `<section class="review-question ${q.extraCredit?'extra-credit':''}" data-grade="${kind}">
            <div class="question-heading"><span class="question-number">Question ${q.number ?? i+1}</span>${q.extraCredit?'<span class="extra-credit-badge">Extra credit</span>':q.thrownOut?'<span class="extra-credit-badge">Thrown out · Earns base points</span>':''}<span class="grade-result"><span class="grade-badge">${label}</span><span class="hand-corrected-dot" role="img" aria-label="Hand corrected" title="Hand corrected" ${handCorrected?'':'hidden'}></span>${correctionArrow()}</span><span class="question-points">${grade.score ?? '—'} / ${max} points</span></div>
            <h2 class="review-prompt" dir="auto">${escape(q.prompt)}</h2>${typeof QuizRecording!=='undefined'?QuizRecording.content(q):''}${typeof QuizPicture!=='undefined'?QuizPicture.render(q):''}${typeof QuizQuestionAudio!=='undefined'?QuizQuestionAudio.render(q):''}
            <div class="answer-comparison"><div class="student-response"><h3>Student’s answer</h3>${q.type==='recording' && typeof QuizRecording!=='undefined'?QuizRecording.player(i,answers[0],'',q.recordingDeleted,true):answers.map((a,j)=>`<div class="response-part">${q.fields ? `<span class="field-label" dir="auto">${escape(q.fields[j])}</span>` : answers.length > 1 ? `<span class="field-label">${q.pictureResponseMode==='markers'?'Marker':'Part'} ${j+1}</span>` : ''}<p dir="auto">${escape(a || '(No answer)')}</p></div>`).join('')}</div>
            <div class="reference-response"><h3>${auto ? 'Correct answer' : 'Model answer'}</h3><p dir="auto">${escape(reference || 'No model answer provided.')}</p></div></div>
            <div class="question-marking">${auto ? `<label>Points awarded <span class="points-range">(suggested: 0–${max})</span><input aria-label="Points for question ${q.number ?? i+1}" name="auto${i}" data-question-number="${q.number ?? i+1}" data-original="${auto.originalScore ?? auto.score}" data-answer-max="${auto.answerMax ?? max}" type="number" min="0" data-max="${max}" step="${step}" value="${auto.score}" required></label><span class="marking-hint">Answer-key score: ${auto.originalScore ?? auto.score}/${max}. Change the points to override this student’s mark. <strong class="override-label">${auto.overridden ? 'Teacher override' : ''}</strong></span>` : `<label>Points awarded <span class="points-range">(suggested: 0–${max})</span><input aria-label="Points for question ${q.number ?? i+1}" name="manual${i}" data-question-number="${q.number ?? i+1}" type="number" min="0" data-max="${max}" step="${step}" value="${manual.score ?? ''}" placeholder="—"></label><span class="marking-hint">You may award more than the suggested points. Leave blank if this answer still needs correction.</span>`}</div>
            <label class="override-explanation">Explanation for the student <span class="muted">${auto?'(included in the email when you override this mark)':'(included in the corrected-test email)'}</span><textarea name="explanation${i}" maxlength="2000" dir="auto" placeholder="Explain the points awarded or why you revised this mark.">${escape(grade.explanation || '')}</textarea></label>
        </section>`;
    }
    const pendingCorrectionJumps = new WeakMap();
    function goToQuestion(question) {
        question.querySelector('.question-marking input').focus({preventScroll:true});
        question.scrollIntoView({block:'start', behavior:'instant'});
    }
    // Wait for the previous student's panel to collapse before positioning the new one.
    // Capture is required because native details toggle events do not bubble.
    document.addEventListener('toggle', event => {
        const submission = event.target;
        if (!submission.matches('#reports > details.card')) return;
        if (!submission.open) {
            pendingCorrectionJumps.delete(submission);
            return;
        }
        requestAnimationFrame(() => {
            if (submission.isConnected && submission.open) {
                const question = pendingCorrectionJumps.get(submission);
                pendingCorrectionJumps.delete(submission);
                if (question) goToQuestion(question);
                else submission.scrollIntoView({block:'start', behavior:'instant'});
            }
        });
    }, true);
    document.addEventListener('click', event => {
        const button = event.target.closest('.next-correction');
        if (!button) return;
        const current = button.closest('.review-question');
        const submission = current ? null : button.closest('details.card');
        const form = current ? button.closest('form.correction') : submission?.querySelector('form.correction');
        if (!form) return;
        const questions = [...form.querySelectorAll('.review-question')];
        const next = questions.slice(questions.indexOf(current) + 1).find(card => card.dataset.grade === 'pending');
        if (!next) return;
        if (submission) {
            event.preventDefault();
            if (!submission.open) {
                pendingCorrectionJumps.set(submission, next);
                submission.open = true;
                return;
            }
        }
        goToQuestion(next);
    });
    // Keep native numeric validation, but require deliberate text entry for scores.
    const isScoreInput = target => target.matches('.question-marking input[type="number"]');
    document.addEventListener('keydown', event => {
        if (isScoreInput(event.target) && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
            event.preventDefault();
        }
    });
    document.addEventListener('wheel', event => {
        if (isScoreInput(event.target) && document.activeElement === event.target) {
            event.preventDefault();
        }
    }, {passive:false});
    const confirmedExtraPoints = new WeakMap();
    // Confirm before any save, Classroom transfer, or email handler can run.
    document.addEventListener('submit', event => {
        const form = event.target;
        if (!form.matches('form.correction')) return;
        const inputs = [...form.querySelectorAll('input[name^="manual"], input[name^="auto"]')].filter(input =>
            input.validity.valid && input.value !== '' && Number(input.value) > Number(input.dataset.max) &&
            confirmedExtraPoints.get(input) !== input.value);
        if (!inputs.length) return;
        const questions = inputs.map(input => `Question ${input.dataset.questionNumber ?? Number(input.name.replace(/^(manual|auto)/, ''))+1}: ${input.value} points awarded; ${input.dataset.max} assigned.`).join('\n');
        if (!window.confirm(`Did you intend to exceed the number of assigned points for ${inputs.length===1?'this question':'these questions'}?\n\n${questions}\n\nChoose OK to keep these scores, or Cancel to review them.`)) {
            event.preventDefault();
            event.stopImmediatePropagation();
            inputs[0].focus();
            return;
        }
        inputs.forEach(input => confirmedExtraPoints.set(input, input.value));
    }, true);
    document.addEventListener('input', event => {
        const input = event.target;
        if(input.matches('[data-recording-speed]'))return;
        confirmedExtraPoints.delete(input);
        const form=input.closest('form.correction');
        if(form) {
            form.dataset.classroomDraft='false';
            const emailButton=form.querySelector('[name="emailStudent"]');
            if(emailButton)emailButton.disabled=form.dataset.gradingMode!=='ungraded';
        }
        if(input.matches('.correction textarea')) { const form=input.closest('form');form.querySelector('.saveStatus').textContent=form.dataset.gradingMode==='ungraded'?'Unsaved changes — save feedback when you’re ready.':'Unsaved changes — save corrections when you’re ready.'; return; }
        if (!input.matches('.correction input[name^="manual"], .correction input[name^="auto"]')) return;
        const card = input.closest('.review-question');
        if (!card) return;
        const valid = input.validity.valid, score = input.value === '' ? null : Number(input.value);
        const max = Number(input.dataset.max ?? input.max);
        const comparisonMax=input.name.startsWith('auto') && score===Number(input.dataset.original)?Number(input.dataset.answerMax ?? max):max;
        const [kind,label] = valid ? state(score, comparisonMax) : ['pending', 'Check points'];
        const overrideLabel = card.querySelector('.override-label');
        if (overrideLabel) overrideLabel.textContent = valid && score !== Number(input.dataset.original) ? 'Teacher override' : '';
        card.querySelector('.hand-corrected-dot').hidden = !valid || score === null || (input.name.startsWith('auto') && score === Number(input.dataset.original));
        card.dataset.grade = kind;
        card.querySelector('.grade-badge').textContent = label;
        card.querySelector('.question-points').textContent = `${valid ? score ?? '—' : '—'} / ${max} points`;
        input.closest('form').querySelector('.saveStatus').textContent = 'Unsaved changes — save corrections when you’re ready.';
    });
    function overrides(form) {
        return Object.fromEntries([...form.querySelectorAll('input[name^="auto"]')]
            .filter(input => Number(input.value) !== Number(input.dataset.original))
            .map(input => [input.name.slice(4), Number(input.value)]));
    }
    function explanations(form) {
        const changed = overrides(form);
        return Object.fromEntries([...form.querySelectorAll('textarea[name^="explanation"]')]
            .filter(input => Object.hasOwn(changed,input.name.slice(11)) || form.elements.namedItem('manual'+input.name.slice(11)))
            .map(input => [input.name.slice(11),input.value.trim()]));
    }
    return {question, correctionArrow, overrides, explanations, compareStudents};
})();
