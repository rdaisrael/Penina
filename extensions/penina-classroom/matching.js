'use strict';
(function(root){
    const decode=value=>{try{const id=atob(value);return /^\d+$/.test(id)?id:null;}catch{return null;}};
    function context(url){
        const u=new URL(url),match=u.pathname.match(/^(\/u\/\d+)?\/(c|r)\/([^/]+)(.*)$/);
        if(u.origin!=='https://classroom.google.com' || !match)return null;
        const course=decode(match[3]);if(!course)return null;
        return {course,prefix:match[1] || '',encoded:match[3],page:match[2]==='r'?'people':match[4].startsWith('/gb/')?'grades':null};
    }
    function linkId(href,kind,course){
        try{const u=new URL(href,'https://classroom.google.com');if(u.origin!=='https://classroom.google.com')return null;
            const m=u.pathname.match(/\/c\/([^/]+)\/(a|sp)\/([^/]+)\//);
            return m && m[2]===kind && decode(m[1])===course?decode(m[3]):null;
        }catch{return null;}
    }
    function label(score,cellText){
        if(score.status==='pending')return 'Penina: awaiting correction';
        if(score.status==='multiple-attempts')return 'Penina: multiple attempts — review in Penina';
        if(score.status!=='graded' || ![score.base,score.extra,score.total,score.max].every(Number.isFinite))return null;
        const m=cellText.match(/(?:^|\s)(\d+(?:\.\d+)?)\s+out of\s+(\d+(?:\.\d+)?)/);
        if(!m)return 'Penina: '+score.total+'/'+score.max+' · Classroom grade not verified';
        if(Math.abs(Number(m[1])-score.total)>0.011 || Math.abs(Number(m[2])-score.max)>0.011)return 'Penina: '+score.total+'/'+score.max+' · differs from Classroom';
        return 'Base: '+score.base+'/'+score.max+' · Extra: +'+score.extra;
    }
    const api={context,linkId,label};root.PeninaMatching=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);
