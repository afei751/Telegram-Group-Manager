import {kv,api} from 'sdk';
import {get,send,check,member,privileged,change} from './base.js';
export const now=()=>Math.floor(Date.now()/1000);
export const types=['图片','视频','文件','链接','转发','提及','贴纸','语音'];
export const defaultRules={'图片':[3,20],'视频':[7,30],'文件':[15,50],'链接':[30,100],'转发':[30,100],'提及':[7,30]};
export const key=(g,u)=>'growth:'+g+':'+u;
export function parseRules(t){
 const rules={};
 for(const line of t.split('\n')){
 const [name,d,n,...rest]=line.trim().split(/\s+/);
 check(!rest.length&&types.includes(name)&&/^\d+$/.test(d)&&+d>=1&&+d<=365&&/^\d+$/.test(n)&&+n>=1&&+n<=3000,'示例：链接 30 100。范围 1–365 天、1–3000 条。');
 rules[name]=[+d,+n]
 }
 return rules
}
export function kinds(m){
 const t=m.text||m.caption||'',e=m.entities||m.caption_entities||[];
 return [m.photo&&'图片',(m.video||m.animation||m.video_note)&&'视频',m.document&&!m.animation&&'文件',m.forward_origin&&'转发',m.sticker&&'贴纸',(m.voice||m.audio)&&'语音',
 (/https?:|www\.|t\.me\//i.test(t)||e.some(x=>['text_link','url'].includes(x.type)))&&'链接',
 (/@\w+/.test(t)||e.some(x=>['mention','text_mention'].includes(x.type)))&&'提及'].filter(Boolean)
}
export const fresh=c=>({epoch:c.growthId||'0',times:[],open:[],recent:[]});
export function current(c,x){
 if(x&&x.epoch===(c.growthId||'0'))return x;
 return c.everyone?fresh(c):null
}
export function totals(c,x,t=now()){
 return Object.entries(c.growth||{}).map(([name,[d,n]])=>({name,d,n,num:x.times.filter(v=>v>t-d*86400&&v<=t).length,open:x.open.includes(name)}))
}
export function describe(c,x){
 if(!c.growth)return '未开启成长限制';
 if(!x)return '原有成员，保留原权限';
 return totals(c,x).map(v=>(v.open?'✅ ':'🔒 ')+v.name+' · 近 '+v.d+' 天 '+v.num+'/'+v.n+' 条').join('\n')+'\n达标即保留，不因潜水重新上锁。'
}
export function fingerprint(t){
 let h=0;for(const ch of t)h=(Math.imul(h,31)+ch.codePointAt(0))|0;
 return h
}
export function advance(c,x,t,body){
 const text=body.normalize('NFKC').toLowerCase().replace(/[\s\u200b-\u200f]/g,'');
 if((text.match(/[\p{L}\p{N}]/gu)||[]).length<(c.minLen||3)||text.startsWith('/'))return;
 const last=x.times.at(-1)||0,hash=fingerprint(text);
 if(t-last<(c.cool||30)||x.recent.some(([v,h])=>v>t-600&&h===hash))return;
 const day=Math.floor((t+28800)/86400);
 if(x.times.filter(v=>Math.floor((v+28800)/86400)===day).length>=(c.daily||20))return;
 x.times=x.times.filter(v=>v>t-365*86400).slice(-2999);x.times.push(t);
 x.recent=x.recent.filter(([v])=>v>t-600).slice(-99);x.recent.push([t,hash]);
 const gained=totals(c,x,t).filter(v=>!v.open&&v.num>=v.n).map(v=>v.name);
 x.open.push(...gained);return gained
}
export async function grow(m,c,edited,commit){
 if(!c.growth||c.mode!=='delete')return false;
 const g=m.chat.id,u=m.from.id,k=key(g,u),old=await get(k),x=current(c,old);
 if(!x)return false;
 const blocked=kinds(m).some(name=>c.growth[name]&&!x.open.includes(name));
 if(!commit)return blocked;
 if(edited||blocked||!m.text||m.forward_origin||kinds(m).length)return false;
 const data=JSON.parse(JSON.stringify(x)),gained=advance(c,data,now(),m.text);
 if(!gained||!await kv.add('growmsg:'+g+':'+m.message_id,1,{ttl:86400}))return false;
 if((await kv.compareAndSwap(k,old,data)).ok&&gained.length&&c.unlockNotify)
 await api.sendMessage({chat_id:g,text:'已解锁：'+gained.join('、'),reply_parameters:{message_id:m.message_id},disable_notification:true});
 return false
}
export async function adjust(g,c,t,verified){
 const [id,op,...args]=t.split(/\s+/),u=Number(id);
 check(/^[1-9]\d*$/.test(id)&&Number.isSafeInteger(u),'请输入成员数字 ID');
 const who=verified||await member(g,u);
 check(!privileged(who)&&['member','restricted'].includes(who.status)&&!who.user?.is_bot,'仅限本群普通成员');
 const k=key(g,u),old=await get(k),x=current(c,old)||fresh(c);
 if(!op)return describe(c,current(c,old));
 const next=JSON.parse(JSON.stringify(x));
 if(op==='重置')Object.assign(next,fresh(c));
 else if(op==='解锁'||op==='锁定'){
 const fields=args.length?args:Object.keys(c.growth);
 check(fields.every(v=>types.includes(v)&&c.growth[v]),'请输入已配置的类型');
 next.open=op==='解锁'?[...new Set([...x.open,...fields])]:Object.keys(c.growth).filter(v=>(!current(c,old)||x.open.includes(v))&&!fields.includes(v))
 }else if(op==='计数'){
 const n=Number(args[0]);check(Number.isInteger(n)&&n>=0&&n<=3000,'计数范围 0–3000');
 next.times=Array(n).fill(now());next.open=[...new Set([...next.open,...totals(c,next).filter(v=>v.num>=v.n).map(v=>v.name)])]
 }else throw Error('操作支持：重置、计数、解锁、锁定');
 await change(k,old,next);return describe(c,next)
}
export async function log(g,u,why){
 const k='events:'+g;
 for(let i=0;i<3;i++){
 const old=await get(k);
 if((await kv.compareAndSwap(k,old,[[now(),u,why],...(old||[])].slice(0,30),{ttl:2592000})).ok)return
 }
}
