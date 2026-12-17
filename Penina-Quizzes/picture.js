/* Shared image presentation: marker coordinates are relative to the actual image. */
'use strict';
const QuizPicture = (() => {
    const cardMarkers = typeof module !== 'undefined' && module.exports ? require('../PeninaPlus-knowledge-builder/cards') : globalThis.PeninaKnowledgeCards;
    const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    function render(q, editable=false, selected=0) {
        if (!q.image || !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(q.image.src)) return '';
        const numbered=Array.isArray(q.image.markers), targets=Array.isArray(q.image.targets)?q.image.targets:null, lettered=targets?.length>1, markers=numbered?q.image.markers:targets||[q.image.marker];
        const active=editable?selected:q.markerIndex ?? null;
        const label=numbered?`Move marker ${active+1}: click the picture or use arrow keys`:'Place marker: click the picture or use arrow keys';
        const pins=markers.map((marker,i)=>marker?.type==='arrow'?cardMarkers.arrowMarkup(marker,numbered?String(i+1):lettered?'ABCDE'[i]:''):marker?`<span class="picture-marker ${numbered?'numbered '+(i===active?'active':'inactive'):lettered?'lettered '+(editable&&i===active?'active':''):''}" style="left:${Number(marker.x)*100}%;top:${Number(marker.y)*100}%" aria-label="${numbered?'Marker '+(i+1)+(i===active?(q.pictureGroup||q.markerIndex!==undefined?', current question':', current marker'):''):lettered?'Target '+'ABCDE'[i]:'Marked location'}">${numbered?i+1:lettered?'ABCDE'[i]:'＋'}</span>`:'').join('');
        return `<figure class="quiz-picture"><div class="picture-frame" ${editable?`data-picture-target tabindex="0" role="button" aria-label="${label}"`:''}><img src="${escape(q.image.src)}" alt="${escape(q.image.alt || 'Question picture')}" draggable="false">${pins}</div>${numbered?`<figcaption>${editable?'Editing marker <strong>'+(active+1)+'</strong>. Click the picture to move it.':q.markerIndex!==undefined?'Answer about marker <strong>'+(active+1)+'</strong> (highlighted).':q.pictureResponseMode==='markers'?'Write an answer for each numbered marker.':'Use the numbered markers to answer the question.'}</figcaption>`:lettered?`<figcaption>Markers A–${'ABCDE'[targets.length-1]}.</figcaption>`:q.image.marker?.type==='arrow'?'<figcaption>Answer about the location the arrow points to.</figcaption>':q.image.marker?'<figcaption>Answer about the location marked with ＋.</figcaption>':''}</figure>`;
    }
    function group(questions,q){return q.pictureGroup?questions.filter(item=>item.pictureGroup===q.pictureGroup):[q];}
    function addMarker(questions,q){
        if(!q.image)throw Error('Upload a picture first.');
        if(questions.length>=100)throw Error('Use up to 100 questions per quiz.');
        const markers=q.image.markers || [q.image.marker || {x:0.5,y:0.5}];
        if(markers.length>=5)throw Error('Use up to 5 markers per picture.');
        q.pictureGroup ||= crypto.randomUUID();q.markerIndex ??= 0;
        const members=group(questions,q), next=[...markers,{x:0.2+0.15*(markers.length%5),y:0.25+0.15*Math.floor(markers.length/5)}];
        for(const item of members){item.image={...item.image,marker:null,markers:structuredClone(next)};}
        const added={type:'text',pictureQuestion:true,pictureGroup:q.pictureGroup,markerIndex:next.length-1,image:structuredClone(q.image),prompt:'',answer:'',points:q.points,allowHalfCredit:q.allowHalfCredit===true,extraCredit:q.extraCredit===true,scoringMode:'total',direction:q.direction};
        const last=Math.max(...members.map(item=>questions.indexOf(item)));questions.splice(last+1,0,added);return added;
    }
    function markerLocations(q){return q.image?.markers || q.image?.targets || (q.image?.marker?[q.image.marker]:[]);}
    function addTarget(q){
        if(!q.image)throw Error('Upload a picture first.');
        const markers=markerLocations(q);
        if(markers.length>=5)throw Error('Use up to 5 markers per picture.');
        q.image.targets=[...markers,{x:0.2+0.15*markers.length,y:0.4}];q.image.marker=q.image.targets[0];
        return q.image.targets.length-1;
    }
    function removeTarget(q,index){
        const markers=[...markerLocations(q)];markers.splice(index,1);
        q.image.marker=markers[0] || null;
        if(markers.length)q.image.targets=markers;else delete q.image.targets;
    }
    function addQuestionMarker(q,questions=[]){
        if(!q.image)throw Error('Upload a picture first.');
        const markers=q.image.markers || q.image.targets || (q.image.marker?[q.image.marker]:[]);
        if(markers.length>=5)throw Error('Use up to 5 markers per picture.');
        if(q.pictureGroup){
            const members=group(questions,q);
            if(!members.includes(q) || members.length!==markers.length)throw Error('Load the complete saved quiz before editing its markers.');
            const answers=markers.map((_,i)=>members.find(item=>item.markerIndex===i)?.answer || '');
            // Retain every existing question, its answer and its highlighted marker.
            // Only the edited question gains a marker; no new question is created.
            for(const item of members){
                item.image=structuredClone(item.image);
                item.pictureResponseMode='shared';item.pictureAnswers=[...answers];
                delete item.pictureGroup;
            }
            if(members.length===1)q.pictureResponseMode='markers';
        }
        delete q.markerIndex;
        q.pictureResponseMode ||= q.image.targets?'shared':'markers';
        const answers=q.pictureAnswers || markers.map((_,i)=>i===0?q.answer || '':'');
        q.image.markers=[...markers,{x:0.2+0.15*(markers.length%5),y:0.25+0.15*Math.floor(markers.length/5)}];
        q.pictureAnswers=[...answers,markers.length?'':q.answer || ''];
        q.image.marker=null;delete q.image.targets;
        return q.image.markers.length-1;
    }
    function removeMarker(q,index){
        if(q.pictureGroup || !q.image?.markers || !Number.isInteger(index) || index<0 || index>=q.image.markers.length)throw Error('Choose a marker in this picture question.');
        q.image.markers.splice(index,1);q.pictureAnswers?.splice(index,1);q.pictureAlternateAnswers?.splice(index,1);
        if(q.markerIndex===index)delete q.markerIndex;else if(q.markerIndex>index)q.markerIndex--;
        if(!q.image.markers.length){delete q.image.markers;delete q.pictureAnswers;delete q.pictureAlternateAnswers;q.image.marker=null;}
    }
    function setMarker(questions,q,marker,index=q.markerIndex ?? 0){
        if(q.image.targets){q.image.targets[index]={...q.image.targets[index],...structuredClone(marker)};q.image.marker=q.image.targets[0];return;}
        if(!q.image.markers){q.image.marker={...q.image.marker,...marker};return;}
        for(const item of group(questions,q))item.image.markers[index]={...item.image.markers[index],...structuredClone(marker)};
    }
    function removeQuestion(questions,q){
        const members=group(questions,q);
        if(q.image?.markers && q.pictureGroup){
            for(const item of members){if(item===q)continue;item.image.markers.splice(q.markerIndex,1);if(item.markerIndex>q.markerIndex)item.markerIndex--;}
        }
        questions.splice(questions.indexOf(q),1);
    }
    function copyQuestion(q){
        const copy=structuredClone(q);
        // A duplicated question is independent of the original picture group.
        if(copy.image?.markers && copy.pictureGroup){copy.image.marker=copy.image.markers[copy.markerIndex];delete copy.image.markers;delete copy.markerIndex;delete copy.pictureGroup;}
        return copy;
    }
    function replaceImage(questions,q,image){
        const members=group(questions,q);
        if(uniqueSize(questions.map(item=>members.includes(item)?image.src:item.image?.src))>2500000)throw Error('Use smaller pictures or split this quiz into two quizzes.');
        for(const item of members)item.image={...structuredClone(image),...(q.image?.markers?{markers:structuredClone(q.image.markers)}:{})};
    }

    async function read(file) {
        if (!file || !['image/jpeg','image/png','image/webp'].includes(file.type)) throw Error('Choose a JPG, PNG, or WebP picture.');
        if(file.size>15*1024*1024)throw Error('Choose a picture smaller than 15 MB.');
        const url=URL.createObjectURL(file);
        try {
            const img=new Image();img.src=url;await img.decode();
            const scale=Math.min(1,1200/Math.max(img.naturalWidth,img.naturalHeight));
            const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
            const context=canvas.getContext('2d');context.fillStyle='white';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(img,0,0,canvas.width,canvas.height);
            let src=canvas.toDataURL('image/jpeg',0.85);
            for(const quality of [0.7,0.5,0.35]){if(src.length<=250000)break;src=canvas.toDataURL('image/jpeg',quality);}
            if(src.length>250000)throw Error('This picture is too detailed. Crop it or choose a smaller picture.');
            return {src,alt:'',marker:null};
        } finally {URL.revokeObjectURL(url);}
    }
    // Only the image bytes are shared. Each use keeps its own caption and targets.
    function mapSources(value, transform) {
        if (!value || typeof value !== 'object') return value;
        const result = {...value};
        for (const [key, field] of [['questions','image'], ['rows','picture']]) {
            if (!Array.isArray(value[key])) continue;
            result[key] = value[key].map(item => {
                const image = item?.[field];
                if (!image || image.src == null) return item;
                return {...item, [field]:{...image, src:transform(image.src)}};
            });
        }
        if (Array.isArray(value.vocabulary?.rows)) result.vocabulary = {...value.vocabulary, rows:mapSources({rows:value.vocabulary.rows},transform).rows};
        return result;
    }
    function pack(value, force=false) {
        if (!value || value.picturePool) return value;
        const indices = new Map(), pool = [];
        let reused = false;
        const copy = mapSources(value, src => {
            if (typeof src !== 'string') return src;
            if (indices.has(src)) reused = true;
            else {indices.set(src,pool.length);pool.push(src);}
            return indices.get(src);
        });
        return reused || (force && pool.length) ? {...copy, picturePool:pool} : value;
    }
    function unpack(value) {
        if (!value?.picturePool) return value;
        const {picturePool,...rest} = value;
        function invalid(){throw Object.assign(Error('Invalid quiz picture reference.'),{status:400});}
        if (!Array.isArray(picturePool) || picturePool.length > 150) invalid();
        return mapSources(rest, index => {
            if (!Number.isInteger(index) || index < 0 || typeof picturePool[index] !== 'string') invalid();
            return picturePool[index];
        });
    }
    function uniqueSize(sources) {
        let size=0;
        for (const src of new Set(sources)) size+=src?.length || 0;
        return size;
    }
    async function resize(src, edge, quality) {
        const image=new Image();
        image.src=src;
        await image.decode();
        const scale=Math.min(1,edge/Math.max(image.naturalWidth,image.naturalHeight));
        const canvas=document.createElement('canvas');
        canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
        canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
        try {
            const ctx=canvas.getContext('2d');
            ctx.drawImage(image,0,0,canvas.width,canvas.height);
            // WebP keeps transparency for diagrams. Flatten onto white for JPEG fallback.
            const webp=canvas.toDataURL('image/webp',quality);
            if(webp.startsWith('data:image/webp;base64,'))return webp;
            ctx.globalCompositeOperation='destination-over';
            ctx.fillStyle='white';
            ctx.fillRect(0,0,canvas.width,canvas.height);
            return canvas.toDataURL('image/jpeg',quality);
        } finally {canvas.width=canvas.height=0;}
    }
    async function optimizeImport(rows, quiz, encode=resize) {
        const existing=new Set();
        for(const q of quiz.questions || [])if(q.image?.src)existing.add(q.image.src);
        for(const r of quiz.vocabulary?.rows || [])if(r.picture?.src)existing.add(r.picture.src);
        const incoming=new Map();
        for(const row of rows){
            const src=row.picture?.src;
            if(src && !existing.has(src))incoming.set(src,src);
        }
        const fits=()=>uniqueSize([...existing,...incoming.values()])<=2500000;
        if(!incoming.size || fits())return rows;
        // Start each attempt from the original, never a previously compressed copy.
        for(const [edge,quality] of [[2400,.93],[2000,.88],[1600,.83],[1200,.77],[960,.72],[800,.66],[640,.6]]){
            for(const [original,current] of [...incoming].sort((a,b)=>b[1].length-a[1].length)){
                if(fits())break;
                if(current.length<4096)continue;
                try {
                    const smaller=await encode(original,edge,quality);
                    if(smaller.length<current.length && /^data:image\/(webp|jpeg);base64,./.test(smaller))incoming.set(original,smaller);
                } catch { /* Try the other images before giving up on this import. */ }
            }
            if(fits())return mapSources({rows},src=>incoming.get(src) || src).rows;
        }
        throw Error('These pictures still exceed the quiz limit after compression. Select fewer sets or start a new quiz. Your draft is unchanged.');
    }
    return {pack,unpack,uniqueSize,optimizeImport,render,read,group,markerLocations,addTarget,removeTarget,addMarker,addQuestionMarker,removeMarker,setMarker,removeQuestion,copyQuestion,replaceImage};
})();

if(typeof module!=='undefined')module.exports=QuizPicture;
