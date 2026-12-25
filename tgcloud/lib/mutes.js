async function load(g){
 const k=key(g);
 let old=await get(k);
 if(!old){
 const seed={};
 for(const [t,uid,w] of await get('events:'+g)||[]){
 if(!uid||seed[uid])continue;
 if(oldReasons[w]||/^管理员 \d+ 永久禁言$/.test(w))seed[uid]=[t,oldReasons[w]||'管理员手动禁言',0]
 }
 await kv.add(k,seed);old=await get(k)
 }
 return old
}
import {kv} from 'sdk';
import {get,check,button as B,member} from './base.js';
import {now} from './growth.js';
const key=g=>'mutelist:'+g;
const unknown='原因未知';
const oldReasons={'永久禁言 join':'入群验证未通过','永久禁言 strikes':'广告处罚','永久禁言 actions':'过滤规则禁言','频繁入群，限制 24 小时':'频繁入群'};
export const isMuted=x=>x?.status==='restricted'&&x.is_member===true&&x.can_send_messages===false&&!x.user?.is_bot;
export async function record(g,uid,why='',until=0,keep=false,time=now()){
 const k=key(g);
 for(let i=0;i<6;i++){
 const old=await load(g),next={...(old||{})};
 if(keep&&next[uid]||!why&&!next[uid])return;
 if(why)next[uid]=[time,why,until];else delete next[uid];
 if((await kv.compareAndSwap(k,old,next)).ok)return
 }
 throw Error('名单正在更新，请刷新')
}
export async function syncEvent(m){
 const g=m.chat.id,x=m.new_chat_member,u=x.user?.id;
 if(!u||(!isMuted(x)&&!isMuted(m.old_chat_member))||!await get('group:'+g))return;
 if(isMuted(x))await record(g,u,m.from?.is_bot?unknown:'群内管理员操作，未提供原因',x.until_date||0,!!m.from?.is_bot,m.date||now());
 else await record(g,u)
}
const stamp=t=>new Date((t+28800)*1000).toISOString().slice(0,16).replace('T',' ');
export async function listing({g,id,c,groups,opt,show,back,retry=true}){
 const k=key(g);
 const old=await load(g);
 const entries=Object.entries(old||{}).reverse().sort((a,b)=>b[1][0]-a[1][0]);
 const b=(s,p)=>B(s,'mutes:'+id+':'+c.rev+':'+p);
 const page=Math.max(0,Math.min(Number(opt)||0,Math.ceil(entries.length/5)-1));
 const slice=entries.slice(page*5,page*5+5);
 const states=await Promise.all(slice.map(([uid])=>member(g,+uid).catch(()=>null)));
 const lines=[],rows=[],next={...old};
 for(let i=0;i<slice.length;i++){
 const [uid,[t,why,until]]=slice[i],x=states[i];
 if(!x||x.user?.id!==+uid){lines.push('ID '+uid+' · 暂时无法核实');continue}
 if(!isMuted(x)){delete next[uid];continue}
 const name=[x.user.first_name,x.user.last_name,x.user.username?'@'+x.user.username:''].filter(Boolean).join(' ').replace(/[\r\n]/g,' ').slice(0,50)||uid;
 const end=x.until_date||0;
 if(end!==until)next[uid]=[now(),unknown,end];
 const n=rows.length+1;
 lines.push(n+'. '+name+' · '+uid+'\n'+next[uid][1]+' · '+(end?'至 '+stamp(end):'永久'));
 rows.push([B('解除禁言 '+n+' · '+name.slice(0,22),'release:'+id+':'+c.rev+':'+uid)])
 }
 if(JSON.stringify(next)!==JSON.stringify(old))await kv.compareAndSwap(k,old,next);
 if(retry&&!lines.length&&Object.keys(next).length)return listing({g,id,c,groups,opt,show,back,retry:false});
 const nav=[];if(page>0)nav.push(b('上一页',page-1));nav.push(b('刷新',page));if(entries.length>(page+1)*5)nav.push(b('下一页',page+1));
 return show(groups[id]+' · 禁言名单 · 第 '+(page+1)+' 页\n仅列已记录成员，时间为北京时间。\n\n'+(lines.join('\n\n')||(Object.keys(next).length?'本页记录已更新，请刷新。':'暂无已记录的禁言成员。')),[...rows,nav,...back])
}
export async function lookup(g,uid){return (await get(key(g)))?.[uid]}
