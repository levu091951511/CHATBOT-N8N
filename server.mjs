import http from 'node:http';
import {createKnowledgeServer} from './knowledge.mjs';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import {randomUUID} from 'node:crypto';

const here=dirname(fileURLToPath(import.meta.url));
const MAX_BODY=64*1024, MAX_REPLY=256*1024;
const ID=/^[a-zA-Z0-9_-]{16,100}$/, BOT=/^[a-zA-Z0-9_-]{1,80}$/;
const integer=(input,defaultValue,min,max)=>{const n=Number(input??defaultValue);if(!Number.isInteger(n)||n<min||n>max)throw new Error('Giá trị cấu hình số không hợp lệ');return n;};
export function configFromEnv(env=process.env){
  const url=new URL(env.N8N_WEBHOOK_URL||'');
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.hash)throw new Error('N8N_WEBHOOK_URL phải là URL HTTP(S) không chứa thông tin đăng nhập hoặc fragment.');
  const origins=(env.ALLOWED_ORIGINS||'http://localhost:8080').split(',').map(s=>s.trim()).filter(Boolean);
  if(!origins.length)throw new Error('ALLOWED_ORIGINS trống.');
  if(origins.includes('*')&&origins.length!==1)throw new Error('ALLOWED_ORIGINS=* phải đứng riêng.');
  for(const origin of origins){if(origin==='*')continue;const u=new URL(origin);if(u.origin!==origin||!['http:','https:'].includes(u.protocol))throw new Error('Origin phải là HTTP(S) chính xác, không có path hoặc dấu / cuối: '+origin);}
  const authName=env.N8N_AUTH_HEADER_NAME||'';
  const authValue=env.N8N_AUTH_HEADER_VALUE||'';
  if(Boolean(authName)!==Boolean(authValue))throw new Error('Cấu hình đồng thời tên và giá trị header xác thực n8n.');
  if(authName){
    http.validateHeaderName(authName);http.validateHeaderValue(authName,authValue);
    if(!/^(authorization|x-[a-z0-9-]+)$/i.test(authName))throw new Error('Chỉ hỗ trợ Authorization hoặc header X-* cho webhook.');
  }
  return {port:integer(env.PORT,8080,1,65535),webhookUrl:url.href,origins,authName,authValue,timeout:integer(env.N8N_TIMEOUT_MS,85000,1000,170000),rate:integer(env.RATE_LIMIT_PER_MINUTE,60,1,10000)};
}
class HttpError extends Error{constructor(status,message){super(message);this.status=status;}}
function send(res,status,body,headers={}){
  const value=JSON.stringify(body);
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers});
  res.end(value);
}
function cors(req,c){
  const origin=req.headers.origin;
  if(!origin)return {};
  if(c.origins[0]==='*')return {'Access-Control-Allow-Origin':'*'};
  if(!c.origins.includes(origin))return null;
  return {'Access-Control-Allow-Origin':origin,'Vary':'Origin'};
}
async function requestBody(req){
  if(Number(req.headers['content-length']||0)>MAX_BODY)throw new HttpError(413,'Yêu cầu quá lớn.');
  const raw=await new Promise((resolve,reject)=>{
    const buffers=[];let size=0,tooLarge=false;
    req.on('data',chunk=>{
      if(tooLarge)return;
      size+=chunk.length;
      if(size>MAX_BODY){tooLarge=true;buffers.length=0;reject(new HttpError(413,'Yêu cầu quá lớn.'));return;}
      buffers.push(chunk);
    });
    req.once('end',()=>{if(!tooLarge)resolve(Buffer.concat(buffers).toString('utf8'));});
    req.once('error',reject);
    req.once('aborted',()=>reject(new HttpError(400,'Yêu cầu đã bị hủy.')));
  });
  const type=(req.headers['content-type']||'').split(';')[0].trim().toLowerCase();
  if(type==='application/json'){try{return JSON.parse(raw);}catch{throw new HttpError(400,'JSON không hợp lệ.');}}
  if(type==='application/x-www-form-urlencoded')return Object.fromEntries(new URLSearchParams(raw));
  throw new HttpError(415,'Content-Type không hỗ trợ.');
}
function validation(x){
  const message=typeof x?.message==='string'?x.message.trim():'';
  const sessionId=typeof x?.sessionId==='string'?x.sessionId:'';
  const botId=typeof x?.botId==='string'?x.botId:'default';
  const requestId=typeof x?.requestId==='string'?x.requestId:randomUUID();
  if(!message||message.length>4000||!ID.test(sessionId)||!BOT.test(botId)||!ID.test(requestId))throw new HttpError(400,'Tin nhắn hoặc định danh phiên không hợp lệ.');
  return {message,sessionId,botId,requestId};
}
function extractReply(x,depth=0){
  if(depth>5)return '';
  if(typeof x==='string')return x.trim();
  if(Array.isArray(x))return x.length?extractReply(x[0],depth+1):'';
  if(!x||typeof x!=='object'||x.ok===false||x.error)return '';
  for(const key of ['answer','output','reply','text','response','message','data']){const s=extractReply(x[key],depth+1);if(s)return s;}
  return '';
}
async function readUpstream(response){
  const chunks=[];let bytes=0;
  for await(const chunk of response.body??[]){bytes+=chunk.length;if(bytes>MAX_REPLY)throw new HttpError(502,'Phản hồi từ workflow quá lớn.');chunks.push(Buffer.from(chunk));}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new HttpError(502,'Workflow phải trả về JSON chứa câu trả lời.');}
}
export async function createServer(config){
  const widget=await readFile(join(here,'widget.js'));
  const testPage=await readFile(join(here,'test.html'));
  const rates=new Map();
  const prune=setInterval(()=>{const now=Date.now();for(const [key,value] of rates)if(value.until<=now)rates.delete(key);},60000);prune.unref();
  function rateLimit(req){
    // Intentionally do not trust X-Forwarded-For unless an upstream gateway enforces limits.
    const key=req.socket.remoteAddress||'unknown',now=Date.now();
    let bucket=rates.get(key);
    if(!bucket||bucket.until<=now){if(rates.size>=10000&&!rates.has(key))throw new HttpError(429,'Quá nhiều kết nối.');bucket={until:now+60000,count:0};rates.set(key,bucket);}
    if(++bucket.count>config.rate)throw new HttpError(429,'Quá nhiều yêu cầu. Vui lòng thử lại sau.');
  }
  const server=http.createServer(async(req,res)=>{
    const path=(req.url||'').split('?')[0];
    if(path==='/healthz'&&req.method==='GET')return send(res,200,{ok:true});
    if(path==='/'&&['GET','HEAD'].includes(req.method)){
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Length':testPage.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self';script-src 'self';style-src 'self' 'unsafe-inline';connect-src 'self';img-src 'self' data:;object-src 'none';base-uri 'none'"});
      return res.end(req.method==='HEAD'?undefined:testPage);
    }
    if(path==='/widget.js'&&['GET','HEAD'].includes(req.method)){
      res.writeHead(200,{'Content-Type':'application/javascript; charset=utf-8','Content-Length':widget.length,'Cache-Control':'public, max-age=300','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'cross-origin','Access-Control-Allow-Origin':'*'});
      return res.end(req.method==='HEAD'?undefined:widget);
    }
    if(path!=='/api/chat')return send(res,404,{ok:false,error:'Not found'});
    const headers=cors(req,config);
    if(headers===null)return send(res,403,{ok:false,error:'Origin chưa được phép.'},{Vary:'Origin'});
    if(req.method==='OPTIONS'){
      res.writeHead(204,{...headers,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Access-Control-Max-Age':'600','Vary':'Origin'});return res.end();
    }
    if(req.method!=='POST')return send(res,405,{ok:false,error:'Method not allowed'},{...headers,Allow:'POST, OPTIONS'});
    let timer,closed;
    const controller=new AbortController();
    const abort=()=>{if(!res.writableEnded){closed=true;controller.abort();}};
    res.once('close',abort);
    try{
      rateLimit(req);
      const payload=validation(await requestBody(req));
      if(closed)return;
      const upstreamHeaders={'Content-Type':'application/json','Accept':'application/json'};
      if(config.authName)upstreamHeaders[config.authName]=config.authValue;
      timer=setTimeout(()=>controller.abort(),config.timeout);
      // Only a fixed trusted server-side webhook is reachable; never accept a URL from a browser.
      const response=await fetch(config.webhookUrl,{method:'POST',headers:upstreamHeaders,body:JSON.stringify(payload),signal:controller.signal,redirect:'error'});
      if(!response.ok){
        await response.body?.cancel();
        if(response.status===429)throw new HttpError(429,'Workflow đang quá tải.');
        throw new HttpError(502,'Workflow n8n phản hồi lỗi. Kiểm tra cấu hình và trạng thái workflow.');
      }
      const result=await readUpstream(response);
      const answer=extractReply(result);
      if(!answer)throw new HttpError(502,'Workflow không trả về nội dung câu trả lời.');
      if(!closed)send(res,200,{ok:true,answer:answer.slice(0,40000),sessionId:payload.sessionId,requestId:payload.requestId},headers);
    }catch(error){
      if(!closed&&!res.headersSent){
        const status=error instanceof HttpError?error.status:controller.signal.aborted?504:502;
        const message=error instanceof HttpError?error.message:status===504?'Quá thời gian chờ n8n.':'Không thể kết nối workflow n8n.';
        send(res,status,{ok:false,error:message},headers);
      }
    }finally{clearTimeout(timer);res.off('close',abort);}
  });
  server.on('close',()=>clearInterval(prune));server.requestTimeout=20000;server.headersTimeout=10000;
  return server;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{const config=configFromEnv();const maxChars=integer(process.env.KNOWLEDGE_MAX_CHARS,48000,1,48000);const knowledgePort=integer(process.env.KNOWLEDGE_PORT,8090,1,65535);if(knowledgePort===config.port)throw new Error('Knowledge port must differ from gateway port');const server=await createServer(config);const internal=createKnowledgeServer({root:process.env.KNOWLEDGE_ROOT||join(here,'knowledge'),maxChars,python:process.env.KNOWLEDGE_PYTHON||'python3'});internal.listen(knowledgePort,'0.0.0.0',()=>console.log('Private knowledge reader ready'));server.listen(config.port,'0.0.0.0',()=>console.log('Internal chatbot gateway listening on port '+config.port));}
  catch(error){console.error('Cấu hình khởi động không hợp lệ:',error.message);process.exitCode=1;}
}
