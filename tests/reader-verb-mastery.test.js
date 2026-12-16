const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const reader = require('../PeninaPlus-Reader/reader-core');
const builder = require('../PeninaPlus-Binyan-Builder/core');
const dictionary = require('../PeninaPlus-Binyan-Builder/verb-data');

function analyze(rows, verbs, forms, mode='upload') {
    const words = rows.map(([word,match,form,prefix='']) =>
        ({word,match,form,prefix,mastered:true,translation:'verb'}));
    const text = words[0].word + '\n' + words.slice(1).map(w=>w.word).join(' ');
    return reader.validateAnalysis({text,words},{mode,verbs,forms,words:[],nouns:[],adjs:[]});
}

test('zoo story and questions reject plausible but incorrect labels even when the root and label are both learned',()=>{
    const past='פעל שלם|עבר', present='פעל ל-ה|הווה';
    const forms=[past,'פעל שלם|הווה','פעל שלם|שם הפועל',present,'פיעל שלם|הווה'];
    const blocked=[
        ['הָיָה','היה'],['הָיְתָה','היה'],['הָיוּ','היה'],['רָאוּ','ראה'],['שֶׁרָאוּ','ראה','ש'],
        ['רָאָה','ראה'],['רָצָה','רצה'],['יָשַׁב','ישב'],['כִּתְבוּ','כתב'],['סִפֵּר','ספר'],
        ['סִפְּרוּ','ספר'],['צִלֵּם','צלם'],['לָלֶכֶת','הלך'],['לִרְאוֹת','ראה']
    ];
    const accepted=[
        ['הוֹלְכִים','הלך',forms[1]],['הָלְכוּ','הלך',past],['וְאָמַר','אמר',past],
        ['לְמַדְתֶּם','למד',past],['צָחֲקוּ','צחק',past],['רוֹצֶה','רצה',present],
        ['מְסַפֵּר','ספר',forms[4]],['כָּתְבוּ','כתב',past]
    ];
    const verbs=[...blocked,...accepted].map(row=>row[1]);
    for (const mode of ['upload','pos']) {
        const rows=[...accepted,...blocked.flatMap(([word,root,prefix])=>forms.map(form=>[word,root,form,prefix]))];
        const analysis=analyze(rows,verbs,forms,mode);
        const result=reader.buildResult(analysis.text,analysis);
        result.words.forEach((w,i)=>{
            assert.equal(w.mastered,i<accepted.length,rows[i].join(' '));
            assert.equal(w.noteId===null,w.mastered);
        });
    }
    const enabled=analyze([['רָאוּ','ראה','פעל ל-ה|עבר'],['יָשַׁב','ישב','פעל פ"י|עבר']],
        verbs,[...forms,'פעל ל-ה|עבר','פעל פ"י|עבר']);
    assert.ok(enabled.words.every(w=>w.mastered));
});

test('every supported Builder category and tense verifies all available dictionary readings',()=>{
    const covered=new Set();
    for (const entry of dictionary.entries) {
        for (const [tense,pattern] of Object.entries(entry.patterns)) {
            const pair=pattern.group+'|'+tense;
            if (!builder.validPair(pair)) continue;
            // Reader deliberately limits regular Kal infinitives to its vetted list.
            if (pair==='פעל שלם|שם הפועל' && !builder.standardInfinitive(entry.root,pair)) continue;
            const rows=Object.values(entry.forms[tense]).flat().map(word=>[word,entry.root,pair]);
            const analysis=analyze([rows[0],...rows],[entry.root],[pair]);
            const result=reader.buildResult(analysis.text,analysis);
            assert.equal(result.notes.length,0,entry.root+' '+pair);
            covered.add(pair);
        }
    }
    for (const group of builder.groups.filter(g=>!builder.generalGroups.includes(g))) {
        for (const tense of builder.tenses) {
            const pair=group+'|'+tense;
            if (builder.validPair(pair)) assert.ok(covered.has(pair),pair);
        }
    }
});

test('final vowels disambiguate unpointed verbs in the browser without downloading the dictionary',()=>{
    const pair='פעל שלם (כ-ת-ב)|עבר';
    const analysis=analyze([['כתבו','כתב',pair],['כתבו','כתב',pair],['ספר','ספר',pair]],['כתב','ספר'],[pair]);
    assert.ok(analysis.words.every(w=>w.mastered));
    const context=vm.createContext({});
    for(const file of ['Binyan-Builder/verb-catalogue','Binyan-Builder/core','Reader/reader-core']) {
        vm.runInContext(fs.readFileSync(require.resolve('../PeninaPlus-'+file),'utf8'),context);
    }
    const result=context.ReaderCore.buildResult('כָּתְבוּ\nכִּתְבוּ סִפֵּר',JSON.parse(JSON.stringify(analysis)));
    assert.deepEqual(Array.from(result.words,w=>w.mastered),[true,false,false]);
});

test('unknown roots, wrong roots, and unverifiable forms never grant verb mastery',()=>{
    const pair='פעל שלם|עבר';
    const analysis=analyze([['לָמַד','כתב',pair],['זזז','זזז',pair],['כָּתַב','כתב','פעל שלם|other']],
        ['כתב','זזז'],[pair,'פעל שלם|other']);
    assert.ok(analysis.words.every(w=>!w.mastered));
});
