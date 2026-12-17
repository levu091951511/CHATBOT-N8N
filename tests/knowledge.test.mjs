import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createKnowledgeServer} from '../knowledge.mjs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../knowledge/',import.meta.url));
test('private knowledge API uses actual files, isolates bot scope and rejects invalid paths',async()=>{
 const server=createKnowledgeServer({root});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port;
 try{
  const r=await fetch(url+'/internal/knowledge?botId=lakehouse');assert.equal(r.status,200);
  const result=await r.json();assert.equal(result.ok,true);
  assert.match(JSON.stringify(result.documents),/MOCK-2719/);assert.match(JSON.stringify(result.documents),/LH-8264/);
  const common=await (await fetch(url+'/internal/knowledge?botId=default')).json();
  assert.doesNotMatch(JSON.stringify(common),/LH-8264/);
  assert.equal((await fetch(url+'/internal/knowledge?botId=..%2Fother')).status,400);
  assert.equal((await fetch(url+'/internal/knowledge?botId=default&path=/etc/passwd')).status,400);
  assert.equal((await fetch(url+'/widget.js')).status,404);
 }finally{await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});}
});
