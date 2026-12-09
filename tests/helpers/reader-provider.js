// Encode existing semantic fixtures using the production draft/batch contracts.
function providerResult(data, options) {
    if(options.textFormat?.name==='reader_halacha_review')return JSON.stringify({approved:true,issues:[]});
    if(options.textFormat?.name==='reader_draft')return JSON.stringify({text:data.text});
    if(options.textFormat?.name!=='reader_word_batch')return JSON.stringify(data);
    const keys=options.textFormat.schema.properties.words.required;
    const words=Object.fromEntries(keys.flatMap(key=>{
        const item=data.words[Number(key.slice(1))];if(!item)return [];
        const {word,...metadata}=item;
        return [[key,{prefix:'',isName:false,...metadata}]];
    }));
    return JSON.stringify({words,phrases:(data.phrases||[]).filter(phrase=>keys.includes('w'+phrase.start))});
}
module.exports={providerResult};
