import {api,kv} from 'sdk';
export const owner=0;
export const get=k=>kv.get(k,{consistent:true});
export const button=(text,callback_data)=>({text,callback_data});
export function check(ok,msg='操作已过期，请重新打开菜单'){if(!ok)throw Error(msg)}
export const group=chat=>['group','supergroup'].includes(chat?.type);
export const privileged=x=>['creator','administrator'].includes(x?.status);
export const can=(x,k)=>x?.status==='creator'||(x?.status==='administrator'&&x[k]===true);
export const member=(chat_id,user_id)=>api.getChatMember({chat_id,user_id});
export const enabled=async uid=>{
 if(uid===owner)return true;
 const k='access:'+uid,x=await get(k);
 if(x)return x==='allow';
 if(!await get('public')&&!await get('groups:'+uid))return false;
 if(await kv.add(k,'allow')){await kv.incr('registered');return true}
 return await get(k)==='allow'
};
export async function rights(g,u,perm='can_delete_messages'){
 const [user,self]=await Promise.all([member(g,u),api.getMe({}).then(bot=>member(g,bot.id))]);
 check(can(user,perm),'你缺少该群对应权限。');check(can(self,perm),'机器人缺少该群对应权限。');
 return {user,self}
}
export const send=(chat_id,text,rows=[])=>api.sendMessage({chat_id,text,link_preview_options:{is_disabled:true},...(rows.length?{reply_markup:{inline_keyboard:rows}}:{})});
export async function change(key,old,value,ttl){
 const ok=await kv.compareAndSwap(key,old,value,...(ttl?[{ttl}]:[]));
 check(ok.ok,'设置已在另一处更新，请刷新后再操作。')
}
