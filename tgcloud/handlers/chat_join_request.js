import {api,kv} from 'sdk';
import {owner,get} from '../lib/base.js';
import {now,log} from '../lib/growth.js';
export default async function(m){
 if(!owner||!m.chat||!m.from)return;
 const g=m.chat.id,u=m.from.id,c=await get('group:'+g);
 if(!c?.anti||c.mode!=='delete'||c.white?.includes(u))return;
 const joins=(await get('rejoin:'+g+':'+u)||[]).filter(t=>now()-t<600);
 if(joins.length<2||!await kv.add('decline:'+g+':'+u+':'+m.date,1,{ttl:600}))return;
 await api.declineChatJoinRequest({chat_id:g,user_id:u});
 await log(g,u,'10 分钟内反复进群，已拒绝申请')
}
