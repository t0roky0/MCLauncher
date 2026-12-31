'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {limitText,textLength,voiceNote,reaction}=require('../../src/main/chat-content');
test('500 displayed characters preserve whole emoji and line breaks',()=>{
 const family='👨‍👩‍👧‍👦';assert.equal(textLength(family),1);
 assert.equal(limitText(family.repeat(501)),family.repeat(500));
 assert.equal(limitText('a\nb\t\u0000c'),'a\nb\tc');
 assert.equal(textLength(limitText('я'.repeat(800))),500);
});
test('voice envelopes reject oversized, non-audio and invalid durations',()=>{
 const data='data:audio/webm;base64,'+Buffer.concat([Buffer.from('1a45dfa3','hex'),Buffer.alloc(20),Buffer.from('A_OPUS OpusHead')]).toString('base64');
 assert.ok(voiceNote({data,durationMs:1000}));
 for(const durationMs of [0,NaN,-1,32000])assert.equal(voiceNote({data,durationMs}),null);
 assert.equal(voiceNote({data:'data:audio/webm;base64,'+Buffer.alloc(65537).toString('base64'),durationMs:1000}),null);
 assert.equal(voiceNote({data:data.replace('audio/webm','text/html'),durationMs:1000}),null);
 assert.equal(reaction('👍'),'👍');assert.equal(reaction(''),'');assert.equal(reaction('<img>'),null);
});
