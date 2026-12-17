import http from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
const exec=promisify(execFile);
const BOT=/^[A-Za-z0-9_-]{1,80}$/;
const script=fileURLToPath(new URL('./knowledge_reader.py',import.meta.url));

export async function readKnowledge({root,botId,maxChars=48000,python='python3'}){
  if(typeof botId!=='string'||!BOT.test(botId))throw new Error('botId không hợp lệ.');
  if(!Number.isInteger(maxChars)||maxChars<1||maxChars>48000)throw new Error('KNOWLEDGE_MAX_CHARS phải từ 1 đến 48000.');
  try {
    const {stdout}=await exec(python,[script,root,botId,String(maxChars)],{timeout:12000,maxBuffer:512*1024,encoding:'utf8',windowsHide:true});
    const result=JSON.parse(stdout);
    if(!result.ok||!Array.isArray(result.documents))throw new Error('Phản hồi đọc tài liệu không hợp lệ.');
    return result;
  }catch(err){
    let detail;
    try{detail=JSON.parse(err.stdout||'').error;}catch{}
    throw new Error(typeof detail==='string'?detail:'Không thể đọc kho tri thức; kiểm tra file và giới hạn.');
  }
}
// This listener is separate from the browser-facing gateway. Compose never maps port 8090.
export function createKnowledgeServer({root,maxChars=48000,python='python3',reader=readKnowledge}){
  let active=0;
  return http.createServer(async(req,res)=>{
    const send=(status,x)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(x));};
    if(req.method!=='GET'||!req.url?.startsWith('/internal/knowledge?'))return send(404,{ok:false,error:'Not found'});
    let url;try{url=new URL(req.url,'http://internal');}catch{return send(400,{ok:false,error:'URL không hợp lệ'});}
    const botId=url.searchParams.get('botId');
    if(url.pathname!=='/internal/knowledge'||url.searchParams.size!==1||!botId||!BOT.test(botId))return send(400,{ok:false,error:'botId không hợp lệ'});
    if(active>=2)return send(503,{ok:false,error:'Kho tri thức đang bận'});
    active++;
    try{return send(200,await reader({root,botId,maxChars,python}));}
    catch(err){console.error('Knowledge read failed:',err.message);return send(200,{ok:false,error:String(err.message).slice(0,500)});}
    finally{active--;}
  });
}
