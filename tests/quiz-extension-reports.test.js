const test=require('node:test'),assert=require('node:assert/strict');
const R=require('../extensions/penina-classroom/reports');
test('reports include offscreen quizzes, roster absences, pending and ambiguous grades without inventing scores',()=>{
 const roster=[{email:'a@school.test',name:'אברהם'},{email:'b@school.test',name:'Bob'}];
 const reports=R.build(roster,[{title:'Quiz one',courseWorkId:'1',students:[{email:'a@school.test',status:'graded',base:20,extra:2,total:22,max:19},{email:'c@school.test',name:'Carol',status:'pending'}]},{title:'Offscreen quiz',courseWorkId:'2',students:[{email:'a@school.test',status:'multiple-attempts'}]},{title:'Ungraded',gradingMode:'ungraded',students:[]}]);
 const a=reports[0].rows.find(row=>row[1]==='a@school.test');assert.deepEqual(a.slice(2),[20,19,2,22,19,'Graded']);
 assert.equal(reports[0].rows.length,3);
 assert.deepEqual(reports[0].rows.find(row=>row[1]==='b@school.test').slice(2),['','','','','','No recorded submission']);
 assert.equal(reports[0].rows.find(row=>row[1]==='c@school.test')[7],'Awaiting correction');
 assert.equal(reports[1].rows.find(row=>row[1]==='a@school.test')[7],'Multiple attempts — review in Penina');
 assert(reports[2].rows.every(row=>row[7]==='No grade quiz' && row[2]===''));
});
test('CSV preserves denominator and protects formula cells, quotes, commas, Hebrew and newlines',()=>{
 const reports=R.build([{email:'a@school.test',name:'=SUM(1,2)'}],[{className:'Class',title:'Quiz "א"\nLine 2',courseWorkId:'123',students:[{email:'a@school.test',status:'graded',base:0,extra:0,total:0,max:19}]}]);
 const csv=R.csv(reports,'456','2026-12-03T00:00:00Z');
 assert(csv.startsWith('\uFEFF'));assert(csv.includes('"\'=SUM(1,2)"'));assert(csv.includes('"Quiz ""א""\nLine 2"'));
 assert(csv.includes('"0","19","0","0","19","Graded"'));assert(csv.includes('not verified against Classroom'));
});
test('duplicate student records are shown for review, never silently overwritten',()=>{
 const reports=R.build([],[{students:[{email:'a@school.test',status:'graded',base:1,extra:0,total:1,max:2},{email:'A@school.test',status:'graded',base:2,extra:0,total:2,max:2}]}]);
 assert.equal(reports[0].rows[0][7],'Multiple attempts — review in Penina');assert.equal(reports[0].rows[0][2],'');
});
