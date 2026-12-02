/* Fully buffer story audio, then render speed variants with Signalsmith Stretch.
   Native audio controls play the prepared file at 1x: no second time-stretch. */
(function(root) {
    'use strict';
    const speeds = [0.5,0.6,0.7,0.75,0.8,0.9,1,1.1,1.2,1.25,1.3,1.4,1.5,1.6,1.7,1.75,1.8,1.9,2];
    function wav(buffer) {
        const channels = buffer.numberOfChannels, frames = buffer.length;
        const bytes = new ArrayBuffer(44 + frames * channels * 2), view = new DataView(bytes);
        for (const [at,text] of [[0,'RIFF'],[8,'WAVE'],[12,'fmt '],[36,'data']]) {
            for (let i=0;i<text.length;i++) view.setUint8(at+i,text.charCodeAt(i));
        }
        view.setUint32(4,bytes.byteLength-8,true); view.setUint32(16,16,true);
        view.setUint16(20,1,true); view.setUint16(22,channels,true);
        view.setUint32(24,buffer.sampleRate,true); view.setUint32(28,buffer.sampleRate*channels*2,true);
        view.setUint16(32,channels*2,true); view.setUint16(34,16,true); view.setUint32(40,bytes.byteLength-44,true);
        const data = Array.from({length:channels},(_,c)=>buffer.getChannelData(c));
        for (let i=0;i<frames;i++) for (let c=0;c<channels;c++) {
            const value = Math.max(-1,Math.min(1,data[c][i]));
            view.setInt16(44+(i*channels+c)*2,Math.round(value*(value<0?32768:32767)),true);
        }
        return new Blob([bytes],{type:'audio/wav'});
    }
    async function stretch(buffer, rate) {
        const context = new OfflineAudioContext(buffer.numberOfChannels,Math.ceil(buffer.length/rate),buffer.sampleRate);
        let node;
        try {
            node = await SignalsmithStretch(context,{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[buffer.numberOfChannels]});
            // Use the full-quality preset, leaving pitch and formants unchanged.
            await node.configure({preset:'default'});
            await node.addBuffers(Array.from({length:buffer.numberOfChannels},(_,c)=>buffer.getChannelData(c)));
            await node.schedule({active:true,input:0,output:0,rate,semitones:0,formantSemitones:0});
            node.connect(context.destination);
            return await context.startRendering();
        } finally {
            node?.disconnect();
            node?.port.close();
        }
    }
    function bind(player, select) {
        select.replaceChildren(...speeds.map(rate => {
            const option = document.createElement('option'); option.value = String(rate);
            option.textContent = `${rate}×${rate===1?' (normal)':''}`; option.selected = rate===1;
            return option;
        }));
        const message = document.createElement('p'); message.className = 'playback-preparation-status';
        message.setAttribute('role','status'); message.setAttribute('aria-live','polite');
        const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = 'Retry playback preparation'; retry.hidden = true;
        select.parentNode.append(message,retry);
        let source = null, controller = null, generation = 0, revision = 0, preparing = false;
        let originalUrl = null, renderedUrl = null, activeRate = 1, position = 0, resume = false;
        // Serialize renders so rapid selections do not allocate a full recording for each speed.
        let queue = Promise.resolve();
        function nativeRate() {
            player.preservesPitch = true;
            if ('webkitPreservesPitch' in player) player.webkitPreservesPitch = true;
            if ('mozPreservesPitch' in player) player.mozPreservesPitch = true;
            if (player.defaultPlaybackRate !== 1) player.defaultPlaybackRate = 1;
            if (player.playbackRate !== 1) player.playbackRate = 1;
        }
        player.addEventListener('ratechange',nativeRate);
        player.addEventListener('play',()=>{if(preparing)player.pause();else nativeRate();});
        function reset() {
            generation++; revision++; controller?.abort(); controller = null;
            source = null; preparing = false; resume = false; position = 0; activeRate = 1; select.value = '1';
            player.pause(); player.removeAttribute('src'); player.load(); player.controls = true;
            player.removeAttribute('aria-busy'); delete player.dataset.preparedSpeed;
            for (const url of [originalUrl,renderedUrl]) if(url)URL.revokeObjectURL(url);
            originalUrl = renderedUrl = null; message.textContent = ''; retry.hidden = true;
        }
        function install(url, rate, signal) {
            return new Promise((resolve,reject)=>{
                const cleanup=()=>{player.removeEventListener('loadedmetadata',ready);player.removeEventListener('error',error);signal.removeEventListener('abort',cancel);};
                const ready=()=>{cleanup();nativeRate();player.currentTime=Math.min(position/rate,Math.max(0,player.duration-0.01));resolve();};
                const error=()=>{cleanup();reject(Error('The prepared recording could not be played. Please retry.'));};
                const cancel=()=>{cleanup();reject(signal.reason);};
                if(signal.aborted)return reject(signal.reason);
                player.addEventListener('loadedmetadata',ready,{once:true});player.addEventListener('error',error,{once:true});signal.addEventListener('abort',cancel,{once:true});
                player.src=url;player.load();
            });
        }
        function prepare() {
            if (!source) return Promise.resolve();
            const current = ++revision, session = generation, rate = Number(select.value), input = source;
            const signal = controller.signal;
            if (!preparing) {position=player.currentTime*activeRate;resume=!player.paused&&!player.ended;}
            preparing=true;player.pause();player.controls=false;player.setAttribute('aria-busy','true');retry.hidden=true;
            message.textContent=rate===1?'Preparing recording…':`Preparing ${rate}× playback…`;
            const isCurrent=()=>session===generation&&current===revision&&!signal.aborted;
            const task=queue.catch(()=>{}).then(async()=>{
                if(!isCurrent())return;
                let newUrl=null;
                try {
                    if(rate!==1) {
                        const result=await stretch(input,rate);
                        if(!isCurrent())return;
                        newUrl=URL.createObjectURL(wav(result));
                    }
                    await install(newUrl||originalUrl,rate,signal);
                    if(!isCurrent()){if(newUrl)URL.revokeObjectURL(newUrl);return;}
                    if(renderedUrl)URL.revokeObjectURL(renderedUrl);
                    renderedUrl=newUrl;activeRate=rate;preparing=false;player.controls=true;
                    player.removeAttribute('aria-busy');player.dataset.preparedSpeed=String(rate);
                    message.textContent=`Ready at ${rate}×. Voice pitch preserved.`;
                    if(resume)await player.play().catch(()=>{message.textContent+= ' Press Play to continue.';});
                } catch(error) {
                    if(newUrl)URL.revokeObjectURL(newUrl);
                    if(!isCurrent())return;
                    if(player.src===newUrl && (renderedUrl||originalUrl)) {
                        await install(renderedUrl||originalUrl,activeRate,signal).catch(()=>{});
                    }
                    preparing=false;player.controls=true;player.removeAttribute('aria-busy');retry.hidden=false;
                    // Keep the last successfully prepared version available on processing errors.
                    message.textContent='Could not prepare this speed. Retry, or choose normal speed.';
                    throw error;
                }
            });
            queue=task;
            return task;
        }
        async function load(url,{signal}={}) {
            reset();
            const session=generation;
            const loadController=new AbortController();
            controller=loadController;
            const cancel=()=>loadController.abort(signal.reason);
            signal?.addEventListener('abort',cancel,{once:true});
            if(signal?.aborted)cancel();
            const requestSignal=AbortSignal.any([controller.signal,AbortSignal.timeout(120000)]);
            player.controls=false;player.setAttribute('aria-busy','true');message.textContent='Loading full recording…';
            try {
                const response=await fetch(url,{signal:requestSignal});
                if(!response.ok)throw Error('The recording could not be downloaded. Please retry.');
                const bytes=await response.arrayBuffer();requestSignal.throwIfAborted();
                // Speech recordings are at most 24 kHz; decode once at that rate.
                const decoder=new OfflineAudioContext(1,1,24000);
                const decoded=await decoder.decodeAudioData(bytes.slice(0));requestSignal.throwIfAborted();
                if(session!==generation)return;
                source=decoded;
                originalUrl=URL.createObjectURL(new Blob([bytes],{type:response.headers.get('content-type')||'audio/mpeg'}));
                await prepare();
                requestSignal.throwIfAborted();
            } finally {
                signal?.removeEventListener('abort',cancel);
            }
        }
        select.addEventListener('change',()=>{prepare().catch(()=>{});});
        retry.addEventListener('click',()=>{prepare().catch(()=>{});});
        window.addEventListener('pagehide',event=>{if(!event.persisted)reset();});
        nativeRate();
        return {load,reset};
    }
    root.ReaderBufferedPlayback={bind,stretch,wav};
})(globalThis);
