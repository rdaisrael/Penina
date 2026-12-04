'use strict';
(function(root){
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
    function breakdown(row){
        return row && row[2]!==''?`Base: ${row[2]}/${row[3]}\nExtra: +${row[4]}\nFinal: ${row[5]}/${row[6]}`:row?.[7] || status.missing;
    }
    function matrix(reports){
        const people=new Map();
        for(const report of reports)for(const row of report.rows)if(!people.has(row[1]))people.set(row[1],{name:row[0],email:row[1]});
        const quizzes=reports.map(report=>new Map(report.rows.map(row=>[row[1],row])));
        return {titles:reports.map(report=>report.title),rows:[...people.values()].map(person=>({...person,grades:quizzes.map(quiz=>breakdown(quiz.get(person.email)))}))};
    }
    // Match Penina's existing CSV formula protection and preserve Hebrew in Excel.
    function csv(reports,course,generatedAt){
        const cell=value=>{let s=String(value ?? '');if(/^[\s]*[=+\-@]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
        const grid=matrix(reports),className=reports.find(report=>report.className)?.className || '';
        const rows=[['Student',...grid.titles,'School email','Class','Classroom course ID','Source','Generated at']];
        for(const row of grid.rows)rows.push([row.name,...row.grades,row.email,className,course,'Penina (not verified against Classroom)',generatedAt]);
        return '\uFEFF'+rows.map(row=>row.map(cell).join(',')).join('\r\n');
    }
    const api={build,matrix,csv};root.PeninaReports=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);
