(() => {
    'use strict';
    const core=window.BinyanBuilder, $=id=>document.getElementById(id);
    const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    let vocabulary=null, pairs=[], uploadVersion=0, generationVersion=0, controller=null, busy=false, result=null, worksheetTitle='';
    const reviewUI=window.ReaderVowelReview.create();
    const mode=()=>document.querySelector('input[name="mode"]:checked').value;
    const pairLabel=pair=>{const [group,tense]=pair.split('|');return `${core.groupLabel(group)} · ${core.tenseNames[core.tenses.indexOf(tense)]} / ${tense}`;};
    function status(id,message,error=false){$(id).textContent=message;$(id).classList.toggle('error',error);}
    function serviceError(response){
        if([408,504].includes(response.status))return `The worksheet request timed out on the server (HTTP ${response.status}). Please try again.`;
        if([502,520].includes(response.status))return `The worksheet server returned a gateway error (HTTP ${response.status}). Please try again; your workbook and selections are still available.`;
        return `The worksheet service returned an unreadable response (HTTP ${response.status}). Please try again.`;
    }
    // Use Reader’s event framing; only a final checked result can become a worksheet.
    async function readWorksheetStream(response) {
        const interrupted = () => new Error(`The worksheet connection ended before the result arrived. Please try again; your workbook and selections are still available.`);
        const reader = response.body?.getReader();
        if (!reader) throw interrupted();
        const decoder = new TextDecoder();
        let buffer = '', dataLines = [];
        try {
            while (true) {
                let chunk;
                try {chunk = await reader.read();}
                catch (error) {if (error.name === 'AbortError') throw error; throw interrupted();}
                if (chunk.done) throw interrupted();
                buffer += decoder.decode(chunk.value, {stream:true});
                let newline;
                while ((newline = buffer.indexOf('\n')) !== -1) {
                    const line = buffer.slice(0, newline).replace(/\r$/, '');
                    buffer = buffer.slice(newline + 1);
                    if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
                    else if (line === '' && dataLines.length) {
                        let event;
                        try {event = JSON.parse(dataLines.join('\n'));} catch {throw interrupted();}
                        dataLines = [];
                        if (event?.type === 'result' && Number.isInteger(event.status) && event.status >= 200 && event.status < 600) return event;
                        if (event?.type !== 'progress' || typeof event.stage !== 'string') throw interrupted();
                    }
                }
            }
        } finally {
            await reader.cancel().catch(() => {});
            reader.releaseLock();
        }
    }

    function dirty(){
        generationVersion++;reviewUI.cancel();controller?.abort();controller=null;busy=false;
        if(result)$('preview-label').textContent='Previous worksheet';
        status('generation-status',result?'Settings changed. Build again to apply them; the previous worksheet is still available.':'Choose your patterns, then build a worksheet.');
        updateButton();
    }
    function eligiblePairs(){
        // Learn's catalogue does not depend on an uploaded mastery workbook.
        // Practice remains empty until its exact marked squares are available.
        return mode()==='practice'?(vocabulary?.binyanim||[]).filter(core.validPair):core.groups.flatMap(g=>core.tenses.map(t=>`${g}|${t}`).filter(core.validPair));
    }
    const mixing=()=>$('mix-patterns').checked;
    const currentPair=()=>`${$('group').value}|${$('tense').value}`;
    const selectedPairs=()=>mixing()?pairs:(eligiblePairs().includes(currentPair())?[currentPair()]:[]);
    function updatePicker(){
        const available=eligiblePairs(), previous=$('group').value, previousBinyan=$('binyan').value;
        const allGroups=core.groups.filter(g=>available.some(p=>p.split('|')[0]===g));
        const binyanim=[...new Set(allGroups.map(g=>g.split(' ')[0]))];
        $('binyan').replaceChildren(...binyanim.map(b=>new Option(core.binyanLabel(b),b)));
        if(binyanim.includes(previousBinyan))$('binyan').value=previousBinyan;
        $('binyan').disabled=!binyanim.length;
        const groups=allGroups.filter(g=>g.split(' ')[0]===$('binyan').value);
        $('group').replaceChildren(...groups.map(g=>new Option(core.rootTypeLabel(g),g)));
        if(groups.includes(previous))$('group').value=previous;
        $('group').disabled=!groups.length;
        updateTenses();
        $('selection-help').textContent=mode()==='practice'?'Only the exact binyan, root type and tense combinations marked X in this workbook are available.':'Choose any of the seven binyanim, even if it has no X marks in your workbook. All root types includes weak and irregular roots.';
    }
    function updateTenses(){
        const previous=$('tense').value;
        const available=eligiblePairs().filter(p=>p.split('|')[0]===$('group').value).map(p=>p.split('|')[1]);
        $('tense').replaceChildren(...available.map(t=>new Option(`${core.tenseNames[core.tenses.indexOf(t)]} / ${t}`,t)));
        if(available.includes(previous))$('tense').value=previous;
        $('tense').disabled=!available.length;$('add-pair').disabled=!available.length||pairs.length>=8;
    }
    function renderPairs(){
        $('pairs').replaceChildren(...pairs.map(pair=>{
            const chip=document.createElement('span');chip.className='pair-chip';
            const label=document.createElement('bdi');label.textContent=pairLabel(pair);
            const button=document.createElement('button');button.type='button';button.textContent='×';button.setAttribute('aria-label',`Remove ${pairLabel(pair)}`);
            button.addEventListener('click',()=>{pairs=pairs.filter(p=>p!==pair);dirty();renderPairs();});
            chip.append(label,button);return chip;
        }));
        $('pairs').hidden=!mixing();$('add-pair').hidden=!mixing();
        const selected=selectedPairs();
        status('pair-status',!vocabulary?(mode()==='learn'?'Choose a binyan and tense now. Upload your workbook to build the worksheet.':'Upload your filled-in workbook to choose from its X-marked combinations.'):mode()==='practice'&&!vocabulary.binyanim.length?'No supported combinations are marked X in your workbook. Mark the learned combinations, or choose Learn.':selected.length?`${selected.length} combination${selected.length===1?'':'s'} selected: ${selected.map(pairLabel).join('; ')}`:'Add at least one combination.');
        updateTenses();updateButton();
    }
    function request(){return core.validateRequest({mode:mode(),patternMode:$('pattern-mode').value,vocabulary,pairs:selectedPairs(),count:Number($('count').value),exercises:[...document.querySelectorAll('input[name=exercise]:checked')].map(input=>input.value),footnotes:$('footnotes').value});}
    function showReference(){
        $('reference-details').hidden=!vocabulary||!selectedPairs().length;
        if($('reference-details').hidden)return;
        $('reference-roots').innerHTML=selectedPairs().map(pair=>{
            const roots=vocabulary.verbs.map(root=>core.catalogue.describe(root,pair));
            const list=kind=>roots.filter(root=>root[kind]).map(root=>`<bdi dir="rtl">${esc(root.root)}</bdi>`).join(' · ')||'None';
            return `<div class="root-reference"><p><strong>${esc(pairLabel(pair))}</strong></p><p>Standard: ${list('standard')}</p><p>Exceptions: ${list('exception')}</p><p class="muted">Not verified for this combination: ${list('unverified')}</p></div>`;
        }).join('');
    }
    function updateButton(){
        let valid=true,reason='';try{
            const input=request(),available=core.eligibleRoots(input),missing=input.pairs.filter(pair=>!available[pair].length);
            if(missing.length)throw new Error(`No suitable roots verified for ${core.patternModes[input.patternMode]}: ${missing.map(pairLabel).join('; ')}. Try the other pattern selection or add roots. See “Which uploaded roots fit?” for details.`);
        }catch(error){valid=false;reason=error.message;}
        showReference();
        if(!busy&&!valid)status('generation-status',mode()==='practice'&&vocabulary&&!vocabulary.binyanim.length?'Practice needs X marks beside learned combinations in your workbook. Choose Learn to introduce a binyan or pattern without X marks.':reason);
        $('generate').disabled=busy||!valid;$('generate').textContent=busy?'Building your worksheet…':'Build worksheet';
    }
    async function loadWorkbook(getFile){
        const version=++uploadVersion;vocabulary=null;pairs=[];dirty();updatePicker();renderPairs();$('vocabulary-details').hidden=true;
        status('upload-status','Opening workbook…');
        try{
            const file=await getFile();
            if(!file)throw new Error('Choose an Excel workbook to begin.');
            if(!/\.xlsx?$/i.test(file.name))throw new Error('Please upload an Excel workbook (.xlsx or .xls).');
            if(file.size>5*1024*1024)throw new Error('Please upload a workbook smaller than 5 MB.');
            const bytes=await file.arrayBuffer();
            const parsed=/\.xls$/i.test(file.name)?VocabularyUpload.readXls(bytes,XLSX):await VocabularyUpload.readExcel(bytes,ExcelJS);
            if(!parsed.verbs.length)throw new Error('This workbook contains no mastered roots. Add roots in column A to build conjugation practice.');
            // Validate roots now, before a teacher spends time configuring a worksheet.
            core.validateRequest({mode:'learn',vocabulary:parsed,pairs:['פעל שלם|עבר'],count:6});
            if(version!==uploadVersion)return;
            vocabulary={...parsed,forms:parsed.binyanim,binyanim:parsed.binyanim.filter(core.validPair)};
            const supporting=core.vocabularyKeys.reduce((sum,key)=>sum+(parsed[key]?.length||0),0);
            status('upload-status',`${file.name}: ${parsed.verbs.length} roots · ${vocabulary.binyanim.length} supported learned combinations · ${supporting} familiar words and expressions`);
            $('roots').textContent=parsed.verbs.join('  ·  ');$('vocabulary-details').hidden=false;
            updatePicker();dirty();renderPairs();
        }catch(error){if(version===uploadVersion)status('upload-status',error.message,true);}
    }
    $('vocabulary').addEventListener('change',event=>loadWorkbook(async()=>event.target.files[0]));
    $('sample').addEventListener('click',()=>{
        $('vocabulary').value='';
        loadWorkbook(async()=>{
            const response=await fetch('/PeninaPlus-Reader/David_Mastered_Vocabulary.xlsx');
            if(!response.ok)throw new Error('The sample workbook could not be loaded. Please upload a workbook.');
            return new File([await response.blob()],'David_Mastered_Vocabulary.xlsx');
        });
    });
    document.querySelectorAll('input[name="mode"]').forEach(input=>input.addEventListener('change',()=>{
        pairs=pairs.filter(pair=>eligiblePairs().includes(pair));updatePicker();dirty();renderPairs();
    }));
    $('binyan').addEventListener('change',()=>{updatePicker();dirty();renderPairs();});
    $('group').addEventListener('change',()=>{updateTenses();dirty();renderPairs();});
    $('tense').addEventListener('change',()=>{dirty();renderPairs();});
    $('pattern-mode').addEventListener('change',()=>{dirty();renderPairs();});
    $('mix-patterns').addEventListener('change',()=>{
        if(mixing()&&!pairs.length&&eligiblePairs().includes(currentPair()))pairs=[currentPair()];
        dirty();renderPairs();
    });
    $('add-pair').addEventListener('click',()=>{
        const pair=`${$('group').value}|${$('tense').value}`;
        if(pairs.includes(pair)){status('pair-status','That combination is already selected.');return;}
        if(!eligiblePairs().includes(pair)||pairs.length>=8)return;
        pairs.push(pair);dirty();renderPairs();
    });
    document.querySelectorAll('input[name=exercise]').forEach(input=>input.addEventListener('change',dirty));
    $('count').addEventListener('change',()=>{dirty();if(selectedPairs().length>Number($('count').value))status('generation-status','Choose at least as many questions as selected combinations.',true);});
    $('title').addEventListener('input',dirty);
    const header=(title,r,key=false)=>`<div class="worksheet-heading"><p class="eyebrow">PENINA BINYAN BUILDER${key?' · ANSWER KEY':''}</p><h2>${esc(title)}</h2><p>${esc(r.request.mode==='learn'?'Learn a new pattern':'Practice learned patterns')} · ${esc(core.patternModes[r.request.patternMode||'standard'])} · ${r.questions.length} questions</p><p>${r.request.pairs.map(p=>`<bdi>${esc(pairLabel(p))}</bdi>`).join(' / ')}</p>${key?'':'<div class="name-line"><span>Name: ____________________</span><span>Date: ______________</span></div>'}</div>`;
    function renderWorksheet(r,title){
        const footnotes=$('footnotes').value;
        $('empty-preview').hidden=true;$('output').hidden=false;
        $('student-sheet').innerHTML=header(title,r)+r.lessons.map(lesson=>`<section class="lesson"><h3><bdi>${esc(pairLabel(lesson.pair))}</bdi></h3><p>Model root: <bdi class="hebrew">${esc(lesson.root)}</bdi> — ${esc(lesson.meaning)}</p><p class="pattern-note">${esc(core.catalogue.reference(lesson.root,lesson.pair,r.request.patternMode).pattern.reason)}</p><p>${esc(lesson.explanation)}</p><table class="model-table" dir="rtl"><thead><tr><th>Person / form</th><th>Model form</th></tr></thead><tbody>${lesson.forms.map(row=>`<tr><td dir="rtl" lang="he">${esc(core.people[row.person])}</td><td dir="rtl" lang="he">${esc(row.answer)}</td></tr>`).join('')}</tbody></table></section>`).join('')+
            window.BinyanExercises.render(r.questions,{footnotes});
        $('answer-sheet').innerHTML=header(title,r,true)+window.BinyanExercises.render(r.questions,{key:true,footnotes});
        const sources=[...new Map([...r.lessons,...r.questions].map(item=>{
            const ref=core.catalogue.reference(item.root,item.pair,r.request.patternMode);return [ref.source,ref];
        })).values()];
        const attribution='<p>Forms adapted from <a href="https://kaikki.org/dictionary/Hebrew/index.html" target="_blank" rel="noopener">Wiktionary contributors via Kaikki.org</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>.</p>';
        $('student-sheet').innerHTML+=`<aside class="reference-sources">${attribution}</aside>`;
        $('answer-sheet').innerHTML+=`<aside class="reference-sources">${attribution}<p>${sources.map(ref=>`<a href="${esc(ref.source)}" target="_blank" rel="noopener">${esc(ref.lemma)}</a>`).join(' · ')}</p></aside>`;
        window.BinyanPagination.paginate($('student-sheet'),footnotes);
        window.BinyanPagination.paginate($('answer-sheet'),footnotes);
    }
    function reviewState(){
        const pending=!!result?.sentenceReview?.vocalizationReview;
        $('print').disabled=pending;
        $('review-sentences').hidden=!pending;
        document.body.classList.toggle('sentence-review-pending',pending);
    }
    async function reviewDraft(signal){
        const version=generationVersion,draft=result,data=draft?.sentenceReview;if(!data?.vocalizationReview)return;
        const apply=()=>{
            if(result!==draft||version!==generationVersion)return;
            const updated=window.BinyanSentenceReview.apply(draft,data.text);
            Object.assign(draft,window.BinyanVocabulary.prepare(updated,draft.request));
            renderWorksheet(draft,worksheetTitle);
        };
        const accepted=await reviewUI.open(data,{signal,onChange:apply});
        if(result!==draft||version!==generationVersion)return;
        apply();if(accepted)delete draft.sentenceReview;
        reviewState();
        status('generation-status',accepted?'Worksheet ready. Sentence review completed.':'Draft saved. Resume sentence review before printing, or rebuild if the wording needs changing.');
    }
    $('review-sentences').addEventListener('click',()=>reviewDraft().catch(error=>status('generation-status',error.message,true)));
    $('generate').addEventListener('click',async()=>{
        let input;try{input=request();}catch(error){status('generation-status',error.message,true);return;}
        const version=++generationVersion;reviewUI.cancel();controller?.abort();const active=new AbortController();controller=active;busy=true;updateButton();
        const title=$('title').value.trim()||'Hebrew conjugation practice';
        status('generation-status','Building and checking your worksheet. This may take a few minutes.');
        const timeout=setTimeout(()=>active.abort(),285000);
        try{
            const response=await fetch('/api/generate',{method:'POST',headers:{'Content-Type':'application/json','Accept':'text/event-stream'},body:JSON.stringify({...input,action:'binyan-worksheet'}),signal:active.signal});
            let data,responseStatus=response.status;
            if(response.ok&&response.headers?.get('content-type')?.split(';')[0].trim()==='text/event-stream'){
                const event=await readWorksheetStream(response);data=event.data;responseStatus=event.status;
            }else try{data=await response.json();}catch(error){if(error.name==='AbortError')throw error;throw new Error(serviceError(response));}
            if(!response.ok||responseStatus>=400||data?.error)throw new Error(typeof data?.error==='string'?data.error:serviceError(response));
            core.validateResult(data,input);
            if(version!==generationVersion)return;
            const prepared={...window.BinyanVocabulary.prepare(data,input),request:input};
            await document.fonts.ready;
            if(version!==generationVersion)return;
            result=prepared;worksheetTitle=title;
            $('show-key').checked=false;$('answer-sheet').hidden=true;
            renderWorksheet(result,title);$('preview-label').textContent='Ready to review';
            reviewState();
            clearTimeout(timeout);
            if(result.sentenceReview)await reviewDraft(active.signal);
            else status('generation-status','Worksheet ready. Review the model forms and answer key, then print.');
            if(window.innerWidth<801)$('preview-heading').scrollIntoView({behavior:'smooth'});
        }catch(error){if(version===generationVersion)status('generation-status',error.name==='AbortError'?'The request took too long. Please try again.':error.message,true);}
        finally{clearTimeout(timeout);if(version===generationVersion){busy=false;controller=null;updateButton();}}
    });
    $('show-key').addEventListener('change',()=>{$('answer-sheet').hidden=!$('show-key').checked;window.BinyanPagination.scale($('answer-sheet'));});
    $('footnotes').addEventListener('change',()=>{if(result)renderWorksheet(result,worksheetTitle);});
    $('font').addEventListener('change',async()=>{
        document.documentElement.style.setProperty('--hebrew-font',`"${$('font').value}"`);
        await document.fonts.load(`14pt "${$('font').value}"`);
        if(result)renderWorksheet(result,worksheetTitle);
    });
    window.addEventListener('resize',()=>{for(const id of ['student-sheet','answer-sheet'])window.BinyanPagination.scale($(id));});
    document.body.dataset.print='student';
    $('print-target').addEventListener('change',()=>{document.body.dataset.print=$('print-target').value;});
    $('print').addEventListener('click',()=>{if(result?.sentenceReview?.vocalizationReview)return;document.body.dataset.print=$('print-target').value;window.print();});
    updatePicker();renderPairs();
})();
