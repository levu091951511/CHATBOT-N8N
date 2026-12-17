import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {configFromEnv,createServer} from '../server.mjs';
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve('http://127.0.0.1:'+server.address().port)));
const close=server=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
let upstream,gateway,url,received=[];
const allowed='https://portal.internal';
const sample={message:'Xin chào',sessionId:'550e8400-e29b-41d4-a716-446655440000',botId:'portal',requestId:'a6a0d96d-490c-49ba-bb08-8f1e579c074a'};
before(async()=>{
 upstream=http.createServer(async(req,res)=>{
  let raw='';for await(const chunk of req)raw+=chunk;
  const body=JSON.parse(raw);received.push({body,path:req.url,headers:req.headers});
  if(body.message==='timeout'){setTimeout(()=>{res.writeHead(200,{'Content-Type':'application/json'});res.end('{"answer":"late"}');},1400).unref();return;}
  if(body.message==='redirect'){res.writeHead(302,{Location:'/other'});res.end();return;}
  if(body.message==='bad'){res.writeHead(500);res.end('internal error detail');return;}
  if(body.message==='empty'){res.writeHead(200,{'Content-Type':'application/json'});res.end('{"status":"started"}');return;}
  res.writeHead(200,{'Content-Type':'application/json','Set-Cookie':'private=test','Access-Control-Allow-Origin':'https://wrong.internal'});res.end(JSON.stringify({output:'Echo: '+body.message,private:'do not expose'}));
 });
 const backend=await listen(upstream);
 gateway=await createServer(configFromEnv({N8N_WEBHOOK_URL:backend+'/webhook/chat',ALLOWED_ORIGINS:allowed,N8N_AUTH_HEADER_NAME:'X-Webhook-Secret',N8N_AUTH_HEADER_VALUE:'only-backend-secret',N8N_TIMEOUT_MS:'1000',RATE_LIMIT_PER_MINUTE:'100'}));
 url=await listen(gateway);
});
after(async()=>{await close(gateway);await close(upstream);});
const post=(x,origin=allowed)=>fetch(url+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json',...(origin?{Origin:origin}:{})},body:JSON.stringify(x)});
test('serves widget script and health without exposing n8n URL or secret',async()=>{
 const response=await fetch(url+'/widget.js');assert.equal(response.status,200);
 assert.equal((await fetch(url+'/internal/knowledge?botId=portal')).status,404);
 const js=await response.text();assert.match(js,/new URL\('\.\/api\/chat', currentScript\.src\)/);assert.doesNotMatch(js,/only-backend-secret/);assert.equal(response.headers.get('content-type'),'application/javascript; charset=utf-8');
 assert.deepEqual(await (await fetch(url+'/healthz')).json(),{ok:true});
});
test('form-urlencoded request cross-origin -> n8n -> normalized response',async()=>{
 const response=await fetch(url+'/api/chat',{method:'POST',headers:{Origin:allowed},body:new URLSearchParams({...sample,webhookUrl:'https://wrong.internal'})});
 assert.equal(response.status,200);assert.equal(response.headers.get('access-control-allow-origin'),allowed);
 assert.equal(response.headers.get('set-cookie'),null);
 assert.deepEqual(await response.json(),{ok:true,answer:'Echo: Xin chào',sessionId:sample.sessionId,requestId:sample.requestId});
 assert.deepEqual(received.at(-1).body,sample);assert.equal(received.at(-1).path,'/webhook/chat');assert.equal(received.at(-1).headers['x-webhook-secret'],'only-backend-secret');assert.equal(received.at(-1).headers.origin,undefined);
});
test('JSON request and CORS preflight',async()=>{
 const preflight=await fetch(url+'/api/chat',{method:'OPTIONS',headers:{Origin:allowed,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type'}});
 assert.equal(preflight.status,204);assert.equal(preflight.headers.get('access-control-allow-origin'),allowed);
 assert.equal((await post(sample)).status,200);
});
test('unapproved origin and invalid fields blocked before n8n',async()=>{
 const count=received.length;
 assert.equal((await post(sample,'https://unapproved.internal')).status,403);
 assert.equal((await post({...sample,message:' '})).status,400);
 assert.equal((await post({...sample,message:'a'.repeat(4001)})).status,400);
 assert.equal((await post({...sample,sessionId:'short'})).status,400);
 assert.equal((await fetch(url+'/api/chat',{method:'POST',headers:{'Content-Type':'text/plain',Origin:allowed},body:'abc'})).status,415);
 assert.equal(received.length,count);
});
test('status, malformed replies and redirects are handled safely',async()=>{
 for(const message of ['bad','empty','redirect']){
  const response=await post({...sample,message});assert.equal(response.status,502);assert.doesNotMatch(await response.text(),/internal error detail/);
 }
 assert.ok(!received.some(x=>x.path==='/other'));
});
test('timeout returns 504 without leaking internal URL',async()=>{
 const response=await post({...sample,message:'timeout'});assert.equal(response.status,504);assert.match((await response.json()).error,/Quá thời gian/);
});
test('rate limit applied even when no Origin header',async()=>{
 const server=await createServer(configFromEnv({N8N_WEBHOOK_URL:'http://127.0.0.1:'+upstream.address().port+'/webhook/chat',ALLOWED_ORIGINS:'*',RATE_LIMIT_PER_MINUTE:'1'}));
 const base=await listen(server);
 try{const opt={method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(sample)};assert.equal((await fetch(base+'/api/chat',opt)).status,200);assert.equal((await fetch(base+'/api/chat',opt)).status,429);}finally{await close(server);}
});
test('configuration rejects unsafe URL, malformed origins, and incomplete secret',()=>{
 for(const config of [
  {N8N_WEBHOOK_URL:'file:///etc/passwd'},
  {N8N_WEBHOOK_URL:'https://secret:pass@internal/webhook'},
  {N8N_WEBHOOK_URL:'http://n8n.internal',ALLOWED_ORIGINS:'http://a/extra'},
  {N8N_WEBHOOK_URL:'http://n8n.internal',N8N_AUTH_HEADER_NAME:'X-Key'},
 ])assert.throws(()=>configFromEnv(config));
});
test('oversized request rejected before n8n',async()=>{
 const count=received.length;
 const response=await post({...sample,message:'a'.repeat(70000)});
 assert.equal(response.status,413);assert.equal(received.length,count);
});

test('local test page loads widget via gateway only',async()=>{
 const response=await fetch(url+'/');assert.equal(response.status,200);
 const body=await response.text();assert.match(body,/src="\/widget.js"/);assert.doesNotMatch(body,/only-backend-secret/);assert.ok(response.headers.get('content-security-policy'));
});
