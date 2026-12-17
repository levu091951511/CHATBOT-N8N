/*! EmbedChat Internal v1.1.4 — self-contained embeddable chat widget */
(function () {
  'use strict';
  if (window.EmbedChat && window.EmbedChat.version) return;
  const currentScript = document.currentScript;
  // Request the gateway on the script's origin, not the embedding site's origin.
  let defaultWebhook = '';
  if (currentScript?.src) {
    try { defaultWebhook = new URL('./api/chat', currentScript.src).href; } catch {}
  }
  const instances = new Map();
  const icon = {
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-3.8-.85L4 20l.85-4.2A8.5 8.5 0 1 1 20.5 11.5Z"/><path d="M8 11.5h.01m4 0h.01m4 0h.01" stroke-width="2.8"/></svg>',
    robot: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="7" width="16" height="13" rx="4"/><path d="M12 7V3m-2 0h4M2 12v4m20-4v4m-13 1h6"/><path d="M8.5 12h.01m7 0h.01" stroke-width="3"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>',
    reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 1 2.6 6.4M3 12V6m0 6h6"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m22 2-7 20-4-9L2 9 22 2ZM11 13 22 2"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>'
  };
  const CSS = `
    :host{all:initial;position:fixed;bottom:var(--ec-offset,22px);right:var(--ec-offset,22px);z-index:2147483000;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#172337}
    :host([data-side=left]){right:auto;left:var(--ec-offset,22px)}
    *,*::before,*::after{box-sizing:border-box}
    [hidden]{display:none!important}
    button,textarea{font:inherit}
    button{cursor:pointer;touch-action:manipulation}
    button:focus-visible,textarea:focus-visible,a:focus-visible{outline:2px solid var(--ec-color);outline-offset:3px}
    button:disabled{cursor:not-allowed;opacity:.45}
    svg{width:22px;height:22px;display:block;flex-shrink:0}
    .launcher{display:flex;align-items:center;justify-content:center;width:64px;height:64px;border:0;border-radius:50%;background:var(--ec-color);color:white;box-shadow:0 12px 30px #17233738;transition:transform .18s ease}
    .launcher:hover{transform:translateY(-3px)}
    .launcher svg{width:30px;height:30px}
    .panel{position:absolute;display:flex;flex-direction:column;bottom:80px;right:0;width:390px;height:min(610px,calc(100dvh - 115px));max-width:calc(100vw - 28px);overflow:hidden;background:#fff;border:1px solid #e1e7ef;border-radius:24px;box-shadow:0 24px 80px #223c5a36,0 5px 18px #223c5a12;isolation:isolate}
    :host([data-side=left]) .panel{right:auto;left:0}
    .header{padding:19px 15px 19px 19px;display:flex;gap:12px;align-items:center;background:var(--ec-color);color:white}
    .avatar{display:grid;place-items:center;width:44px;height:44px;flex:none;border-radius:15px;background:#ffffff22;color:white}
    .header .surface{flex:1;min-width:0}
    .title{display:block;font-weight:750;font-size:16px;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .status{display:flex;align-items:center;gap:6px;font-size:11.5px;margin-top:4px;opacity:.94}
    .status-dot{width:7px;height:7px;border-radius:100%;background:#b3ffcb;box-shadow:0 0 0 3px #ffffff20}
    .action{display:grid;place-items:center;width:32px;height:32px;border:0;border-radius:9px;color:inherit;background:transparent;flex:none}
    .action svg{width:18px;height:18px}
    .action:hover{background:#ffffff25}
    .body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;background:#f6f8fc;padding:18px 16px;scrollbar-width:thin;scrollbar-color:#ccd5e2 transparent}
    .date{font-size:11px;color:#778499;text-align:center;margin:0 0 20px;font-weight:600}
    .msg{display:flex;align-items:flex-start;gap:8px;margin:0 0 15px;max-width:100%}
    .msg.user{justify-content:flex-end}
    .mini{padding:7px;border-radius:11px;color:var(--ec-color);background:#e8eef8;flex:none}
    .mini svg{width:16px;height:16px}
    .message-content{max-width:85%;min-width:0}
    .user .message-content{max-width:88%}
    .bubble{white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.55;background:#fff;border:1px solid #e4e9f1;border-radius:3px 16px 16px 16px;padding:12px 14px;color:#27364c;box-shadow:0 2px 4px #27364c06}
    .user .bubble{color:white;background:var(--ec-color);border-color:transparent;border-radius:16px 3px 16px 16px}
    .bubble a{color:#1c56a4;text-decoration:underline}
    .user .bubble a{color:white}
    .meta{display:flex;align-items:center;gap:7px;font-size:10px;color:#8792a4;padding:4px 3px}
    .user .meta{justify-content:flex-end}
    .copy{padding:0 4px;background:none;border:0;color:#64748b}
    .copy svg{width:13px;height:13px}
    .suggestions{margin:0 0 15px 39px;display:flex;flex-wrap:wrap;gap:7px}
    .chip{border:1px solid #d7e1f0;background:white;color:var(--ec-color);font-size:12px;font-weight:600;padding:9px 12px;border-radius:24px;text-align:left}
    .chip:hover{border-color:var(--ec-color);background:#f7f9ff}
    .typing{display:flex;gap:4px;align-items:center;min-height:42px}
    .typing span{display:block;width:6px;height:6px;background:#879bb5;border-radius:50%;animation:dot 1.1s infinite}
    .typing span:nth-child(2){animation-delay:.15s}.typing span:nth-child(3){animation-delay:.3s}
    @keyframes dot{0%,60%,100%{transform:translateY(0);opacity:.65}30%{transform:translateY(-4px);opacity:1}}
    .error{font-size:12px;padding:12px;border:1px solid #f2c8bc;background:#fff3ef;color:#923a2d;border-radius:12px;margin:0 0 12px 39px;overflow-wrap:anywhere}
    .error button{margin-top:8px;border:1px solid #e6bcb2;color:#923a2d;border-radius:6px;padding:5px 10px;background:white;font-size:12px;font-weight:600}
    .footer{padding:13px 14px 10px;border-top:1px solid #e9edf4;background:white}
    .composer{display:flex;align-items:flex-end;gap:8px;border:1px solid #dce3ee;padding:8px 8px 8px 13px;border-radius:16px;background:#fff}
    .composer:focus-within{border-color:var(--ec-color);box-shadow:0 0 0 3px #e5ecfb}
    textarea{resize:none;display:block;flex:1;min-width:0;min-height:34px;max-height:110px;line-height:20px;padding:7px 0;border:0;outline:none!important;background:transparent;color:#25344a;font-size:14px}
    textarea::placeholder{color:#94a0b1}
    .send{display:grid;place-items:center;border:0;width:38px;height:38px;border-radius:11px;color:white;background:var(--ec-color);flex:none}
    .send svg{width:18px;height:18px}
    .footnote{text-align:center;color:#778499;font-size:10px;margin-top:8px}
    @media(max-width:480px){:host{bottom:max(14px,env(safe-area-inset-bottom));right:14px}:host([data-side=left]){left:14px}.launcher{width:58px;height:58px}.panel{bottom:71px;width:calc(100vw - 28px);height:min(610px, calc(100dvh - 98px));border-radius:20px}}
    @media(max-height:400px){.panel{bottom:0;height:calc(100dvh - 24px)}.launcher[aria-expanded=true]{visibility:hidden}}
    @media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
  `;
  const DEFAULTS = {botId:'default', title:'Trợ lý AI', subtitle:'Sẵn sàng hỗ trợ bạn', welcome:'Xin chào! 👋 Tôi là trợ lý AI. Tôi có thể giúp gì cho bạn hôm nay?', color:'#2354CC', position:'right', placeholder:'Nhập tin nhắn...', suggestions:[], timeoutMs:90000, persist:false, requestFormat:'form', maxLength:4000, autoOpen:false, footnote:'Trợ lý AI có thể đưa ra thông tin chưa chính xác.'};
  function id() {
    if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
    if (globalThis.crypto?.getRandomValues) return Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2,'0')).join('');
    throw new Error('Trình duyệt không hỗ trợ tạo mã phiên an toàn.');
  }
  function safeEndpoint(value) {
    if (!value) return '';
    try {const u = new URL(value, location.href);return ['https:','http:'].includes(u.protocol) && !u.username && !u.password ? u.href : '';} catch {return '';}
  }
  function readStorage(storage,key) {try{return JSON.parse(storage().getItem(key)||'null');}catch{return null;}}
  function writeStorage(storage,key,value) {try{storage().setItem(key,JSON.stringify(value));}catch{}}
  function timestamp(){return new Intl.DateTimeFormat('vi-VN',{hour:'2-digit',minute:'2-digit'}).format(new Date());}
  function extractReply(data) {
    if(Array.isArray(data)) return data.length ? extractReply(data[0]) : '';
    if(typeof data==='string') return data.trim();
    if(data && typeof data==='object'){
      if(data.ok===false || data.error) throw new Error(typeof data.error==='string'? data.error.slice(0,240):'Workflow không thể xử lý yêu cầu.');
      for(const key of ['answer','output','reply','text','response','message','data']){
        if(typeof data[key]==='string' && data[key].trim()) return data[key].trim();
        if(data[key] && typeof data[key]==='object'){const nested=extractReply(data[key]);if(nested)return nested;}
      }
    }
    return '';
  }
  function normalizeReplyMarkup(value) {
    // Some upstream formatting / copy pipelines escape Markdown punctuation.
    // Recover it for display, while never interpreting raw HTML.
    const text=String(value??'').normalize('NFC').replace(/\r\n?/g,'\n');
    if(/^\s*(?:`{3,}|~{3,})/m.test(text))return text;
    return text.replace(/\\([*\[\]()])/g,'$1')
      .replace(/\[([^\]\n]+)\]\(\[(https?:\/\/[^\s\]]+)\]\((https?:\/\/[^\s)]+)\)\)/gi,
        (all,label,shown,url)=>shown===url?'['+label+']('+url+')':all);
  }
  // A product title and all of its fields are an indivisible display group.
  // Accept both bold and ordinary field labels (AI may alternate between them).
  const detailLabel=String.raw`(?:dung\s*tích|giá(?:\s+(?:gốc|bán|khuyến\s*mãi|ưu\s*đãi|hiện\s*tại))?|công\s*dụng|thành\s*phần|chi\s*tiết|cách\s*dùng|hướng\s*dẫn(?:\s*sử\s*dụng)?|quy\s*cách|khối\s*lượng|trọng\s*lượng|đối\s*tượng|ưu\s*điểm|lưu\s*ý|mô\s*tả|xuất\s*xứ|link|liên\s*kết)\s*[:：]`;
  const boldField=String.raw`\*\*[^*\n]{1,48}[:：]\*\*`;
  const detailLead=new RegExp(String.raw`^\s*(?:[-*+•–]\s+)?(?:`+boldField+'|'+detailLabel+String.raw`|\[xem[^\]\n]*\]\()`,'iu');
  function isStandaloneHeading(text){
    return /^(?:(?:\d{1,3}[.)]|[-*+•–])\s+)?(?:\*\*[^*\n]{2,180}\*\*|#{1,6}\s+[^\n]{2,180})$/u.test(String(text).trim());
  }
  function splitProductCards(text) {
    const headingPattern=new RegExp(String.raw`\*\*([^*\n]{3,180}?)\*\*(?=[ \t\n]*(?:[-*+•–]\s+)?(?:`+boldField+'|'+detailLabel+'))','giu');
    const headings=Array.from(text.matchAll(headingPattern))
      .filter(m=>! /[:：]\s*$/.test(m[1]));
    if(!headings.length)return null;
    const parts=[];
    const intro=text.slice(0,headings[0].index).trim().replace(/(?:^|\n)\s*(?:[-*+•]|\d{1,3}[.)])\s*$/u,'').trim();
    if(intro)parts.push(intro);
    const fieldMark=/[ \t\n]+(?:[-*+•][ \t]+)?(?=\*\*[^*\n]{1,48}[:：]\*\*)/gu;
    const plainFieldMark=new RegExp(String.raw`[ \t\n]+[-*+•–][ \t]+(?=`+detailLabel+')','giu');
    for(let i=0;i<headings.length;i++){
      const start=headings[i].index;
      const end=headings[i+1]?.index??text.length;
      let content=text.slice(start,end).trim().replace(/(?:^|\n)\s*(?:[-*+•]|\d{1,3}[.)])\s*$/u,'').trim();
      let closing='';
      if(i===headings.length-1){
        // A final conversational question may follow a URL or sentence without a line break.
        const question=content.match(/(?:\n[ \t]*|[ \t]+)(?=((?:Bạn|Anh\s*\/\s*chị|Anh|Chị|Quý khách|Mình|Em có thể|Bên em có thể)(?=\s|[,?]|$)[^\n]{2,320}\?\s*$))/iu);
        if(question&&question.index>headings[i][0].length){
          closing=question[1].trim();content=content.slice(0,question.index).trim();
        }
      }
      content=content.replace(fieldMark,'\n- ').replace(plainFieldMark,'\n- ');
      if(content)parts.push(content);
      if(closing)parts.push(closing);
    }
    return parts.length?parts:null;
  }
  // Whitelisted formatting only: no HTML injection, no script URLs.
  function replyTokens(value) {
    const text=normalizeReplyMarkup(value);
    const tokens=[];
    const pattern=/\*\*([^*\n]+)\*\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"'\]]+)/giu;
    let last=0;
    for(const match of text.matchAll(pattern)){
      if(match.index>last)tokens.push({type:'text',text:text.slice(last,match.index)});
      if(match[1])tokens.push({type:'strong',text:match[1]});
      else{
        const raw=match[3]||match[4],url=match[3]?raw:raw.replace(/[.,;!?\])]+$/,'');
        let valid=false;
        try{const u=new URL(url);valid=['http:','https:'].includes(u.protocol)&&!u.username&&!u.password;}catch{}
        if(valid){
          tokens.push({type:'link',text:match[2]||url,url});
          if(!match[3]&&raw.length>url.length)tokens.push({type:'text',text:raw.slice(url.length)});
        }else tokens.push({type:'text',text:match[0]});
      }
      last=match.index+match[0].length;
    }
    if(last<text.length)tokens.push({type:'text',text:text.slice(last)});
    return tokens;
  }
  // Automatic, content-aware presentation: keep paragraphs, product items and
  // follow-up questions intact. No separator is needed in the AI output.
  function splitReply(value) {
    const LIMIT=420;
    const text=normalizeReplyMarkup(value)
      // Backward compatible with messages generated by the previous template.
      .replace(/^[ \t]*-{2,}[ \t]*tách[ \t]*-{2,}[ \t]*$/gimu,'\n').trim();
    if(!text)return [];
    if(!/^\s*(?:`{3,}|~{3,})/m.test(text)){const cards=splitProductCards(text);if(cards)return cards;}
    const blocks=[];
    let kind='',lines=[],items=[],baseIndent=0,blank=false,fence='';
    const bullet=/^(\s*)(?:[-*+•–]|\d{1,3}[.)])\s+\S/;
    function flush(){
      if(kind==='list'&&items.length){
        blocks.push({kind,items:items.map(x=>x.join('\n').trim()).filter(Boolean)});
      }else if(lines.length){
        const value=lines.join('\n').trim();
        if(value)blocks.push({kind:kind||'prose',text:value});
      }
      kind='';lines=[];items=[];blank=false;
    }
    for(const line of text.split('\n')){
      const marker=line.match(/^\s*(`{3,}|~{3,})/);
      if(fence){
        lines.push(line);
        if(marker&&marker[1][0]===fence[0]&&marker[1].length>=fence.length&&line.trim()===marker[1]){
          fence='';flush();
        }
        continue;
      }
      if(marker){flush();kind='code';fence=marker[1];lines=[line];continue;}
      if(!line.trim()){
        if(kind==='list')blank=true;
        else flush();
        continue;
      }
      const match=line.match(bullet);
      if(match){
        const indent=match[1].replace(/\t/g,'    ').length;
        if(kind!=='list'){flush();kind='list';baseIndent=indent;items=[];}
        if(!items.length||indent<=baseIndent){
          baseIndent=Math.min(baseIndent,indent);
          items.push([line]);
        }else{
          if(blank)items.at(-1).push('');
          items.at(-1).push(line);
        }
        blank=false;continue;
      }
      if(kind==='list'&&/^\s+\S/.test(line)&&line.match(/^\s*/)[0].replace(/\t/g,'    ').length>baseIndent){
        if(blank)items.at(-1).push('');
        items.at(-1).push(line);blank=false;continue;
      }
      if(kind==='list')flush();
      kind='prose';lines.push(line);
    }
    flush();
    const output=[];
    function pack(parts,joiner=' '){
      let current='';
      for(const part of parts){
        if(!part.trim())continue;
        const joined=current?current+joiner+part:part;
        if(current&&joined.length>LIMIT){output.push(current);current=part;}
        else current=joined;
      }
      if(current)output.push(current);
    }
    function splitProse(paragraph){
      // Use sentence boundaries, not raw character cuts; money, links and
      // product names therefore stay intact. A single long sentence can exceed LIMIT.
      let sentences;
      if(typeof Intl!=='undefined'&&typeof Intl.Segmenter==='function'){
        sentences=Array.from(new Intl.Segmenter('vi',{granularity:'sentence'}).segment(paragraph),x=>x.segment.trim()).filter(Boolean);
      }else{
        sentences=paragraph.split(/(?<=[.!?…])\s+(?=[\p{Lu}\d])/u).filter(Boolean);
      }
      const last=sentences.at(-1)||'';
      const followup=sentences.length>1&&/^(?:anh\s*[/–-]?\s*chị|anh|chị|bạn|quý khách|mình|em có thể|bên em có thể)(?=\s|[,?]|$)/iu.test(last)&&/\?\s*$/.test(last);
      const first=followup?sentences.slice(0,-1).join(' '):paragraph;
      if(first.length<=LIMIT){if(first)output.push(first);}
      else pack(followup?sentences.slice(0,-1):sentences);
      if(followup)output.push(last);
    }
    for(let i=0;i<blocks.length;i++){
      const block=blocks[i],next=blocks[i+1];
      if(block.kind==='code'){output.push(block.text);continue;}
      // Attach a short introduction/heading ending with ':' to the product list
      // instead of displaying a one-line heading as its own bubble.
      if(block.kind==='prose'&&next?.kind==='list'&&isStandaloneHeading(block.text)){
        output.push(block.text+'\n'+next.items.join('\n'));
        i++;continue;
      }
      if(block.kind==='prose'&&next?.kind==='list'&&block.text.length<160&&/:\s*$/.test(block.text)){
        const values=[...next.items];
        if(values.length){values[0]=block.text+'\n\n'+values[0];pack(values,'\n');}
        i++;continue;
      }
      if(block.kind==='list'){pack(block.items,'\n');continue;}
      splitProse(block.text);
    }
    return output.filter(Boolean);
  }
  function restoreHistory(saved) {
    if(!Array.isArray(saved))return [];
    const merged=[];
    for(const original of saved){
      if(!['user','bot'].includes(original?.role)||typeof original.text!=='string')continue;
      const message={...original};
      const prev=merged.at(-1);
      if(message.role==='bot'&&message.layoutVersion!==4&&prev?.role==='bot'&&
        (prev._joined||prev.layoutVersion!==4&&isStandaloneHeading(prev.text))&&
        detailLead.test(message.text)){
        prev.text+='\n'+message.text;
        prev._joined=true;
        prev.layoutVersion=4;
      }else merged.push(message);
    }
    return merged.flatMap(m=>{
      delete m._joined;
      return m.role==='bot'&&m.layoutVersion!==4
        ?splitReply(m.text).map(text=>({...m,text,segmented:true,layoutVersion:4})):[m];
    }).slice(-50);
  }
  function normalizeOptions(input) {
    const c = {...DEFAULTS,webhookUrl:defaultWebhook,...input};
    c.botId=String(c.botId||'default').replace(/[^a-zA-Z0-9_-]/g,'-').slice(0,80)||'default';
    c.color=/^#[0-9a-f]{6}$/i.test(c.color)?c.color:DEFAULTS.color;
    c.position=c.position==='left'?'left':'right';
    c.webhookUrl=safeEndpoint(c.webhookUrl);
    c.timeoutMs=Math.min(180000,Math.max(1000,Number(c.timeoutMs)||DEFAULTS.timeoutMs));
    c.maxLength=Math.min(4000,Math.max(1,Number(c.maxLength)||DEFAULTS.maxLength));
    c.suggestions=Array.isArray(c.suggestions)?c.suggestions.filter(x=>typeof x==='string'&&x.trim()).slice(0,6):[];
    return c;
  }
  function init(options={}) {
    if(!document.body) throw new Error('Gọi EmbedChat.init sau khi DOM sẵn sàng.');
    const c=normalizeOptions(options);
    if(instances.has(c.botId)) return instances.get(c.botId);
    const host=document.createElement('div');
    host.dataset.embedChat=c.botId;host.dataset.side=c.position;host.style.setProperty('--ec-color',c.color);
    const shadow=host.attachShadow({mode:'open'});
    const style=document.createElement('style');
    if(c.styleNonce)style.nonce=c.styleNonce;
    style.textContent=CSS;shadow.append(style);
    const container=document.createElement('div');
    container.innerHTML=`
      <section class="panel" role="region" aria-label="Chatbot" hidden>
        <header class="header"><div class="avatar">${icon.robot}</div><div class="surface"><strong class="title"></strong><div class="status"><span class="status-dot"></span><span class="subtitle"></span></div></div>
        <button class="action reset" aria-label="Cuộc trò chuyện mới" title="Cuộc trò chuyện mới">${icon.reset}</button><button class="action close" aria-label="Đóng chat" title="Đóng chat">${icon.close}</button></header>
        <div class="body" role="log" aria-live="polite" aria-relevant="additions"><p class="date">Hôm nay</p><div class="messages"></div><div class="suggestions"></div></div>
        <footer class="footer"><form class="composer"><textarea rows="1" aria-label="Tin nhắn"></textarea><button class="send" aria-label="Gửi tin nhắn" disabled>${icon.send}</button></form><div class="footnote"></div></footer>
      </section><button class="launcher" aria-label="Mở trợ lý AI" aria-expanded="false">${icon.chat}</button>`;
    shadow.append(container);document.body.append(host);
    const $=sel=>container.querySelector(sel);
    const panel=$('.panel'),launcher=$('.launcher'),body=$('.body'),messages=$('.messages'),suggestions=$('.suggestions'),textarea=$('textarea'),submit=$('.send');
    $('.title').textContent=c.title;$('.subtitle').textContent=c.subtitle;$('.footnote').textContent=c.footnote;textarea.placeholder=c.placeholder;textarea.maxLength=c.maxLength;panel.setAttribute('aria-label',c.title);
    if(!c.footnote) $('.footnote').hidden=true;
    const key='embedchat:v1:'+c.botId+':'+(c.webhookUrl||'custom');
    const storage=()=>c.persist?localStorage:sessionStorage;
    const saved=readStorage(storage,key);
    let sessionId=typeof saved?.sessionId==='string'&&/^[a-zA-Z0-9_-]{16,100}$/.test(saved.sessionId)?saved.sessionId:id();
    let history=c.persist?restoreHistory(saved?.history):[];
    let busy=false,controller=null,version=0,disposed=false,errorEl=null,typingEl=null;
    const persist=()=>writeStorage(storage,key,{sessionId,...(c.persist?{history:history.slice(-50)}:{})});
    persist();
    function scroll(){body.scrollTop=body.scrollHeight;}
    function appendText(node,value){
      // Only HTTP(S) links are created; all other content stays inert text.
      const re=/(https?:\/\/[^\s<>"']+)/gi;let last=0;
      for(const match of value.matchAll(re)){
        node.append(document.createTextNode(value.slice(last,match.index)));
        let url=match[0].replace(/[.,;!?\])]+$/,'');
        const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.textContent=url;node.append(a);
        node.append(document.createTextNode(match[0].slice(url.length)));last=match.index+match[0].length;
      }
      node.append(document.createTextNode(value.slice(last)));
    }
    function appendReply(node,value){
      for(const token of replyTokens(value)){
        if(token.type==='strong'){
          const el=document.createElement('strong');el.textContent=token.text;node.append(el);
        }else if(token.type==='link'){
          const a=document.createElement('a');a.href=token.url;a.target='_blank';a.rel='noopener noreferrer';a.textContent=token.text;node.append(a);
        }else node.append(document.createTextNode(token.text));
      }
    }
    function renderMessage(m,copy=true){
      const el=document.createElement('div');el.className='msg '+m.role;
      if(m.role==='bot'){const avatar=document.createElement('div');avatar.className='mini';avatar.innerHTML=icon.robot;avatar.setAttribute('aria-hidden','true');el.append(avatar);}
      const content=document.createElement('div');content.className='message-content';
      const bubble=document.createElement('div');bubble.className='bubble';if(m.role==='bot')appendReply(bubble,m.text);else appendText(bubble,m.text);
      const meta=document.createElement('div');meta.className='meta';meta.append(document.createTextNode(m.role==='bot'?'Trợ lý · '+m.time:m.time));
      if(copy&&m.role==='bot'&&navigator.clipboard){const b=document.createElement('button');b.className='copy';b.type='button';b.title='Sao chép';b.setAttribute('aria-label','Sao chép câu trả lời');b.innerHTML=icon.copy;b.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(m.text);b.title='Đã sao chép';b.setAttribute('aria-label','Đã sao chép câu trả lời');}catch{b.title='Không thể sao chép';}});meta.append(b);}
      content.append(bubble,meta);el.append(content);messages.append(el);scroll();
    }
    function add(role,text){const m={role,text,time:timestamp(),...(role==='bot'?{segmented:true,layoutVersion:4}:{})};history.push(m);renderMessage(m);persist();}
    function renderSuggestions(){suggestions.replaceChildren();suggestions.hidden=history.some(m=>m.role==='user')||!c.suggestions.length;for(const value of c.suggestions){const b=document.createElement('button');b.type='button';b.className='chip';b.textContent=value;b.addEventListener('click',()=>{send(value);});suggestions.append(b);}}
    function renderAll(){messages.replaceChildren();for(const m of history)renderMessage(m);if(!history.length)add('bot',String(c.welcome));renderSuggestions();scroll();}
    function controls(){submit.disabled=busy||!textarea.value.trim();textarea.style.height='auto';textarea.style.height=Math.min(110,textarea.scrollHeight)+'px';}
    function open(){if(disposed)return;panel.hidden=false;launcher.setAttribute('aria-expanded','true');launcher.setAttribute('aria-label','Đóng trợ lý AI');launcher.innerHTML=icon.close;scroll();if(matchMedia('(pointer:fine)').matches)textarea.focus();}
    function close(){panel.hidden=true;launcher.setAttribute('aria-expanded','false');launcher.setAttribute('aria-label','Mở trợ lý AI');launcher.innerHTML=icon.chat;launcher.focus();}
    function showTyping(){typingEl=document.createElement('div');typingEl.className='msg bot';typingEl.setAttribute('aria-label','Trợ lý đang trả lời');typingEl.innerHTML='<div class="mini">'+icon.robot+'</div><div class="bubble typing"><span></span><span></span><span></span></div>';messages.append(typingEl);scroll();}
    function clearTransient(){if(errorEl)errorEl.remove();if(typingEl)typingEl.remove();errorEl=null;typingEl=null;}
    function showError(message,retry){errorEl=document.createElement('div');errorEl.className='error';errorEl.setAttribute('role','alert');errorEl.append(document.createTextNode(message));if(retry){const b=document.createElement('button');b.type='button';b.textContent='Thử lại';b.addEventListener('click',retry);errorEl.append(document.createElement('br'),b);}messages.append(errorEl);scroll();}
    async function call(payload,signal){
      if(typeof c.transport==='function')return c.transport(payload,signal);
      if(!c.webhookUrl)throw new Error('Chưa cấu hình Webhook URL của n8n.');
      const json=c.requestFormat==='json';
      const response=await fetch(c.webhookUrl,{method:'POST',mode:'cors',credentials:'omit',redirect:'error',headers:json?{'Content-Type':'application/json'}:{},body:json?JSON.stringify(payload):new URLSearchParams(payload),signal});
      if(!response.ok){if(response.status===429)throw new Error('Đang có quá nhiều yêu cầu. Vui lòng thử lại sau.');if(response.status===404)throw new Error('Không tìm thấy webhook. Kiểm tra URL và trạng thái Publish/Active.');throw new Error('Webhook phản hồi HTTP '+response.status+'.');}
      const raw=await response.text();
      try{return JSON.parse(raw);}catch{if(c.allowTextResponse===true&&!response.headers.get('content-type')?.includes('text/html'))return raw;throw new Error('Webhook phải trả về JSON chứa answer hoặc output.');}
    }
    async function send(value, retryPayload=null){
      if(disposed||busy)return false;
      const message=String(value??'').trim();
      if(!message||message.length>c.maxLength)return false;
      clearTransient();
      if(!retryPayload){add('user',message);textarea.value='';renderSuggestions();}
      busy=true;controls();showTyping();
      const payload=retryPayload||{message,sessionId,botId:c.botId,requestId:id()};
      const ticket=++version;
      controller=new AbortController();
      const requestController=controller;
      let timer;let timedOut=false;
      const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{timedOut=true;requestController.abort();reject(new Error('Quá thời gian chờ phản hồi.'));},c.timeoutMs);});
      try{
        const response=await Promise.race([call(payload,requestController.signal),timeout]);
        if(ticket!==version||disposed)return false;
        const answer=extractReply(response);if(!answer)throw new Error('Workflow không trả về nội dung câu trả lời.');
        const parts=splitReply(answer.slice(0,40000));
        if(!parts.length)throw new Error('Workflow không trả về nội dung câu trả lời.');
        clearTransient();
        for(const part of parts)add('bot',part);
        return true;
      }catch(e){
        if(ticket!==version||disposed)return false;
        clearTransient();
        const msg=timedOut?'Quá thời gian chờ phản hồi.':e instanceof TypeError?'Không thể kết nối. Kiểm tra mạng, HTTPS và CORS.':String(e?.message||'Đã xảy ra lỗi.').slice(0,240);
        showError(msg,()=>send(message,payload));return false;
      }finally{clearTimeout(timer);if(ticket===version&&!disposed){busy=false;controller=null;controls();scroll();}}
    }
    function reset(){version++;controller?.abort();controller=null;busy=false;clearTransient();sessionId=id();history=[];textarea.value='';renderAll();persist();controls();}
    function destroy(){disposed=true;version++;controller?.abort();host.remove();instances.delete(c.botId);}
    launcher.addEventListener('click',()=>panel.hidden?open():close());$('.close').addEventListener('click',close);$('.reset').addEventListener('click',reset);
    textarea.addEventListener('input',controls);textarea.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();send(textarea.value);}});
    $('.composer').addEventListener('submit',e=>{e.preventDefault();send(textarea.value);});
    container.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden){e.stopPropagation();close();}});
    const api=Object.freeze({open,close,send,reset,destroy,getSessionId:()=>sessionId});
    instances.set(c.botId,api);renderAll();controls();if(c.autoOpen)open();return api;
  }
  window.EmbedChat=Object.freeze({version:'1.1.4',init,get:botId=>instances.get(botId||'default')});
  if(currentScript?.src && currentScript.dataset.manual!=='true'){
    const d=currentScript.dataset;
    const mount=()=>{let suggestions=[];try{suggestions=JSON.parse(d.suggestions||'[]');}catch{}
      init({webhookUrl:d.webhook||defaultWebhook,botId:d.botId||DEFAULTS.botId,title:d.title||DEFAULTS.title,subtitle:d.subtitle||DEFAULTS.subtitle,welcome:d.welcome||DEFAULTS.welcome,color:d.color||DEFAULTS.color,position:d.position,placeholder:d.placeholder||DEFAULTS.placeholder,suggestions,timeoutMs:d.timeoutMs,persist:d.persist==='true',autoOpen:d.autoOpen==='true',requestFormat:d.requestFormat||DEFAULTS.requestFormat,styleNonce:currentScript.nonce||undefined});};
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
  }
})();
