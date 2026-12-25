import {syncEvent} from '../lib/mutes.js';
import {remember} from '../lib/people.js';
import {kv} from 'sdk';
import {arrival} from '../lib/extra.js';
import {owner,get,group} from '../lib/base.js';
export default async function(m){
 if(owner&&group(m.chat))await syncEvent(m);
 const active=x=>['member','creator','administrator'].includes(x.status)||(x.status==='restricted'&&x.is_member);
 if(owner&&group(m.chat)&&active(m.old_chat_member)&&active(m.new_chat_member)&&m.from&&!m.from.is_bot&&m.new_chat_member.status==='restricted')await kv.delete('reason:'+m.chat.id+':'+m.new_chat_member.user.id);
 if(owner&&group(m.chat)&&active(m.old_chat_member)&&!active(m.new_chat_member))await kv.delete('arrival:'+m.chat.id+':'+m.new_chat_member.user.id);
 if(owner&&group(m.chat)&&!active(m.old_chat_member)&&active(m.new_chat_member)){
 const c=await get('group:'+m.chat.id);
 if(c&&c.mode!=='off')await remember(m.chat.id,m.new_chat_member.user).catch(()=>{});
 if(c?.mode==='delete')await arrival(m.chat.id,m.new_chat_member.user,c)
 }
}
