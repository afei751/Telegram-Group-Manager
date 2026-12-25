import {api,kv,tasks} from 'sdk';
import {get,send,check} from './base.js';
import {now,log} from './growth.js';
const local=t=>(t+28800)%86400;
const sec=t=>Number(t.slice(0,2))*3600+Number(t.slice(3))*60;
export function active(c,t=now()){
 if(!c.native||!c.night||c.mode!=='delete')return false;
 const [a,b]=c.night.split('-').map(sec),n=local(t);
 const day=Math.floor((t+28800)/86400)-(a>b&&n<b?1:0);
 return (c.days||'1234567').includes(String((day+3)%7+1))&&(a<b?n>=a&&n<b:n>=a||n<b)
}
const enqueue=(g,delay)=>tasks.enqueue('timer',{kind:'curfew',g},{delay});
const fields=['can_send_messages','can_send_audios','can_send_documents','can_send_photos','can_send_videos','can_send_video_notes','can_send_voice_notes','can_send_polls','can_send_other_messages','can_add_web_page_previews'];
const set=(g,p)=>api.setChatPermissions({chat_id:g,permissions:p,use_independent_chat_permissions:true});
async function schedule(g,c,t){
 if(!c.native||!c.night||c.mode!=='delete')return;
 const delay=Math.min(...c.night.split('-').map(x=>(sec(x)-local(t)+86400)%86400||86400));
 const k='night36:'+g+':'+(t+delay);
 if(!await kv.add(k,1,{ttl:delay+30}))return;
 try{await enqueue(g,delay)}catch(e){await kv.delete(k);throw e}
 for(const offset of [45,180,900])if(delay+offset<=86400)await enqueue(g,delay+offset).catch(()=>{})
}
async function read(g){
 const p=(await api.getChat({chat_id:g})).permissions;
 check(p&&typeof p==='object','无法读取群默认权限');return p
}
async function retry(g){
 const key='nightRetry:'+g+':'+Math.floor(now()/60);
 if(await kv.add(key,1,{ttl:120}))await enqueue(g,65)
}
export async function syncNight(g,manual=''){
 const guard='nightBusy:'+g;
 if(!await kv.add(guard,1,{ttl:30})){
 if(manual)throw Error('正在核实群权限，稍后请刷新');
 await enqueue(g,35);return
 }
 try{
 const c=await get('group:'+g);if(!c)return;
 const k='nightLock:'+g,old=await get(k),t=now(),on=manual==='start'||(manual!=='restore'&&active(c,t)&&!await get('early:'+g));
 if(!on&&old){
 // Restore before attempting any future scheduling.
 const current=await read(g);
 check(old.original?.can_send_messages===true,'缺少原始发言权限，请人工核实');
 if(manual==='restore'&&active(c,t)){
 const end=sec(c.night.split('-')[1]);await kv.set('early:'+g,1,{ttl:(end-local(t)+86400)%86400||1})
 }
 const target={...current};
 for(const f of fields){
 if(current[f]===true)continue;
 if(old.original[f]===true)target[f]=true;
 else if(!(f in old.original))delete target[f]
 }
 if(fields.some(f=>!!target[f]!==!!current[f]))await set(g,target);
 const verified=await read(g);
 check(verified.can_send_messages===true,'群聊仍未开放，已保留权限备份');

 if(!old.notified){
 const msg='☀️ 宵禁已结束，现在又可以开始聊天了！';
 await send(g,msg);
 await kv.set(k,{...old,notified:true})
 }
 check(fields.every(f=>!target[f]||verified[f]===true),'发言已恢复，部分媒体权限未恢复，已保留备份');
 await kv.delete(k);
 await schedule(g,c,t).catch(()=>retry(g).catch(()=>{}));
 return '已核实，群聊已开放。'
 }
 if(!on&&manual==='restore'){
 const p=await read(g);
 await schedule(g,c,t).catch(()=>retry(g).catch(()=>{}));
 check(p.can_send_messages===true,'当前仍禁止发言，找不到宵禁备份。请在群管理 → 权限中开启发送消息。');
 return '群聊已开放，无待恢复的宵禁。'
 }
 await schedule(g,c,t);
 if(!on||old)return;
 const current=await read(g);
 check(current.can_send_messages===true,'原群聊已关闭，未接管');
 const locked={...current};for(const f of fields)locked[f]=false;
 if(!await kv.add(k,{original:current,locked,started:t}))return;
 await set(g,locked);
 check(!(await read(g)).can_send_messages,'群聊仍开放，未确认宵禁');
 await send(g,c.nightText||'🌙 宵禁开始，暂停群聊。预计 '+c.night.split('-')[1]+' 恢复。')
 }catch(e){
 await log(g,0,'宵禁异常 '+String(e.message).slice(0,90)).catch(()=>{});
 const n=await kv.incr('nightFailures:'+g+':'+Math.floor(now()/3600),1,{ttl:7200}).catch(()=>99);
 if(n<=5)await retry(g).catch(()=>{});
 throw e
 }finally{await kv.delete(guard)}
}
