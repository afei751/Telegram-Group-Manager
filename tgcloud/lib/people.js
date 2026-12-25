import {record,lookup} from './mutes.js';
import {api,kv} from 'sdk';
import {button as B,check,get,member,privileged} from './base.js';
import {adjust,log} from './growth.js';
import {enforce} from './settings.js';
const permissions='can_send_messages can_send_audios can_send_documents can_send_photos can_send_videos can_send_video_notes can_send_voice_notes can_send_polls can_send_other_messages can_add_web_page_previews can_react_to_messages can_edit_tag can_change_info can_invite_users can_pin_messages can_manage_topics'.split(' ');
const muted=x=>x.status==='restricted'&&x.can_send_messages===false;
const signature=x=>[x.status,x.until_date||0,...permissions.map(k=>+!!x[k])].join('.');
const index=(g,v)=>'handle:'+g+':'+v.toLowerCase();
export async function remember(g,user){
 if(!user?.username||user.is_bot)return;
 const k=index(g,user.username);
 if(await kv.get(k)!==user.id)await kv.set(k,user.id,{ttl:2592000})
}
export const help='转发该成员的一条原消息，或发送 @用户名、数字 ID。\n若转发隐藏身份，直接在本群回复其发言发送 /member，管理面板会发到私聊。';
const missing='未能核实本群成员。可在本群回复本人发言发送 /member。';
export async function manage({u,g,id,c,groups,m,text,input,pending,op,opt,access,show,back}){
 await enforce(g,access);
 const adminKey='person:'+u;
 let uid,expected='',action='',code='',token='',card;
 if(op==='release'){uid=Number(opt);code='free';check(await lookup(g,uid),'名单已更新，请刷新')}
 else if(op==='person'||['note','amount'].includes(pending?.field)){
 [token,code]=pending?[pending.token,pending.field==='note'?'noted':'number']:opt.split('.');
 card=await get(adminKey);
 check(card&&token===card.token&&card.g===g&&card.rev===c.rev,'成员面板已更新或超时，请重新定位');
 uid=card.uid;
 }else if(m.forward_origin){
 const f=m.forward_origin;
 check(f.type==='user'&&f.sender_user?.id&&!f.sender_user.is_bot,'转发来源隐藏或不是个人账号。请在本群回复其发言发送 /member。');
 uid=f.sender_user.id
 }else{
 const [target,...rest]=text.split(/\s+/);
 if(/^\d+$/.test(target)){uid=Number(target);action=rest.join(' ')}
 else{
 const a=target.match(/^(?:@|(?:https?:\/\/)?t\.me\/)?([a-zA-Z][a-zA-Z0-9_]{0,31})\/?$/i);
 check(a&&!rest.length,help);
 expected=a[1].toLowerCase();uid=await get(index(g,expected));
 check(uid,'本群尚未记录这个用户名。请转发他的新消息，或在群里回复他的发言发送 /member。')
 }
 }
 check(Number.isSafeInteger(uid)&&uid>0,missing);
 let who=await member(g,uid).catch(()=>null),user=who?.user;
 check(who&&user?.id===uid&&!user.is_bot&&!privileged(who)&&(who.status==='member'||who.status==='restricted'&&who.is_member===true),missing);
 check(!expected||user.username?.toLowerCase()===expected,'该用户名已变更，请重新转发成员消息或在群里回复 /member。');
 await remember(g,user).catch(()=>{});
 const label=groups[id]+'\n'+[user.first_name,user.last_name,user.username?'@'+user.username:''].filter(Boolean).join(' ')+' · ID '+uid;
 const fields=Object.keys(c.growth||{}),button=(s,k)=>B(s,'person:'+id+':'+c.rev+':'+token+'.'+k);
 const wasMuted=muted(who);
 const listButton=B('禁言名单','mutes:'+id+':'+c.rev+':0');
 if(wasMuted)await record(g,uid,'原因未知',who.until_date||0,true);
 if(op==='release'&&!wasMuted){await record(g,uid);return show('该成员已解除禁言。',[[listButton]])}
 const reason=wasMuted?(await lookup(g,uid))?.[1]:'';

 let noteText='';
 if(code==='note'||code==='noted'){
 check(card.action==='永久禁言'&&card.signature===signature(who),'成员状态已变更');
 if(code==='note'){
 await kv.set(input,{field:'note',g:id,r:c.rev,token},{ttl:120});
 return show(label+'\n请输入禁言原因（最多 60 字，群管理员可见）。',[[button('取消','view')]])
 }
 check(text.length<=60,'原因最多 60 字');noteText=text.replace(/\s+/g,' ');code='mute';await kv.delete(input)
 }
 if(code==='mute'||code==='free'){
 check(code==='mute'?who.status==='member':wasMuted,'成员状态已变化或存在其他限制，请重新查看。');
 token=String(await kv.incr('serial'));
 const action=code==='mute'?'永久禁言':'解除禁言';
 const partial=wasMuted&&permissions.some(k=>who[k]===true);
 await kv.set(adminKey,{g,uid,rev:c.rev,token,action,signature:signature(who),partial,noteText},{ttl:120});
 const note=code==='mute'?'直到管理员手动解除。':partial?'仅恢复文字发言，保留其他单独限制和期限。':'取消该成员的全部个人限制，恢复群默认权限。';
 return show(label+((reason||noteText)?'\n原因 · '+(reason||noteText):'')+'\n确认'+action+'？'+note+'\n保留广告次数和成长记录。',[[button('确认'+action,'apply'),button('取消','view')],...(code==='mute'?[[button('填写原因','note')]]:[])])
 }
 let done='';
 if(code==='apply'){
 check(card.signature===signature(who)&&['永久禁言','解除禁言'].includes(card.action),'成员权限已变动，请重新定位。');
 const lift=card.action==='解除禁言';
 check(lift?wasMuted:who.status==='member','成员状态已改变');
 const until=card.partial?who.until_date||0:0;
 check(!until||until>Math.floor(Date.now()/1000)+35,'原限制即将到期，请稍后刷新。');
 const p=Object.fromEntries(permissions.map(k=>[k,lift&&(!card.partial||k==='can_send_messages'||!!who[k])]));
 check(await kv.add('personDone:'+token,1,{ttl:900}),'已处理，请刷新');
 const ok=await api.restrictChatMember({chat_id:g,user_id:uid,permissions:p,use_independent_chat_permissions:true,until_date:until});
 check(ok===true,'未确认结果，请刷新成员状态');
 await kv.delete('reason:'+g+':'+uid);
 const k='challenge:'+g+':'+uid,quiz=await get(k);
 if(quiz&&(await kv.compareAndSwap(k,quiz,0,{ttl:1})).ok&&quiz.id)await api.deleteMessage({chat_id:g,message_id:quiz.id}).catch(()=>{});
 await log(g,uid,'管理员 '+u+' '+card.action);
 who=await member(g,uid);
 check(who?.user?.id===uid&&(lift?(who.status==='member'||who.status==='restricted'&&who.is_member&&who.can_send_messages===true):muted(who)),'已提交，请刷新核实成员状态');
 await record(g,uid,lift?'':(card.noteText?'手动 · '+card.noteText:'管理员手动禁言'));
 done=card.action
 }
 if(code==='count'){
 await kv.set(input,{field:'amount',g:id,r:c.rev,token},{ttl:600});
 return show(label+'\n输入 0–3000，替换有效发言计数，按今天补录。降低计数不收回已解锁权限。',[[button('取消','view')]])
 }
 if(code==='unlock'||code==='lock'){
 const verb=code==='unlock'?'解锁':'锁定';
 return show(label+'\n选择要'+verb+'的权限',[[button(verb+'全部',code+'All')],...fields.map((f,i)=>[button(verb+' '+f,code+i)]),[button('返回','view')]])
 }
 if(code==='number'){check(/^\d{1,4}$/.test(text)&&Number(text)<=3000,'请输入 0–3000');action='计数 '+text}
 if(code==='reset')action='重置';
 if(code==='clear')action='清警告';
 const a=code.match(/^(unlock|lock)(All|\d+)$/);
 if(a){check(a[2]==='All'||fields[a[2]]);action=(a[1]==='unlock'?'解锁':'锁定')+(a[2]==='All'?'':' '+fields[a[2]])}
 if(action&&code){
 token=String(await kv.incr('serial'));
 await kv.set(adminKey,{g,uid,rev:c.rev,token,action},{ttl:600});await kv.delete(input);
 return show(label+'\n确认执行「'+action+'」？仅影响此成员。',[[button('确认执行','yes'),button('取消','view')]])
 }
 if(code==='yes'){check(card.action&&await kv.add('personDone:'+token,1,{ttl:900}));action=card.action}
 check(!action||c.growth||action==='清警告','请先开启成长限制');
 const sk='ads:'+g+':'+uid;
 if(action==='清警告')await kv.set(sk,0);
 const state=await adjust(g,c,uid+(action&&action!=='清警告'?' '+action:''),who);
 if(action)await log(g,uid,'管理员 '+u+' '+action.slice(0,80));
 token=String(await kv.incr('serial'));
 await kv.set(adminKey,{g,uid,rev:c.rev,token},{ttl:600});await kv.delete(input);
 const status=muted(who)?(who.until_date?'禁言至 '+new Date((who.until_date+28800)*1000).toISOString().slice(0,16).replace('T',' ')+' 北京时间':'永久禁言'):who.status==='member'?'遵循群默认权限':'已有其他个人限制';
 return show(label+'\n个人状态 · '+status+(done?'\n已执行 · '+done:'')+'\n'+state+'\n广告次数 '+(await get(sk)??await get('strike:'+g+':'+uid+':'+(c.epoch||0))??0)+(action?'\n已执行 · '+action:''),[
 [ ...(muted(who)?[button('解除禁言','free')]:who.status==='member'?[button('禁言','mute')]:[]),button('刷新状态','view')],
 ...(fields.length?[[button('解锁权限','unlock'),button('锁定权限','lock')],[button('修改计数','count'),button('重置成长','reset')]]:[]),
 [button('清除警告','clear'),B('换个成员','input:'+id+':'+c.rev+':member')],[listButton],...back])
}
