const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'widget.js'),'utf8').replace("window.EmbedChat=Object.freeze({version:", "window._test={extractReply,normalizeOptions,safeEndpoint};window.EmbedChat=Object.freeze({version:");
const ctx={window:{},document:{currentScript:null},URL,location:{href:'https://example.org/'},crypto:globalThis.crypto};
vm.runInNewContext(source,ctx);
const {extractReply,normalizeOptions,safeEndpoint}=ctx.window._test;
test('compatible reply response structures and no empty fallback',()=>{
 assert.equal(extractReply({answer:' hello '}),'hello');
 assert.equal(extractReply([{output:'one'}]),'one');
 assert.equal(extractReply({data:{reply:'nested'}}),'nested');
 assert.equal(extractReply({status:'started'}),'');
 assert.throws(()=>extractReply({ok:false,error:'failure'}),/failure/);
});
test('configuration sanitation',()=>{
 const c=normalizeOptions({botId:'x y',color:'red',position:'top',timeoutMs:100,maxLength:9999,webhookUrl:'javascript:alert(1)',suggestions:['valid',5]});
 assert.equal(c.botId,'x-y');assert.equal(c.color,'#2354CC');assert.equal(c.position,'right');assert.equal(c.timeoutMs,1000);assert.equal(c.maxLength,4000);assert.equal(c.webhookUrl,'');assert.equal(c.suggestions.length,1);
 assert.equal(safeEndpoint('https://example.org/webhook/chat'),'https://example.org/webhook/chat');
 assert.equal(safeEndpoint('https://user:pass@example.org/chat'),'');
});
function readWorkflow(name){return JSON.parse(fs.readFileSync(path.join(root,'workflows',name),'utf8'))}
function runNode(flow,name,json,other={}){const node=flow.nodes.find(n=>n.name===name);return new Function('$input','$','URLSearchParams',node.parameters.jsCode)({first:()=>({json})},n=>({first:()=>({json:other[n]})}),URLSearchParams)[0].json;}
const sample={message:'Xin chào',sessionId:'550e8400-e29b-41d4-a716-446655440000',botId:'support',requestId:'a6a0d96d-490c-49ba-bb08-8f1e579c074a'};
for(const file of ['echo-test.json','01-chatbot-direct.json','02-chatbot-direct-postgres-memory.json']){
 const flow=readWorkflow(file);
 test(file+' graph and code nodes',()=>{
  const nodes=new Set(flow.nodes.map(n=>n.name));assert.equal(nodes.size,flow.nodes.length);
  for(const [src,types] of Object.entries(flow.connections)){assert.ok(nodes.has(src));for(const outputs of Object.values(types))for(const group of outputs)for(const edge of group)assert.ok(nodes.has(edge.node));}
  for(const n of flow.nodes.filter(n=>n.type==='n8n-nodes-base.code'))assert.doesNotThrow(()=>new Function('$input','$','URLSearchParams',n.parameters.jsCode));
 });
 test(file+' validates form object and JSON string',()=>{
  for(const body of [sample,JSON.stringify(sample),new URLSearchParams(sample).toString()]){
   const x=runNode(flow,'Validate Request',{body});assert.equal(x.valid,true);assert.equal(x.message,sample.message);assert.equal(x.sessionId,sample.sessionId);
  }
  for(const body of [null,{}, {...sample,message:' '},{...sample,message:'a'.repeat(4001)},{...sample,sessionId:'unknown'},{...sample,botId:'wrong space'}]){
   const x=runNode(flow,'Validate Request',{body});assert.equal(x.valid,false);assert.equal(x.statusCode,400);
  }
 });
}
test('echo workflow returns expected API contract',()=>{
 const flow=readWorkflow('echo-test.json'),v=runNode(flow,'Validate Request',{body:sample}),r=runNode(flow,'Echo Reply',v);
 assert.equal(r.ok,true);assert.match(r.answer,/Xin chào/);assert.equal(r.sessionId,sample.sessionId);assert.equal(r.requestId,sample.requestId);
});
test('knowledge workflow includes direct file data without changing the question',()=>{
 const flow=readWorkflow('01-chatbot-direct.json'),v=runNode(flow,'Validate Request',{body:sample});
 const docs={ok:true,documents:[{source:'common/faq.txt',text:'Hướng dẫn nghiệp vụ MOCK-2719'}]};
 const prompt=runNode(flow,'Prepare Prompt',docs,{'Validate Request':v});
 assert.match(prompt.systemPrompt,/MOCK-2719/);assert.match(prompt.systemPrompt,/common\/faq.txt/);
 assert.equal(prompt.message,sample.message);assert.equal(prompt.documentCount,1);
 assert.match(runNode(flow,'Prepare Prompt',{ok:true,documents:[]},{'Validate Request':v}).systemPrompt,/chưa có thông tin/);
 assert.throws(()=>runNode(flow,'Prepare Prompt',{ok:false,error:'Bad file'},{'Validate Request':v}),/Bad file/);
 const response=runNode(flow,'Format Reply',{output:'Trả lời'},{'Validate Request':v});assert.equal(response.answer,'Trả lời');assert.equal(response.sessionId,sample.sessionId);
 assert.equal(runNode(flow,'Format Reply',{output:''},{'Validate Request':v}).statusCode,502);
});
test('widget without data-webhook defaults to script-origin gateway',()=>{
 const ctx2={window:{},document:{currentScript:{src:'https://chatbot.internal/widget.js',dataset:{}},readyState:'loading',addEventListener:(name,fn)=>{assert.equal(name,'DOMContentLoaded');assert.equal(typeof fn,'function');}},URL,location:{href:'https://portal.internal/app'},crypto:globalThis.crypto};
 vm.runInNewContext(source,ctx2);
 const opts=ctx2.window._test.normalizeOptions({});
 assert.equal(opts.webhookUrl,'https://chatbot.internal/api/chat');
});

test('native Simple Memory and optional native Postgres Memory are scoped by bot plus session',()=>{
 for(const [file,kind] of [['01-chatbot-direct.json','memoryBufferWindow'],['02-chatbot-direct-postgres-memory.json','memoryPostgresChat']]){
  const flow=readWorkflow(file),v=runNode(flow,'Validate Request',{body:sample});
  const memory=flow.nodes.find(n=>n.type.endsWith(kind));assert.ok(memory);
  assert.equal(memory.parameters.contextWindowLength,10);
  const key=memory.parameters.sessionKey.slice(3,-2).trim();
  const getKey=val=>new Function('$','return '+key)(()=>({first:()=>({json:val})}));
  assert.notEqual(getKey(v),getKey({...v,botId:'another'}));
  assert.notEqual(getKey(v),getKey({...v,sessionId:'other-session-012345'}));
  assert.equal(flow.connections[memory.name].ai_memory[0][0].node,'AI Agent');
  const agent=flow.nodes.find(n=>n.name==='AI Agent');
  assert.equal(agent.parameters.text,'={{ $json.message }}');
  assert.equal(agent.parameters.options.systemMessage,'={{ $json.systemPrompt }}');
  assert.equal(flow.nodes.find(n=>n.name==='Web Chat Webhook').parameters.path,'embed-chat-direct');
  assert.equal(flow.nodes.find(n=>n.name==='Load Direct Knowledge').parameters.url,'http://chatbot-widget:8090/internal/knowledge');
  assert.ok(!flow.nodes.some(n=>n.type.includes('googleDocs')||n.type.includes('vector')||n.type.includes('embedding')));
  assert.ok(!flow.nodes.some(n=>n.credentials));
  if(kind==='memoryPostgresChat')assert.equal(memory.parameters.tableName,'embed_chat_histories');
 }
});
