'use strict';
(()=>{
    const M=PeninaMatching;
    let state=null,identity='',busy=false,revision=0,scores=new Map(),students=new Map(),loadedAt=0,panel;
    function teacherEmail(){
        const labels=[...document.querySelectorAll('[aria-label]')].map(e=>e.getAttribute('aria-label'));
        const label=labels.find(s=>s.startsWith('Google Account:'));
        return label?.match(/\(([^()\s]+@[^()\s]+)\)/)?.[1]?.toLowerCase() || '';
    }
    function removeLabel(note){
        if(!note)return;
        note.parentElement?.classList.remove('penina-grade-host','penina-grade-static');note.remove();
    }
    function removeLabels(){document.querySelectorAll('.penina-grade-detail').forEach(removeLabel);}
    function gradeHost(cell){
        // Classroom can draw the border on an inner wrapper, rather than the td.
        // Anchor inside that wrapper so its fixed height does not push the note out.
        const grade=[...cell.querySelectorAll('[aria-label]')].find(e=>/^(?:\d+(?:\.\d+)? out of |\d+(?:\.\d+)? Edit grade for )/.test(e.getAttribute('aria-label')));
        for(let host=grade;host && host!==cell;host=host.parentElement){
            if(host.matches('button,input,[role="button"],[contenteditable="true"]'))continue;
            if(parseFloat(getComputedStyle(host).borderBottomWidth)>0)return host;
        }
        return cell;
    }
    function message(text){const p=panel?.querySelector('[role="status"]');if(p)p.textContent=text;}
    function button(text,fn){const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=fn;return b;}
    async function send(data){const response=await chrome.runtime.sendMessage({...data,course:state.course,email:identity});if(response?.error)throw Error(response.error);return response;}
    function rosterURL(){return location.origin+state.prefix+'/r/'+state.encoded+'/sort-name';}
    function gradesURL(){return location.origin+state.prefix+'/c/'+state.encoded+'/gb/sort-name/default';}
    function makePanel(){
        panel?.remove();panel=document.createElement('section');panel.id='penina-grade-panel';panel.setAttribute('aria-label','Penina grade breakdown');
        const title=document.createElement('strong');title.textContent='Penina grade breakdown';panel.append(title);
        const status=document.createElement('p');status.setAttribute('role','status');status.textContent=state.page==='people'?'Link student emails before loading grades.':'Link students once for this class, then load grades. Relink after roster or email changes.';panel.append(status);
        if(state.page==='people'){
            panel.append(button('Link student emails',linkStudents));const a=document.createElement('a');a.href=gradesURL();a.textContent='Back to Grades';panel.append(a);
        }else{
            panel.append(button('Load / refresh breakdown',load));const a=document.createElement('a');a.href=rosterURL();a.textContent='Link students in People';panel.append(a);
            const exports=document.createElement('div');exports.append(button('Print grades',()=>exportGrades('print')),button('Download grades',()=>exportGrades('csv')));panel.append(exports);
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
                const name=(menuButton.getAttribute('aria-label') || '').replace(/^Options for student\s*/, '').trim();
                linked.push({id,email:email.toLowerCase(),name});message('Linked '+linked.length+' of '+rows.length+' students…');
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
    function closeReport(){document.getElementById('penina-grade-report')?.remove();document.body.classList.remove('penina-printing');}
    function showReport(reports,course,generatedAt){
        closeReport();
        const root=document.createElement('section');root.id='penina-grade-report';root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label','Printable Penina grades');
        const controls=document.createElement('div');controls.className='penina-report-controls';
        controls.append(button('Print / Save PDF',()=>{document.body.classList.add('penina-printing');try{window.print();}finally{document.body.classList.remove('penina-printing');}}),button('Close report',closeReport));root.append(controls);
        const heading=document.createElement('h1');heading.textContent='Penina class grades';root.append(heading);
        const intro=document.createElement('p');intro.textContent='Classroom course '+course+' · '+reports.length+' linked quizzes · '+new Date(generatedAt).toLocaleString()+'. Penina scores; not verified against Classroom. Includes linked students and recorded submissions. Relink students in People after roster changes.';root.append(intro);
        const grid=PeninaReports.matrix(reports);
        const classTitle=document.createElement('h2');classTitle.textContent=reports.find(report=>report.className)?.className || 'Class grades';root.append(classTitle);
        function gradeTable(start,end){
            const table=document.createElement('table'),head=document.createElement('thead'),header=document.createElement('tr');
            for(const text of ['Student',...grid.titles.slice(start,end)]){const th=document.createElement('th');th.scope='col';th.textContent=text;header.append(th);}head.append(header);table.append(head);
            const body=document.createElement('tbody');
            for(const row of grid.rows){
                const tr=document.createElement('tr'),name=document.createElement('th');name.scope='row';name.textContent=(row.name?row.name+'\n':'')+row.email;tr.append(name);
                for(const value of row.grades.slice(start,end)){const td=document.createElement('td');td.textContent=value;tr.append(td);}body.append(tr);
            }
            table.append(body);return table;
        }
        const full=gradeTable(0,grid.titles.length);full.className='penina-report-matrix';full.style.minWidth=(200+grid.titles.length*150)+'px';root.append(full);
        // Keep paper columns readable; repeat student names for the next set of quizzes.
        for(let start=0;start<grid.titles.length;start+=5){
            const section=document.createElement('section');section.className='penina-report-print-group';
            if(grid.titles.length>5){const label=document.createElement('h2');label.textContent='Quizzes '+(start+1)+'–'+Math.min(start+5,grid.titles.length)+' of '+grid.titles.length;section.append(label);}
            section.append(gradeTable(start,start+5));root.append(section);
        }
        root.addEventListener('keydown',event=>{if(event.key==='Escape')closeReport();});
        document.body.append(root);controls.querySelector('button').focus();
    }
    async function exportGrades(format){
        if(busy)return;busy=true;closeReport();const token=revision,course=state.course,email=identity;
        const current=()=>token===revision && M.context(location.href)?.course===course && teacherEmail()===email;
        try{
            message('Loading all linked quizzes for the class…');
            const roster=await send({type:'roster'});if(!current())return;
            if(!roster.students.length)throw Error('Open People and click “Link student emails”, then retry the report.');
            const assignments=(await send({type:'read',action:'extension-assignments'})).data.assignments;if(!current())return;
            if(!assignments.length)throw Error('No linked Penina quizzes found for this class.');
            const ids=new Set(),reports=[];
            for(const a of assignments){
                if(ids.has(a.courseWorkId))throw Error('Duplicate linked assignment found. Review the class links in Penina before exporting.');
                ids.add(a.courseWorkId);message('Loading quiz '+(reports.length+1)+' of '+assignments.length+' for the report…');
                const data=(await send({type:'read',action:'extension-grades',classId:a.classId})).data;if(!current())return;
                if(data.courseWorkId!==a.courseWorkId)throw Error('Assignment changed while loading. Retry the report.');
                const visible=[...document.querySelectorAll('[role="grid"] th a[href]')].find(link=>M.linkId(link.href,'a',course)===a.courseWorkId);
                reports.push({...data,title:data.title || visible?.textContent.trim() || 'Assignment '+a.courseWorkId});
            }
            const generatedAt=new Date().toISOString(),prepared=PeninaReports.build(roster.students,reports);
            if(format==='print')showReport(prepared,course,generatedAt);
            else{
                const url=URL.createObjectURL(new Blob([PeninaReports.csv(prepared,course,generatedAt)],{type:'text/csv;charset=utf-8'}));
                const a=document.createElement('a');a.href=url;a.download='Penina-class-'+course+'-grades.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
            }
            message((format==='print'?'Print preview ready':'CSV downloaded')+' — '+reports.length+' linked quizzes. Scores are from Penina.');
        }catch(e){if(current())message('Report not created: '+e.message+' No partial report was exported.');}finally{busy=false;}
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
                    if(!text){removeLabel(note);continue;}
                    const host=gradeHost(cell);
                    if(note && note.parentElement!==host){removeLabel(note);note=null;}
                    if(!note){
                        const isStatic=getComputedStyle(host).position==='static';
                        host.classList.add('penina-grade-host');
                        if(isStatic)host.classList.add('penina-grade-static');
                        note=document.createElement('span');note.className='penina-grade-detail';host.append(note);
                    }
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
        if(changed){revision++;closeReport();state=next;identity=email;scores.clear();students.clear();loadedAt=0;removeLabels();panel?.remove();panel=null;
            if(state?.page && identity)makePanel();
        }
        if(state?.page==='grades')render();
    }
    chrome.runtime.onMessage.addListener(m=>{if(m.type==='clear'){revision++;closeReport();scores.clear();students.clear();removeLabels();loadedAt=0;message('Cleared saved student links and scores.');}});
    // Poll handles Classroom SPA navigation, sorting and recycled rows without
    // observing our own DOM writes or changing Classroom inputs/events.
    setInterval(tick,1000);tick();
})();
