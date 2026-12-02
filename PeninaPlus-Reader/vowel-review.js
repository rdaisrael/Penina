(function(root,factory){
    if(typeof module==='object'&&module.exports)module.exports=factory(require('./reader-core'));
    else root.ReaderVowelReview=factory(root.ReaderCore);
})(typeof globalThis!=='undefined'?globalThis:this,function(core){
    'use strict';
    function applyChoice(data,item,value) {
        const review=data.vocalizationReview, tokens=core.words(data.text), token=tokens[item.wordIndex];
        if (!review || !review.items.includes(item) || !token || typeof value!=='string'
            || !/^[א-ת\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]+$/.test(value)
            || core.normalizeWord(value)!==core.normalizeWord(token[0])) {
            throw new Error('Keep the same letters and change only the vowel marks.');
        }
        const text=data.text.slice(0,token.index)+value+data.text.slice(token.index+token[0].length);
        const result=(review.manual || review.preserveResult) ? repointResult(data.readerResult,text) : core.buildResult(review.dictaText,review.analysis,review.dictaTokens,text);
        if(data.readerResult.vowelChoices)result.vowelChoices=data.readerResult.vowelChoices;
        data.text=result.text;data.readerResult=result;item.selected=value;
        return data;
    }
    const vowelMarks = ['','\u05B0','\u05B1','\u05B2','\u05B3','\u05B4','\u05B5','\u05B6','\u05B7','\u05B8','\u05B9','\u05BA','\u05BB','\u05C7'];
    const withoutMarks = text => text.normalize('NFD').replace(/[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/g,'');
    function splitLetters(word) {
        return Array.from(word.matchAll(/[א-ת][\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]*/g));
    }
    function letterAtCaret(word,caret) {
        const letters=splitLetters(word);let index=0;
        letters.forEach((letter,i)=>{if(letter.index<caret)index=i;});return index;
    }
    function setMark(word,index,kind,mark) {
        const letters=splitLetters(word),letter=letters[index];
        if(!letter || letters.map(item=>item[0]).join('')!==word)throw new Error('Select a Hebrew letter first.');
        let cluster=letter[0];
        if(kind==='vowel' && vowelMarks.includes(mark)) cluster=cluster.replace(/[\u05B0-\u05BB\u05C7]/g,'')+mark;
        else if(kind==='dot' && mark==='\u05BC') cluster=cluster.includes(mark)?cluster.replace(/\u05BC/g,''):cluster+mark;
        else if(kind==='shin' && ['','\u05C1','\u05C2'].includes(mark) && cluster[0]==='ש') cluster=cluster.replace(/[\u05C1\u05C2]/g,'')+mark;
        else throw new Error('That mark does not apply to this letter.');
        return word.slice(0,letter.index)+cluster.normalize('NFD')+word.slice(letter.index+letter[0].length);
    }
    function repointResult(result,text) {
        const before=core.words(result.text),after=core.words(text);
        if(withoutMarks(result.text)!==withoutMarks(text) || before.length!==after.length || before.length!==result.words.length
            || before.some((word,i)=>word[0]!==result.words[i].word))throw new Error('The selected text has changed. Reopen the word.');
        const updatedWords=result.words.map((word,i)=>({...word,word:after[i][0],start:after[i].index}));
        const notes=result.notes.map(note=>{
            const end=result.words.findIndex(word=>word.noteId===note.id),count=core.words(note.word).length,start=end-count+1;
            return end<0 || !count || start<0 ? {...note} : {...note,word:text.slice(after[start].index,after[end].index+after[end][0].length)};
        });
        const source=core.words(result.sourceText||result.text);
        if(source.length!==after.length)throw new Error('The saved word alignment is incomplete. Regenerate the reading before editing.');
        const spellingChanges=source.flatMap((word,i)=>core.normalizeWord(word[0])!==core.normalizeWord(after[i][0])
            ? [{source:word[0],pointed:after[i][0]}] : []);
        return {...result,text,words:updatedWords,notes,spellingChanges};
    }
    function worksheetResult(saved) {
        const text=core.worksheetAnalysisText(saved),worksheet=saved.worksheet;
        const ids=[...(worksheet.titleNoteIds||core.words(worksheet.title).map(()=>null)),...worksheet.questions.flatMap(q=>q.noteIds||core.words(q.text).map(()=>null))];
        const vowelChoices=[...(worksheet.titleVowelChoices||core.words(worksheet.title).map(()=>[])),...worksheet.questions.flatMap(q=>q.vowelChoices||core.words(q.text).map(()=>[]))];
        const notes=worksheet.notes||[],byId=new Map(notes.map(note=>[note.id,note]));
        return {text,sourceText:text,words:core.words(text).map((word,i)=>({word:word[0],start:word.index,noteId:ids[i],mastered:!ids[i],translation:byId.get(ids[i])?.translation||''})),notes,vowelChoices,spellingChanges:[]};
    }
    function manualData(result,index) {
        const word=result.words[index]?.word;
        if(!word)throw new Error('Select a Hebrew word in the reading.');
        const raw=result.vowelChoices?.[index];
        const choices=Array.isArray(raw)?raw.filter(value=>typeof value==='string'&&withoutMarks(value)===withoutMarks(word)):[];
        const draft=structuredClone(result);
        return {text:result.text,readerResult:draft,vocalizationReview:{manual:true,analysis:{words:result.words},items:[{wordIndex:index,kind:'nikud',reason:'Choose a suggested reading or edit the vowel marks on individual letters.',word,choices,selected:word}]}};
    }
    function create() {
        const dialog=document.getElementById('vowel-review-dialog');
        const fields=document.getElementById('vowel-review-fields');
        const preview=document.getElementById('vowel-review-preview');
        const error=document.getElementById('vowel-review-error');
        const accept=document.getElementById('vowel-review-accept');
        let finish;
        const end=value=>{if(!finish)return;const resolve=finish;finish=null;dialog.close();resolve(value);};
        document.getElementById('vowel-review-later').addEventListener('click',()=>end(false));
        dialog.addEventListener('cancel',event=>{event.preventDefault();end(false);});
        const node=(tag,text,className)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(className)el.className=className;return el;};
        return {
            cancel(){end(false);},
            open(data,{onChange=()=>{},signal}={}) {
                end(false);
                if(signal?.aborted)return Promise.resolve(false);
                const review=data.vocalizationReview;
                document.getElementById('vowel-review-title').textContent=review.manual?'Edit word nikkud':'Review nikkud choices';
                document.getElementById('vowel-review-help').textContent=review.manual
                    ? 'Click just after a Hebrew letter, or select a letter below, then choose its marks. Save applies your changes to this occurrence; Cancel keeps the original.'
                    : 'Your completed draft is below. Choose a reading for each highlighted word. Changes appear immediately; only that occurrence changes.';
                accept.textContent=review.manual?'Save changes':'Use these choices and continue';
                document.getElementById('vowel-review-later').textContent=review.manual?'Cancel':'Keep draft and review later';
                fields.replaceChildren();error.textContent='';
                const refresh=()=>{
                    preview.textContent=data.text.replace(/\[SECTION \d+\]\s*/g,'').replace(/\[LINE\]/g,'__________');
                    accept.disabled=review.items.some(item=>!item.selected);
                };
                review.items.forEach((item,number)=>{
                    const field=node('fieldset');field.append(node('legend',`${number+1}. ${item.kind==='context'?'Check the meaning':'Choose the nikkud'}`));
                    const tokens=core.words(data.text),token=tokens[item.wordIndex];
                    const start=Math.max(0,item.wordIndex-5),end=Math.min(tokens.length-1,item.wordIndex+5);
                    const context=node('p',undefined,'vowel-review-context');context.dir='rtl';
                    context.append(document.createTextNode(data.text.slice(tokens[start].index,token.index)));
                    context.append(node('mark',token[0]));
                    context.append(document.createTextNode(data.text.slice(token.index+token[0].length,tokens[end].index+tokens[end][0].length)));
                    field.append(context,node('p',item.reason));
                    const meaning=review.analysis.words[item.wordIndex]?.translation;
                    if(meaning)field.append(node('p',`Current vocabulary meaning: ${meaning}`));
                    if(item.kind==='context') {
                        field.append(node('p',review.contextHelp || 'Vowel choices cannot resolve this meaning or content issue. You can keep the draft, then use Edit Questions if needed.'));
                        const label=node('label'),check=node('input');check.type='checkbox';check.checked=!!item.selected;
                        label.append(check,document.createTextNode('I have checked the meaning and want to keep this wording.'));
                        check.addEventListener('change',()=>{item.selected=check.checked;refresh();});field.append(label);
                    } else {
                        const options=node('div',undefined,'vowel-review-options');
                        const choices=[{value:token[0],label:'Keep current'}];
                        item.choices.forEach(value=>choices.push({value,label:'Dicta suggestion'}));
                        let syncLetters=()=>{};
                        const choose=value=>{
                            try {applyChoice(data,item,value);error.textContent='';refresh();syncLetters(value);onChange(data);}
                            catch(failure){delete item.selected;error.textContent=failure.message;refresh();}
                        };
                        choices.forEach(({value,label},i)=>{
                            const row=node('label'),radio=node('input');radio.type='radio';radio.name=`vowel-choice-${number}`;radio.value=value;
                            radio.checked=item.selected===value&&i===choices.findIndex(choice=>choice.value===value);
                            const hebrew=node('span',value,'vowel-review-word');hebrew.dir='rtl';hebrew.lang='he';
                            row.append(radio,hebrew,node('span',label));radio.addEventListener('change',()=>choose(value));options.append(row);
                        });
                        if(!item.choices.length)field.append(node('p',review.manual?'No saved Dicta alternatives are available for this word. You can edit its marks below.':'Dicta returned no compatible alternatives for this word. Keep the current form or enter your own vowel marks.'));
                        const customLabel=node('label'),customRadio=node('input');customRadio.type='radio';customRadio.name=`vowel-choice-${number}`;
                        customLabel.append(customRadio,document.createTextNode('Enter my own vowel marks'));
                        const custom=node('input');custom.type='text';custom.dir='rtl';custom.lang='he';custom.className='vowel-review-custom';custom.value=typeof item.selected==='string'?item.selected:token[0];custom.setAttribute('aria-label',`Your vocalization for word ${number+1}`);
                        customRadio.addEventListener('change',()=>choose(custom.value));
                        custom.addEventListener('input',()=>{customRadio.checked=true;choose(custom.value);});
                        const letterEditor=node('div',undefined,'vowel-letter-editor');
                        letterEditor.append(node('p','Click immediately after a letter in the box above, or select a letter here.'));
                        const lettersRow=node('div',undefined,'vowel-letter-row');lettersRow.dir='rtl';lettersRow.setAttribute('role','group');lettersRow.setAttribute('aria-label','Letters in this word');
                        const selectedLabel=node('p',undefined,'vowel-selected-letter');selectedLabel.setAttribute('aria-live','polite');
                        const palette=node('div',undefined,'vowel-palette');palette.setAttribute('role','group');palette.setAttribute('aria-label','Vowel marks');
                        let activeLetter=0,shinButtons=[];
                        const paintLetters=()=>{
                            const letters=splitLetters(custom.value);activeLetter=Math.min(activeLetter,Math.max(0,letters.length-1));
                            lettersRow.replaceChildren();
                            letters.forEach((letter,index)=>{
                                const button=node('button',letter[0],'vowel-letter');button.type='button';button.setAttribute('aria-label',`Letter ${index+1}: ${letter[0][0]}`);button.setAttribute('aria-pressed',String(index===activeLetter));
                                button.addEventListener('click',()=>{activeLetter=index;custom.focus();custom.setSelectionRange(letter.index+1,letter.index+1);paintLetters();});lettersRow.append(button);
                            });
                            selectedLabel.textContent=letters[activeLetter]?`Selected letter: ${letters[activeLetter][0]}`:'Select a Hebrew letter.';
                            shinButtons.forEach(button=>button.disabled=letters[activeLetter]?.[0][0]!=='ש');
                        };
                        syncLetters=value=>{custom.value=value;paintLetters();};
                        const caret=()=>{activeLetter=letterAtCaret(custom.value,custom.selectionStart||0);paintLetters();};
                        custom.addEventListener('click',caret);custom.addEventListener('keyup',caret);custom.addEventListener('select',caret);
                        const edit=(kind,mark)=>{
                            try {
                                const value=setMark(custom.value,activeLetter,kind,mark);customRadio.checked=true;choose(value);
                                const letter=splitLetters(value)[activeLetter];custom.focus();custom.setSelectionRange(letter.index+letter[0].length,letter.index+letter[0].length);
                            } catch(failure){error.textContent=failure.message;}
                        };
                        const names=['No vowel','Sheva','Hataf segol','Hataf patah','Hataf qamats','Hiriq','Tsere','Segol','Patah','Qamats','Holam','Holam haser','Qubuts','Qamats qatan'];
                        vowelMarks.forEach((mark,index)=>{const button=node('button',mark?'◌'+mark+' '+names[index]:names[index]);button.type='button';button.setAttribute('aria-label',names[index]);button.addEventListener('click',()=>edit('vowel',mark));palette.append(button);});
                        const dots=node('div',undefined,'vowel-palette');
                        const dagesh=node('button','Dagesh / shuruk');dagesh.type='button';dagesh.addEventListener('click',()=>edit('dot','\u05BC'));dots.append(dagesh);
                        [['','No shin/sin dot'],['\u05C1','Shin dot'],['\u05C2','Sin dot']].forEach(([mark,label])=>{const button=node('button',label);button.type='button';button.addEventListener('click',()=>edit('shin',mark));shinButtons.push(button);dots.append(button);});
                        letterEditor.append(lettersRow,selectedLabel,palette,dots);
                        field.append(options,customLabel,custom,letterEditor);paintLetters();
                    }
                    fields.append(field);
                });
                refresh();dialog.showModal();
                accept.onclick=()=>{if(accept.disabled)return;delete data.vocalizationReview;onChange(data);end(true);};
                return new Promise(resolve=>{
                    const abort=()=>end(false);
                    finish=value=>{signal?.removeEventListener('abort',abort);resolve(value);};
                    signal?.addEventListener('abort',abort,{once:true});
                });
            }
        };
    }
    return {create,applyChoice,splitLetters,letterAtCaret,setMark,repointResult,worksheetResult,manualData};
});
