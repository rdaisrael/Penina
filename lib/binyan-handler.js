const {generateOpenAIText}=require('./openai-text');
const {generateWorksheet}=require('./binyan-worksheet');
const {createReaderResponse}=require('./reader-stream');
const {validateRequest}=require('../PeninaPlus-Binyan-Builder/core');
module.exports=async function(req,res) {
    res.setHeader('Cache-Control','no-store');
    if(req.method!=='POST')return res.status(405).json({error:'Method Not Allowed'});
    let input;
    try {input=validateRequest(req.body);}catch(error){return res.status(400).json({error:error.message});}
    const started=Date.now();
    const output=createReaderResponse(req,res);
    try {
        output.progress('generation');
        return output.send(200,await generateWorksheet(input,(prompt,options)=>generateOpenAIText(prompt,{...options,signal:output.signal}),undefined,{
        onGeneration:attempt=>console.info('Binyan worksheet generation',attempt)
    }));}
    catch(error){
        // Vercel attaches the request ID. Record the failure category without
        // logging vocabulary, generated text, provider responses or credentials.
        const stage=error.worksheetStage || 'internal';
        const code=/^(DICTA|OPENAI)_[A-Z_]+$/.test(error.code || '')?error.code:'WORKSHEET_FAILED';
        console.error('Binyan worksheet failed',{stage,code,durationMs:Date.now()-started});
        // A rejected worksheet is an application error, not a bad gateway.
        // Returning 502 let the proxy replace the useful JSON with an HTML page.
        return output.send([422,503].includes(error.status)?error.status:500,{error:error.message});
    } finally {output.dispose();}
};
