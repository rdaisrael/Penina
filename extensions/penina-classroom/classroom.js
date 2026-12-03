'use strict';
(()=>{
    const M=PeninaMatching;
    let state=null,identity='',busy=false,revision=0,scores=new Map(),students=new Map(),loadedAt=0,panel;
    function teacherEmail(){
        const labels=[...document.querySelectorAll('[aria-label]')].map(e=>e.getAttribute('aria-label'));
        const label=labels.find(s=>s.startsWith('Google Account:'));
        return label?.match(/\(([^()\s]+@[^()\s]+)\)/)?.[1]?.toLowerCase() || '';
    }
    function removeLabels(){document.querySelectorAll('.penina-grade-detail').forEach(e=>e.remove());}
    function message(text){const p=panel?.querySelector('[role="status"]');if(p)p.textContent=text;}
    function button(text,fn){const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=fn;return b;}
    async function send(data){const response=await chrome.runtime.sendMessage({...data,course:state.course,email:identity});if(response?.error)throw Error(response.error);return response;}
    function rosterURL(){return location.origin+state.prefix+'/r/'+state.encoded+'/sort-name';}
    function gradesURL(){return location.origin+state.prefix+'/c/'+state.encoded+'/gb/sort-name/default';}
    function makePanel(){
        panel?.remove();panel=document.createElement('section');panel.id='penina-grade-panel';panel.setAttribute('aria-label','Penina grade breakdown');
        const title=document.createElement('strong');title.textContent='Penina grade breakdown';panel.append(title);
        const status=document.createElement('p');status.setAttribute('role','status');status.textContent=state.page==='people'?'Link student emails before loading grades.':'Link students once per browser session, then load grades.';panel.append(status);
        if(state.page==='people'){
            panel.append(button('Link student emails',linkStudents));const a=document.createElement('a');a.href=gradesURL();a.textContent='Back to Grades';panel.append(a);
        }else{
            panel.append(button('Load / refresh breakdown',load));const a=document.createElement('a');a.href=rosterURL();a.textContent='Link students in People';panel.append(a);
        }
        document.body.append(panel);
    }
    const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    async function linkStudents(){
        if(busy)return;busy=true;const token=revision;
        try{
            const rows=[...document.querySelectorAll('[role="listitem"][data-student-id]')];
            if(!rows.length)throw Error('No student rows found. Open the class People page.');
            const linked=[];
            for(const row of rows){
                if(revision!==token)throw Error('Page changed. Link students again.');
                const id=row.getAttribute('data-student-id'),menuButton=row.querySelector('button[aria-label^="Options for student"], [role="button"][aria-label^="Options for student"]');
                if(!menuButton)throw Error('Classroom student controls changed. No mapping was saved.');
                menuButton.click();
                let email;
                try {
                    for(let n=0;n<20;n++){
                        email=[...row.querySelectorAll('[role="menuitem"]')].map(e=>e.getAttribute('aria-label') || e.textContent).map(s=>s?.match(/^Email ([^\s@,]+@[^\s@,]+)$/)?.[1]).find(Boolean);
                        if(email)break;await pause(50);
                    }
                }finally{menuButton.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true}));}
                if(!email)throw Error('Could not identify every student email. No mapping was saved.');
                linked.push({id,email:email.toLowerCase()});message('Linked '+linked.length+' of '+rows.length+' students…');
            }
            if(revision!==token)throw Error('Page changed. Link students again.');
            await send({type:'save-roster',students:linked});message('Linked '+linked.length+' students. Return to Grades and load the breakdown.');
        }catch(e){message(e.message);}finally{busy=false;}
    }
    async function load(){
        if(busy)return;busy=true;const token=revision;scores.clear();removeLabels();loadedAt=0;
        try{
            message('Loading student links…');
            const roster=await send({type:'roster'});if(revision!==token)return;
            if(!roster.students.length)throw Error('Open People and click “Link student emails”, then return here.');
            students=new Map(roster.students.map(s=>[s.id,s.email.toLowerCase()]));
            const assignments=(await send({type:'read',action:'extension-assignments'})).data.assignments;
            if(revision!==token)return;
            const visible=new Set([...document.querySelectorAll('[role="grid"] th a[href]')].map(a=>M.linkId(a.href,'a',state.course)).filter(Boolean));
            let count=0;const failed=[];
            for(const a of assignments.filter(a=>visible.has(a.courseWorkId))){
                message('Loading Penina assignment '+(++count)+'…');
                try{
                    const data=(await send({type:'read',action:'extension-grades',classId:a.classId})).data;
                    if(revision!==token)return;
                    const map=new Map(),duplicates=new Set();
                    for(const s of data.students){const email=s.email.toLowerCase();if(map.has(email))duplicates.add(email);map.set(email,s);}
                    for(const email of duplicates)map.delete(email);
                    scores.set(data.courseWorkId,map);
                }catch(e){failed.push(e.message);}
                if(revision!==token)return;
            }
            loadedAt=Date.now();render();message(count?('Loaded '+scores.size+' assignments. Refresh after changing grades.'+(failed.length?' '+failed.length+' could not load: '+failed[0]:'')):'No linked Penina assignments found among the loaded columns.');
        }catch(e){if(revision===token)message(e.message);}finally{busy=false;}
    }
    function render(){
        if(!state || state.page!=='grades')return;
        if(loadedAt && Date.now()-loadedAt>300000){scores.clear();removeLabels();loadedAt=0;message('Breakdown expired. Refresh to get current Penina scores.');return;}
        const grids=document.querySelectorAll('[role="grid"]');
        for(const grid of grids){
            const headers=[...grid.querySelectorAll('thead th')];
            // Some Classroom versions omit thead but still use a header row.
            const cols=headers.length?headers:[...grid.querySelectorAll('tr')].find(r=>r.querySelector('th a[href*="/a/"]'))?.querySelectorAll('th');
            if(!cols)continue;
            const assignments=[...cols].map(th=>{const a=th.querySelector('a[href]');return a?M.linkId(a.href,'a',state.course):null;});
            const counts=new Map();assignments.filter(Boolean).forEach(id=>counts.set(id,(counts.get(id)||0)+1));
            const rowCounts=new Map();
            for(const a of grid.querySelectorAll('tr a[href*="/sp/"]')){const id=M.linkId(a.href,'sp',state.course);rowCounts.set(id,(rowCounts.get(id)||0)+1);}
            for(const row of grid.querySelectorAll('tr')){
                const link=row.querySelector('a[href*="/sp/"]');if(!link)continue;
                const studentId=M.linkId(link.href,'sp',state.course),email=students.get(studentId);
                const cells=[...row.children];
                for(let i=0;i<cells.length;i++){
                    const cell=cells[i];let note=cell.querySelector('.penina-grade-detail');
                    const id=assignments[i],score=email && rowCounts.get(studentId)===1 && counts.get(id)===1 && cells.length===assignments.length?scores.get(id)?.get(email):null;
                    const copy=cell.cloneNode(true);copy.querySelectorAll('.penina-grade-detail').forEach(e=>e.remove());
                    const labels=[copy.getAttribute('aria-label') || '',...[...copy.querySelectorAll('[aria-label]')].map(e=>e.getAttribute('aria-label'))];
                    const header=cols[i];
                    const points=header?.querySelector('[id$="-denominator"]');
                    const gradeLabel=M.gradeText(labels,points?.textContent || header?.textContent || '',copy.textContent);
                    const text=score?M.label(score,gradeLabel):null;
                    if(!text){note?.remove();continue;}
                    if(!note){note=document.createElement('span');note.className='penina-grade-detail';cell.append(note);}
                    if(note.textContent!==text)note.textContent=text;
                    const tooltip='From Penina, loaded '+new Date(loadedAt).toLocaleTimeString()+'. Classroom’s numeric grade is unchanged.';
                    if(note.title!==tooltip)note.title=tooltip;
                }
            }
        }
    }
    function tick(){
        const next=M.context(location.href),email=teacherEmail();
        const changed=JSON.stringify(next)!==JSON.stringify(state) || email!==identity;
        if(changed){revision++;state=next;identity=email;scores.clear();students.clear();loadedAt=0;removeLabels();panel?.remove();panel=null;
            if(state?.page && identity)makePanel();
        }
        if(state?.page==='grades')render();
    }
    chrome.runtime.onMessage.addListener(m=>{if(m.type==='clear'){revision++;scores.clear();students.clear();removeLabels();loadedAt=0;message('Cleared saved student links and scores.');}});
    // Poll handles Classroom SPA navigation, sorting and recycled rows without
    // observing our own DOM writes or changing Classroom inputs/events.
    setInterval(tick,1000);tick();
})();
