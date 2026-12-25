import {idQuery,idText} from './afei.js';
import {record} from './mutes.js';
import {rules} from './templates.js';
import {publish,announce,request} from './content.js';
import {fresh,key as growthKey,log} from './growth.js';
import {syncNight,active} from './curfew.js';
export const quiet=c=>c.native?active(c):night(c.night);
async function welcome(g,user,c){
 if(!c.welcome||quiet(c)||!await kv.add('hello:'+g+':'+user.id,1,{ttl:30}))return;
 const res=await publish(g,c.welcome,c.welcomeButtons,user,c.title);
 if(c.mode==='delete'&&(c.welcomeTTL??(c.cleanIn||c.join?30:0)))await task({kind:'clean',g,id:res.message_id},c.welcomeTTL||30).catch(()=>{})
}
import {api,kv,tasks} from 'sdk';
import {get,member,privileged,send,button as B,check} from './base.js';
const now=()=>Math.floor(Date.now()/1000);
const cfg=g=>get('group:'+g);
const seconds=t=>Number(t.slice(0,2))*3600+Number(t.slice(3))*60;
const local=t=>(t+28800)%86400;
export function night(range,t=now()){
 if(!range)return false;
 const [a,b]=range.split('-').map(seconds),n=local(t);
 return a<b?n>=a&&n<b:n>=a||n<b
}
const task=(data,delay)=>tasks.enqueue('timer',data,{delay});
const clean=async(g,id)=>{if(id)try{await api.deleteMessage({chat_id:g,message_id:id})}catch{}};
export async function cleanup(g,id){if(id)await task({kind:'clean',g,id},30).catch(()=>{})}
export async function schedule(g,c){
 const stamp=now(),delta=(seconds(c.notice.time)-local(stamp)+86400)%86400||86400;
 await task({kind:'notice',g,token:c.notice.token,at:stamp+delta},delta)
}
const white=(c,u)=>c.white?.includes(u);
const key=(g,u)=>'challenge:'+g+':'+u;
const eligible=async(g,u)=> (await member(g,u)).status==='member';
export async function mute(g,u,kind,epoch,why){
 const c=await cfg(g);
 if((c?.epoch||0)!==epoch||c?.mode!=='delete'||white(c,u)||!c[kind]||!await eligible(g,u))return;
 try{
 await api.restrictChatMember({chat_id:g,user_id:u,permissions:{can_send_messages:false},until_date:0})
 }catch{await kv.incr('muteFail:'+g,1,{ttl:604800});return}
 await kv.set('reason:'+g+':'+u,kind);
 await record(g,u,why||'规则处罚');
 await log(g,u,'永久禁言 '+kind);
 await kv.incr('muted:'+g,1,{ttl:604800})
}
async function resolve(g,u,n,right,timeout=false){
 const k=key(g,u),p=await get(k);
 if(!p||p.n!==n)return false;
 if(!(await kv.compareAndSwap(k,p,0,{ttl:1})).ok)return false;
 try{if(!right||now()>=p.until)await mute(g,u,p.kind,p.epoch,(p.kind==='join'?'入群验证':'广告警告验证')+(now()>=p.until||timeout?'超时':'答错'));
 else if(p.kind==='join'){
 const c=await cfg(g);if(c?.mode==='delete'&&c.join&&(c.epoch||0)===p.epoch){
 const reason='reason:'+g+':'+u;
 if(await get(reason)==='join'){
 const who=await member(g,u);
 if(who.status==='restricted'&&who.until_date===0&&who.can_send_messages===false){
 const permissions=(await api.getChat({chat_id:g})).permissions;
 if(!permissions?.can_send_messages||await get('nightLock:'+g)){await log(g,u,'验证通过，请管理员核实禁言');return true}
 await api.restrictChatMember({chat_id:g,user_id:u,permissions,use_independent_chat_permissions:true})
 }
 await record(g,u);await kv.delete(reason)
 }
 await welcome(g,p.user||{id:u},c)
 }
 }}
 finally{await clean(g,p.id)}
 return true
}
export async function answer(m){
 const [,id,n,choice]=m.data.split(':'),g=m.message.chat.id,u=m.from.id;
 check(String(u)===id,'请由本人完成验证');
 const p=await get(key(g,u));
 check(p&&p.n===n&&p.id===m.message.message_id,'验证已结束');
 const pass=String(p.answer)===choice&&now()<p.until;
 check(await resolve(g,u,n,pass));
 return pass?'验证通过':'未通过验证'
}
async function quiz(g,user,kind,label,c){
 const u=user.id,k=key(g,u),n=String(await kv.incr('quizSeq'));
 const old=await get(k);
 const a=3+Math.floor(Math.random()*15),b=2+Math.floor(Math.random()*11),idx=Math.floor(Math.random()*4);
 const opts=[0,1,2,3].map(i=>B(String(a+b+i-idx),'quiz:'+u+':'+n+':'+i));
 const msg=await request('sendMessage',{chat_id:g,text:(user.first_name||String(u)).slice(0,45)+' · '+label+'\n120 秒内本人点击正确答案，答错或超时禁言。\n'+a+' + '+b+' = ?',reply_markup:{inline_keyboard:[opts,...(c.quizButtons||[])]}});
 const data={user,kind,n,epoch:c.epoch||0,id:msg?.message_id||0,until:now()+120,answer:idx};
 if(!(await kv.compareAndSwap(k,old,data,{ttl:3600})).ok)return clean(g,data.id);
 if(old)await clean(g,old.id);
 try{await task({kind:'timeout',g,u,n},120)}
 catch{await kv.compareAndSwap(k,data,0,{ttl:1});await clean(g,data.id)}
}
export async function arrival(g,user,c){
 if(!user||user.is_bot||white(c,user.id)||c.mode!=='delete')return;
 const u=user.id;
 if(!await kv.add('arrival:'+g+':'+u,1,{ttl:30}))return;
 const who=await member(g,u);
 if(privileged(who)||!['member','restricted'].includes(who.status))return;
 if(c.anti){
 const k='rejoin:'+g+':'+u,a=(await get(k)||[]).filter(t=>now()-t<600);a.push(now());await kv.set(k,a,{ttl:600});
 if(a.length>=3&&who.status==='restricted')return;
 if(a.length>=3){const end=now()+86400;await api.restrictChatMember({chat_id:g,user_id:u,permissions:{can_send_messages:false},until_date:end});await record(g,u,'频繁进群',end);await log(g,u,'频繁入群，限制 24 小时');return}
 }
 if(c.growth){
 const k=growthKey(g,u),x=await get(k);
 if(!x||x.epoch!==(c.growthId||'0'))await kv.compareAndSwap(k,x,fresh(c))
 }
 if(who.status==='restricted'&&(!c.join||await get('reason:'+g+':'+u)!=='join'))return;
 if(!c.join)await welcome(g,user,c);
 if(c.delay)await kv.set('wait:'+g+':'+u,1,{ttl:c.delay*60});
 if(c.join)await quiz(g,user,'join','入群验证'+(c.delay?' · 入群后 '+c.delay+' 分钟内发言将撤回':''),c)
}
export async function gated(g,u,c){
 if(c.delay&&await get('wait:'+g+':'+u))return true;
 if(c.join||c.strikes){
 const p=await get(key(g,u));
 if(p&&p.epoch===(c.epoch||0)&&c[p.kind]){if(p.until<now())await resolve(g,u,p.n,false);return true}
 }
 return false
}
export async function warning(g,user,c){
 const u=user.id;
 if(!c.strikes||white(c,u)||!await eligible(g,u))return;
 const sk='ads:'+g+':'+u;
 if(await get(sk)==null)await kv.add(sk,await get('strike:'+g+':'+u+':'+(c.epoch||0))||0);
 const count=await kv.incr(sk,1,...(c.expire?[{ttl:c.expire*86400}]:[]));
 if(count<3)return quiz(g,user,'strikes','广告警告 '+count+'/2',c);
 const k=key(g,u),old=await get(k);
 if(old&&(await kv.compareAndSwap(k,old,0,{ttl:1})).ok)await clean(g,old.id);
 return mute(g,u,'strikes',c.epoch||0,'广告累计第 '+count+' 次')
}
export async function timer(t){
 const {g,kind}=t;
 if(kind==='curfew')return syncNight(g);
 if(kind==='clean')return clean(g,t.id);
 if(kind==='timeout')return resolve(g,t.u,t.n,false,true);
 if(kind!=='notice')return;
 const c=await cfg(g);
 if(!c?.notice||c.notice.token!==t.token||!await kv.add('tick:'+g+':'+t.token+':'+t.at,1,{ttl:172800}))return;
 await schedule(g,c);
 if(c.mode!=='off'&&!quiet(c)&&now()-t.at<900&&(!c.week||c.week.includes(String((Math.floor((t.at+28800)/86400)+3)%7+1))))await announce(g,c,c.notice.body)
}
export async function reply(m,c){
 const g=m.chat.id,t=(m.text||'').trim();
 if(!t||m.forward_origin||m.sender_chat||quiet(c)||c.replyOff)return;
 const cmd=/^\/id(?:@(\w+))?$/i.exec(t);
 if(t.startsWith('/')&&!cmd)return;
 if(cmd?.[1]&&cmd[1].toLowerCase()!==(await api.getMe({})).username?.toLowerCase())return;
 const query=t.toLowerCase();
 const options=rules(c),personal=idQuery(t)||cmd;
 const exact=options.find(a=>!a.contains&&a.q.toLowerCase().split('|').includes(query));
 if(personal&&m.via_bot||exact?.off||personal&&options.some(a=>a.afei==='查id'&&a.off))return;
 const rule=exact||(personal?{body:idText,rows:[]}:null)||options.find(a=>!a.off&&a.contains&&a.q.toLowerCase().split('|').some(x=>x&&query.includes(x)));
 if(c.replyOff||!rule||!await kv.add('response:'+g+':'+m.message_id,1,{ttl:86400})||!await kv.add('limit:'+g+':'+m.from.id,1,{ttl:5}))return;
 return publish(g,rule.body,rule.rows,m.from,m.chat.title,true,m.message_id)
}
