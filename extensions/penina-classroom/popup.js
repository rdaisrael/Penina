'use strict';
for(const [id,type] of [['open','open-penina'],['clear','clear']])document.getElementById(id).onclick=async()=>{try{const r=await chrome.runtime.sendMessage({type});document.getElementById('status').textContent=r.error || (id==='clear'?'Cleared.':'Opened Penina.');}catch(e){document.getElementById('status').textContent=e.message;}};
