import {idQuery} from './afei.js';
import {grow,fingerprint,log,kinds} from './growth.js';
import {quiet,mute} from './extra.js';
import {publish} from './content.js';
import {arrival,cleanup,night,gated,reply,warning} from './extra.js';
import {api,kv} from 'sdk';
import {member,privileged,send} from './base.js';
export const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/[\u200b-\u200f\u2060\ufeff]/g,'');
export function match(m,c){
 const raw=m.text||m.caption||'',t=normalize(raw);
 const urls=(m.entities||m.caption_entities||[]).filter(e=>['url','text_link'].includes(e.type));
 const combined=t+' '+urls.map(e=>normalize(e.url||'')).join(' ');
 if(c.words.some(w=>c.exact?t===w:combined.includes(w)))return 'word';
 const destinations=[...urls.map(e=>e.url||raw.slice(e.offset,e.offset+e.length)),...(t.match(/(?:https?:\/\/|www\.|t\.me\/|telegram\.me\/)[^\s]+/gi)||[])];
 const safe=destinations.length&&destinations.every(v=>c.domains?.includes(normalize(v).replace(/^https?:\/\//,'').split(/[/?#]/)[0]));
 if(c.mentions&&kinds(m).includes('提及'))return 'mention';
 if(c.links&&!safe&&(urls.length||/(?:https?:\/\/|www\.|\bt\.me\/|telegram\.me\/)/i.test(t)))return 'link';
 if(c.forward&&m.forward_origin)return 'forward';
 return ''
}
export const day=()=>Math.floor(Date.now()/86400000);
export const metric=(id,k)=>'count:'+id+':'+day()+':'+k;
export const inc=(id,k)=>kv.incr(metric(id,k),1,{ttl:172800});
export async function filter(m,c,edited){
 const g=m.chat.id,u=m.from?.id;
 if(c.mode==='off'||m.sender_chat||m.is_automatic_forward)return;
 const active=c.mode==='delete';
 const remove=async()=>{
 const current=await kv.get('group:'+g,{consistent:true});
 if(current?.rev!==c.rev||current?.mode!=='delete')return false;
 try{await api.deleteMessage({chat_id:g,message_id:m.message_id})}
 catch{await inc(g,'failed');return false}
 await inc(g,'removed');return true
 };
 if(m.new_chat_members||m.left_chat_member){
 if(m.left_chat_member&&!edited)await kv.delete('arrival:'+g+':'+m.left_chat_member.id);
 if(edited)return;
 if(active&&(m.new_chat_members?c.cleanIn:c.cleanOut)&&await kv.add('service:'+g+':'+m.message_id,1,{ttl:86400}))await remove();
 if(m.new_chat_members){
 if(active)for(const user of m.new_chat_members)await arrival(g,user,c);
 if(!active&&c.welcome&&!night(c.night)&&m.new_chat_members.some(x=>!x.is_bot)&&await kv.add('welcome:'+g,1,{ttl:30})){
 const res=await publish(g,c.welcome,c.welcomeButtons,m.new_chat_members[0],m.chat.title);
 if(active&&(c.cleanIn||c.join))await cleanup(g,res?.message_id)
 }
 }
 return
 }
 if(!u||m.from.is_bot||m.pinned_message||m.group_chat_created||m.supergroup_chat_created||m.migrate_to_chat_id||m.migrate_from_chat_id||m.forum_topic_created)return;
 const respond=async()=>{if(!edited&&(c.auto?.length||c.replies?.length||c.rich?.length||idQuery(m.text||'')||/^\/id\b/i.test(m.text||'')))await reply(m,c)};
 if(c.white?.includes(u))return respond();
 const sleeping=!c.native&&quiet(c);
 const restricted=active&&await gated(g,u,c);
 let why=sleeping?'night':restricted?'gate':match(m,c);
 if((!why||['link','mention','forward'].includes(why))&&active&&c.growth&&kinds(m).length&&await grow(m,c,edited,false))why='growth';
 if(!why&&c.repeat&&!edited){
 const body=normalize(m.text||m.caption||'').replace(/\s+/g,'');
 const file=(m.photo?.at(-1)||m.document||m.video||m.sticker||m.animation)?.file_unique_id;
 if(file||body.length>=10){
 const k='dup:'+g+':'+u+':'+fingerprint(file||body),t=Math.floor(Date.now()/1000);
 for(let i=0;i<3;i++){
 const old=await kv.get(k,{consistent:true}),a=(old||[]).filter(([v])=>v>t-600);
 if(a.some(([,v])=>v===m.message_id))break;
 a.push([t,m.message_id]);
 if((await kv.compareAndSwap(k,old,a.slice(-3),{ttl:600})).ok){if(a.length>=3)why='repeat';break}
 }
 }
 }
 if(!why&&c.flood&&!edited&&!m.media_group_id){
 const window=Math.floor((m.date||Date.now()/1000)/10);
 if(await kv.add('flowmsg:'+g+':'+m.message_id,1,{ttl:60})&&await kv.incr('flow:'+g+':'+u+':'+window,1,{ttl:30})>5)why='flood'
 }
 if(!why){
 if(active&&c.growth&&m.text&&!edited&&!kinds(m).length&&(!c.everyone||!privileged(await member(g,u))))await grow(m,c,edited,true);
 return respond()
 }
 const x=await member(g,u);
 if(privileged(x)||!['member','restricted'].includes(x.status))return;
 if(!await kv.add('hit:'+g+':'+m.message_id+':'+(edited?m.edit_date||0:0),1,{ttl:86400}))return;
 await inc(g,why);
 if(!active)return;
 const action=c.actions?.[why]||'默认';
 await log(g,u,why+' '+action);
 if(action==='记录'||!await remove())return;
 if(action==='提醒'){if(await kv.add('tip:'+g+':'+u,1,{ttl:60})){const res=await send(g,'消息已撤回，请遵守群规。');await cleanup(g,res.message_id)}return}
 if(action==='禁言')return mute(g,u,'actions',c.epoch||0,'命中规则 · '+({word:'关键词',link:'链接',mention:'提及',forward:'转发',repeat:'重复消息',flood:'刷屏'}[why]||why));
 if((action==='广告'||action==='默认'&&['word','link','forward','mention'].includes(why)&&(!c.adOnly||why==='word'))&&c.strikes&&await kv.add('penalty:'+g+':'+m.message_id,1,{ttl:86400}))await warning(g,m.from,c)
}
