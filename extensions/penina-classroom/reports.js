'use strict';
(function(root){
    const headings=['Student','School email','Base points earned','Base points possible','Extra-credit points','Final points earned','Final points possible','Status'];
    const status={graded:'Graded',pending:'Awaiting correction','multiple-attempts':'Multiple attempts — review in Penina',missing:'No recorded submission',ungraded:'No grade quiz'};
    function build(roster,assignments){
        const people=new Map(roster.map(s=>[s.email.toLowerCase(),{email:s.email.toLowerCase(),name:s.name || ''}]));
        for(const a of assignments)for(const s of a.students){
            const email=s.email.toLowerCase(),person=people.get(email);
            if(!person || !person.name)people.set(email,{email,name:s.name || ''});
        }
        const sorted=[...people.values()].sort((a,b)=>(a.name || a.email).localeCompare(b.name || b.email) || a.email.localeCompare(b.email));
        return assignments.map(a=>{
            const grades=new Map();
            for(const s of a.students){const email=s.email.toLowerCase();grades.set(email,grades.has(email)?{status:'multiple-attempts'}:s);}
            return {...a,rows:sorted.map(person=>{
                const s=a.gradingMode==='ungraded'?{status:'ungraded'}:grades.get(person.email) || {status:'missing'};
                const graded=s.status==='graded' && [s.base,s.extra,s.total,s.max].every(Number.isFinite);
                return [person.name,person.email,...(graded?[s.base,s.max,s.extra,s.total,s.max]:['','','','','']),status[s.status] || 'Review in Penina'];
            })};
        });
    }
    // Match Penina's existing CSV formula protection and preserve Hebrew in Excel.
    function csv(reports,course,generatedAt){
        const cell=value=>{let s=String(value ?? '');if(/^[\s]*[=+\-@]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
        const rows=[['Class','Classroom course ID','Quiz','Classroom assignment ID',...headings,'Source','Generated at']];
        for(const a of reports)for(const row of a.rows)rows.push([a.className || '',course,a.title,a.courseWorkId,...row,'Penina (not verified against Classroom)',generatedAt]);
        return '\uFEFF'+rows.map(row=>row.map(cell).join(',')).join('\r\n');
    }
    const api={headings,build,csv};root.PeninaReports=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);
