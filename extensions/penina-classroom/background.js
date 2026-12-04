'use strict';
const validId=s=>typeof s==='string' && /^\d+$/.test(s);
const key=(email,course)=>'roster:'+email.toLowerCase()+':'+course;
async function handle(m,sender){
    if(sender.id!==chrome.runtime.id)throw Error('Unknown extension.');
    const popup=sender.url===chrome.runtime.getURL('popup.html');
    if(popup){
        if(m.type==='clear'){await chrome.storage.local.clear();await chrome.storage.session.clear();const tabs=await chrome.tabs.query({url:'https://classroom.google.com/*'});for(const t of tabs)chrome.tabs.sendMessage(t.id,{type:'clear'}).catch(()=>{});return {ok:true};}
        if(m.type==='open-penina'){await chrome.tabs.create({url:'https://www.penina-hebrew.org/Penina-Quizzes/teacher/'});return {ok:true};}
        throw Error('Unknown action.');
    }
    if(!sender.tab || new URL(sender.url).origin!=='https://classroom.google.com')throw Error('Open Classroom.');
    if(!validId(m.course) || typeof m.email!=='string' || !/^[^\s@]+@[^\s@]+$/.test(m.email))throw Error('Could not identify the class and teacher account.');
    if(m.type==='save-roster'){
        if(!Array.isArray(m.students) || m.students.length>1000)throw Error('Invalid roster.');
        const ids=new Set(),emails=new Set();
        for(const s of m.students){if(!validId(s.id) || typeof s.email!=='string' || !/^[^\s@]+@[^\s@]+$/.test(s.email) || ids.has(s.id) || emails.has(s.email.toLowerCase()))throw Error('Ambiguous student identities.');ids.add(s.id);emails.add(s.email.toLowerCase());}
        await chrome.storage.local.set({[key(m.email,m.course)]:{at:Date.now(),students:m.students}});return {ok:true};
    }
    if(m.type==='roster'){
        const r=(await chrome.storage.local.get(key(m.email,m.course)))[key(m.email,m.course)];return {students:r?r.students:[]};
    }
    if(m.type==='read'){
        if(!['extension-assignments','extension-grades'].includes(m.action))throw Error('Unknown read.');
        const tabs=await chrome.tabs.query({url:'https://www.penina-hebrew.org/*'});
        if(!tabs.length)throw Error('Open Penina and sign in with the same Google teacher account, then retry.');
        // Use one tab only: never duplicate potentially slow report reads across tabs.
        const result=await chrome.tabs.sendMessage(tabs[0].id,{type:'penina-read',body:{action:m.action,courseId:m.course,classId:m.classId}}).catch(()=>{throw Error('Reload your Penina tab, then retry.');});
        if(result?.error)throw Error(result.error);
        if(result?.data?.email?.toLowerCase()!==m.email.toLowerCase())throw Error('Classroom and Penina must use the same teacher account.');
        return result;
    }
    throw Error('Unknown action.');
}
chrome.runtime.onMessage.addListener((m,sender,reply)=>{handle(m,sender).then(reply,e=>reply({error:e.message}));return true;});
