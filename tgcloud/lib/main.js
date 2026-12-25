import {idQuery} from './afei.js';
import {record,listing} from './mutes.js';
import {manage,remember} from './people.js';
import {center,editor} from './templates.js';
import {panel} from './panel.js';
import {syncNight,active as nightActive} from './curfew.js';
import {capture,announce} from './content.js';
import {key,current,describe} from './growth.js';
import {answer} from './extra.js';
import {settings,enforce} from './settings.js';
import {api,kv} from 'sdk';
import {owner,get,button as B,check,group,privileged,member,can,enabled,rights,send,change} from './base.js';
import {normalize,filter,metric} from './rules.js';
const homeRow=[B('我的群组','list'),B('首页','home')];
const modes={observe:'仅观察',off:'已暂停',delete:'自动删除'};
const cfg=g=>'group:'+g;
const rev=async()=>String(await kv.incr('serial'));
const blank=()=>({mode:'observe',words:[],links:false,forward:false,flood:false,welcome:''});
const yes=b=>b?'✓ ':'○ ';
const adminHelp='/open YES 开放注册 · /close 关闭注册，保留老用户\n/diagnose 性能检测 · /stats 注册统计\n/access 管理说明\n/allow 数字ID 授权管理账号\n/deny 数字ID 停用管理账号（不会关闭群规则）';
async function bind(m,u){
 const g=m.chat.id;
 await rights(g,u);
 const old=await get(cfg(g));
 if(!old)await kv.add(cfg(g),{...blank(),rev:await rev()});
 const k='groups:'+u,prev=await get(k);
 const next={...(prev||{}),[g]:m.chat.title||String(g)};
 check(Object.keys(next).length<=50,'个人列表已达 50 个群，请先移除失效记录。');
 await change(k,prev,next);
 const me=await api.getMe({});
 await send(g,'已绑定，群管理员可私聊设置规则。',me.username?[[{text:'打开群助手',url:'https://t.me/'+me.username+'?start=panel'}]]:[])
}
async function manual(m,u,cmd){
 const g=m.chat.id,q=m.reply_to_message,del=cmd==='del';
 const perm=del?'can_delete_messages':'can_restrict_members';
 if(!can(await member(g,u),perm))return;
 check(q?.from?.id&&!q.sender_chat&&!q.from.is_bot&&q.chat?.id===g,'请回复普通成员的消息操作。');
 check(del||m.chat.type==='supergroup','限时禁言仅支持超级群。');
 const t=await member(g,q.from.id);
 check(t.status==='member','仅处理普通成员，不覆盖已有受限状态。');
 const n=await rev();
 await kv.set('pending:'+n,{g,u,target:q.from.id,msg:q.message_id,del},{ttl:120});
 await send(g,'仅发起人可确认 · 2 分钟有效\n'+(del?'删除所回复的一条消息':'禁言 10 分钟')+' · '+q.from.first_name+' ('+q.from.id+')',
 [[B('确认','act:'+n),B('取消','stop:'+n)]])
}
async function act(m){
 const [cmd,n]=m.data.split(':'),p=await get('pending:'+n);
 check(p&&m.from.id===p.u&&m.message.chat.id===p.g&&await enabled(p.u),'仅原操作者可用，或操作已过期');
 const {g,u,target,del}=p;
 if(p.broadcast){
 const auth=await rights(g,u),c=await get(cfg(g));check(c&&c.rev===p.rev);
 if(c.pin)check(can(auth.user,'can_pin_messages')&&can(auth.self,'can_pin_messages'),'需要置顶权限');
 check(await kv.add('used:'+n,1,{ttl:300}),'已经处理');
 if(cmd==='act')await announce(g,c,p.broadcast);
 return api.editMessageText({chat_id:g,message_id:m.message.message_id,text:cmd==='act'?'已发布公告':'已取消'})
 }
 if(cmd==='act'){
 await rights(g,u,del?'can_delete_messages':'can_restrict_members');
 check((await member(g,target)).status==='member','成员状态改变，操作已停止。')
 }
 check(await kv.add('used:'+n,1,{ttl:300}),'已经处理');
 let result='已取消';
 if(cmd==='act'){
 try{
 if(del)await api.deleteMessage({chat_id:g,message_id:p.msg});
 else {const until=Math.floor(Date.now()/1000)+600;await api.restrictChatMember({chat_id:g,user_id:target,permissions:{can_send_messages:false},until_date:until});await record(g,target,'管理员 /mute 临时禁言',until)}
 result=del?'已删除指定消息':'已禁言 10 分钟'
 }catch{result='结果未确认，请检查管理员权限和群内状态。'}
 }
 await api.editMessageText({chat_id:g,message_id:m.message.message_id,text:result})
}
async function privateUI(m,cb,u,direct){
 const text=m.forward_origin?'':m.text?.trim()||'',data=cb?m.data:'';
 const show=async (text,rows=[])=>{
 if(cb){
 try{return await api.editMessageText({chat_id:u,message_id:m.message.message_id,text,link_preview_options:{is_disabled:true},reply_markup:{inline_keyboard:rows}})}
 catch(e){if(/not modified/i.test(e.message))return;if(e.code===429)throw e}
 }
 return send(u,text,rows)
 };
 if(text==='/id'||(!cb&&idQuery(text)&&!await get('input:'+u)))return send(u,String(u));
 if(!owner)return;
 if(/^(?:\/(?:open YES|close|diagnose|stats))$/.test(text)||data==='diag'){
 check(u===owner&&!m.forward_origin&&!m.via_bot,'仅机器人所有者可用');
 if(text==='/open YES'||text==='/close'){await kv.set('public',text==='/open YES');return show(text==='/close'?'已关闭注册，原用户仍可使用':'已开放注册')}
 if(text==='/stats')return show('注册'+(await get('public')?'开放':'关闭')+' · 自动登记 '+(await get('registered')||0));
 const start=Date.now();await get('public');const t=Date.now();await api.getMe({});const a=Date.now();
 return show('单次检测 · 数据库 '+(t-start)+' ms · Telegram getMe '+(a-t)+' ms。未含客户端网络及排队。',[homeRow])
 }
 if(!await enabled(u))return send(u,'未授权。请将你的数字 ID '+u+' 交给机器人运营者。');
 if(!cb&&/^\/(access|allow|deny)(?:\s|$)/.test(text)){
 check(u===owner&&!m.forward_origin&&!m.via_bot,'仅运营者本人直接发送有效。');
 if(text==='/access')return send(u,adminHelp);
 const a=text.match(/^\/(allow|deny) ([1-9]\d{0,15})$/);
 check(a&&Number.isSafeInteger(+a[2])&&+a[2]!==owner,'请输入其他账号的有效数字 ID。');
 await kv.set('access:'+a[2],a[1]==='allow'?'allow':'deny');
 return send(u,a[1]==='allow'?'已授权，仍需真实群权限。':'已停用此管理账号，已启用的群规则继续运行。')
 }
 const input='input:'+u;
 const [op,x,r,opt]=data.split(':');
 if(cb||text.startsWith('/'))await kv.delete(input);
 if(op==='home'||/^\/(?:start|cancel|help|status)(?: |$)/.test(text))return show('阿飞群助手 v0.3.7\n把机器人设为群管理员，授予删除消息权限。用本人身份在群里发送 /bind。新群默认仅观察。\n\n回复一条群消息发 /del 删除，或 /mute 禁言 10 分钟，均需确认。回复消息发 /announce 发布公告。成员发 /me 查进度。回复群友发 /member 私聊管理。'+(u===owner?'\n\n'+adminHelp:''),[[B('我的群组','list'),B('模板中心','tpl')],[B('使用帮助','help')],...(u===owner?[[B('性能检测','diag')]]:[]) ]);
 if(op==='help')return show('群主及获授权且能删除消息的管理员可在群里发 /bind。多人共用该群规则。\n建议先设关键词，再看今日统计。开启自动删除前确认误判风险。欢迎语独立开关，暂停会停止所有自动操作。\n发 /cancel 退出输入。', [homeRow]);
 const groups=await get('groups:'+u)||{};
 if(op==='list')return show('我的群组 · '+Object.keys(groups).length+' 个\n未显示的群，请在群中发送 /bind。',Object.entries(groups).map(([id,title])=>[B(title,'view:'+id)]).concat([[B('首页','home')]]));
 const pending=direct||(cb?null:await get(input));
 if(op.startsWith('tpl')||pending?.field==='tplWrite')return center({m,u,op,x,r,pending,input,show});
 if(!cb&&!pending)return send(u,'发 /start 打开菜单。');
 const id=cb?x:pending.g,g=Number(id);
 check(groups[id],'请先在群里发送 /bind。');
 if(op==='forget'){
 const next={...groups};delete next[id];await change('groups:'+u,groups,next);
 return show('已移除个人列表记录，群规则不变。',[homeRow])
 }
 let access,c;
 try{[access,c]=await Promise.all([rights(g,u),get(cfg(g))])}catch{return show('暂时无法核实双方删除权限，请检查机器人及本人是否仍为群管理员。',[[B('重试','view:'+id),B('移出个人列表','forget:'+id)],homeRow])}
 check(c,'请在群里重新发送 /bind。');
 const render=()=>{
 const b=(t,a,z='')=>B(t,a+':'+id+':'+c.rev+':'+z);
 return show(groups[id]+' · '+modes[c.mode]+'\n'+[c.join&&'入群验证',c.growth&&'成长限制',c.strikes&&'广告处罚',c.night&&'宵禁 '+c.night].filter(Boolean).join(' · ')+'\n观察只记录违规，欢迎、回复和公告仍运行。',[
 [b(yes(c.mode==='observe')+'观察','mode','observe'),b(yes(c.mode==='delete')+'自动删除','ask'),b(yes(c.mode==='off')+'暂停','mode','off')],
 [b('内容过滤','guard'),b('新人、处罚','protect')],
 [b('成员管理','input','member'),b('禁言名单','mutes')],
 [b('成员成长','growth'),b('宵禁','night')],
 [b('群消息','content'),b('更多管理','tools')],homeRow])
 };
 if(op==='view'){if(c.native&&!nightActive(c)&&await get('nightLock:'+g))await syncNight(g);return render()}
 check(c.rev===(cb?r:pending.r),'规则已更新，请从 /start 重新打开。');
 const back=[[B('返回群设置','view:'+id)]];
 const save=async (patch,route)=>{
 const next={...c,...patch,title:groups[id],rev:await rev()};
 const nightChanged=(c.native||next.native)&&['night','days','mode','native'].some(k=>next[k]!==c[k]);
 if(nightChanged||(['words','links','forward','mentions','actions','exact','domains','adOnly','expire','white','strikes','join','anti','repeat','flood'].some(f=>Object.hasOwn(patch,f))&&(c.strikes||next.strikes||c.join||next.join||c.anti||next.anti||Object.values(c.actions||{}).includes('禁言')||Object.values(next.actions||{}).includes('禁言'))))await enforce(g,access);
 if(next.pin&&('notice' in patch||'week' in patch||'noticeButtons' in patch))check(can(access.user,'can_pin_messages')&&can(access.self,'can_pin_messages'),'需要置顶权限');
 check(JSON.stringify(next).length<40000,'配置过大，请精简内容');
 if(next.mode!==c.mode)next.epoch=next.rev;await change(cfg(g),c,next);c=next;
 if(nightChanged)try{await syncNight(g)}catch(e){throw Error('设置已保存，宵禁同步失败，请核实群权限 '+e.message)}
 if(route==='auto')return editor({...ctx,c,op:'auto',pending:null});
 if(route==='content')return panel({...ctx,c,op:'content',pending:null});
 return render()
 };
 if(!cb&&pending.field!=='member')check(!m.forward_origin&&!m.via_bot&&(text||['welcome','instant','rich','notice','autoBody'].includes(pending.field))&&!text.startsWith('/'),'请直接输入文字。');
 const ctx={u,g,id,c,groups,access,op,opt,r,pending,text,input,show,save,back,m};
 if(op==='mutes'){await enforce(g,access);return listing(ctx)}
 if(op==='release'||op==='person'||['member','amount','note'].includes(pending?.field)){
 check(!m.via_bot||m.forward_origin,'请直接发送');return manage(ctx)
 }
 if(op==='auto'||op.endsWith('Reply')||['detail','choose','use'].includes(op)||pending?.field?.startsWith('auto'))return editor(ctx);
 if(['action','actions','input','flag','growth','scope','applyScope','guard','night','restoreNight','content','section','tools','backup','recover','recoverYes','logs','preview','ttl','pick'].includes(op)||pending&&!['words','welcome','delay','white','night','notice','replies'].includes(pending.field))return panel(ctx);
 if(['protect','switch','field','reset','batch','bulk'].includes(op)||(pending&&!['words','welcome'].includes(pending.field)))
 return settings(ctx);
 if(!cb){
 const patch={};
 if(pending.field==='words'){
 const words=[...new Set(text.split(/\n/).map(s=>normalize(s.trim())).filter(Boolean))];
 check(words.length>0&&words.length<=100&&words.every(w=>w.length<=48),'最多 100 行，每行 1–48 个字符。');patch.words=words
 }else{patch.welcome=m.text&&!m.entities?.length?text:capture(m);check(text.length<=900,'最多900字')}
 await kv.delete(input);return save(patch)
 }
 if(op==='edit'&&['words','welcome'].includes(opt)){
 await kv.set(input,{g:id,r,field:opt},{ttl:600});
 return show(opt==='words'?'每行一个关键词，发送后覆盖现有列表。修改立即生效。\n'+(c.words.join('\n').slice(0,3000)||'暂无关键词'):'发送文字、图片、视频或 GIF，可带说明。支持 {NAME} {MENTION} {USERNAME} {ID} {GROUP} {COUNT} {TIME}。验证开启后通过再发送。\n'+(c.welcome?.text||c.welcome||'未设置'),[[B('清空','clear:'+id+':'+r+':'+opt)],...back])
 }
 if(op==='clear'&&['words','welcome'].includes(opt))return save({[opt]:opt==='words'?[]:''});
 if(op==='toggle'&&['links','forward','flood'].includes(opt))return save({[opt]:!c[opt]});
 if(op==='ask')return show('确认在「'+groups[id]+'」自动删除命中消息？删除无法撤销。链接包括正常分享，刷屏按固定 10 秒内第 6 条起计算。修改立即生效。自动处罚为永久禁言，需手动解除。\n'+[c.join&&'入群验证',c.strikes&&'广告阶梯禁言',c.cleanIn&&'清理进群',c.cleanOut&&'清理退群',c.night&&'宵禁 '+c.night,c.delay&&'新人撤回 '+c.delay+' 分钟'].filter(Boolean).join('、')+'',[[B('确认开启','mode:'+id+':'+r+':delete')],...back]);
 if(op==='mode'&&Object.keys(modes).includes(opt)){
 if(opt==='delete'&&(c.join||c.strikes||c.anti||Object.values(c.actions||{}).includes('禁言')))await enforce(g,access);
 if(opt==='delete'&&c.strikes)check(c.words.length||c.links||c.forward||c.mentions,'启用阶梯处罚前，请至少配置关键词、链接或转发检测之一。');
 if(opt==='delete')check(c.growth||c.repeat||c.mentions||c.anti||c.join||c.delay||c.night||c.cleanIn||c.cleanOut||c.words.length||c.links||c.forward||c.flood,'请先设置过滤规则。');
 return save({mode:opt})
 }
 if(op==='stats'){
 const keys=['word','link','forward','flood','night','gate','removed','failed','growth','repeat','mention'];
 const counts=await Promise.all(keys.map(k=>get(metric(g,k))));
 return show('今日统计（UTC）\n'+['关键词','链接','转发','刷屏','宵禁','新人或验证中','已删除','执行失败','成长限制','重复','提及'].map((l,i)=>l+' '+(counts[i]||0)).join('\n')+'\n近一周期自动禁言成功 / 失败：'+(await get('muted:'+g)||0)+' / '+(await get('muteFail:'+g)||0),back)
 }
 if(op==='copy')return show('选择来源群。将替换当前群的过滤规则并切回观察，保留当前欢迎语。',Object.keys(groups).filter(i=>i!==id).map(i=>[B(groups[i],'import:'+id+':'+r+':'+i)]).concat(back));
 if(op==='import'&&groups[opt]&&opt!==id){
 await rights(Number(opt),u);
 const src=await get(cfg(opt));check(src);
 return save({mode:c.mode==='off'?'off':'observe',words:src.words,links:src.links,forward:src.forward,flood:src.flood})
 }
}
export async function run(m,event){
 const cb=event==='callback_query',chat=cb?m.message?.chat:m.chat;
 if(!chat)return;
 const u=m.from?.id,g=chat.id;
 if(event==='my_chat_member'){
 if(group(chat)&&!privileged(m.new_chat_member)){
 const c=await get(cfg(g));if(c)await change(cfg(g),c,{...c,mode:'off',rev:await rev()})
 }
 return
 }
 if(!u||m.from.is_bot||(!owner&&chat.type!=='private'))return;
 if(cb){
 if(!m.message.reply_markup?.inline_keyboard?.some(row=>row.some(b=>b.callback_data===m.data)))return;
 if(group(chat)){
 try{const text=m.data.startsWith('quiz:')?await answer(m):await act(m);await api.answerCallbackQuery({callback_query_id:m.id,text:text||'已处理'})}
 catch(e){await api.answerCallbackQuery({callback_query_id:m.id,text:String(e.message).slice(0,140)}).catch(()=>{})}
 return
 }
 await api.answerCallbackQuery({callback_query_id:m.id}).catch(()=>{})
 }
 if(chat.type==='private'&&g===u&&event!=='edited_message'){
 if(!await kv.add('update:'+u+':'+(cb?'cb'+m.id:'m'+m.message_id),1,{ttl:86400}))return;
 try{return await privateUI(m,cb,u)}catch(e){return send(u,'未完成 · '+String(e.message).slice(0,200)+'\n/start 返回首页')}
 }
 if(!group(chat)||m.sender_chat)return;
 const edited=event==='edited_message';
 const a=!edited&&!m.forward_origin&&!m.via_bot&&m.text?.trim().match(/^\/(bind|del|mute|announce|member)(?:@(\w+))?$/);
 if(a&&await enabled(u)&&(!a[2]||a[2].toLowerCase()===(await api.getMe({})).username?.toLowerCase())){
 if(!await kv.add('cmd:'+g+':'+m.message_id,1,{ttl:3600}))return;
 try{
 if(a[1]==='bind')return await bind(m,u);
 if(a[1]==='member'){
 const q=m.reply_to_message,c=await get(cfg(g));
 check(c&&q?.from?.id&&!q.from.is_bot&&!q.sender_chat&&!q.forward_origin&&q.chat?.id===g,'请回复本群成员本人发送的原消息。');
 try{return await privateUI({text:String(q.from.id)},false,u,{field:'member',g:String(g),r:c.rev})}
 catch{return send(g,'未能私聊定位，请先私聊 /start、本人绑定该群，并检查管理员权限和目标身份。')}
 }
 if(a[1]==='announce'){
 await rights(g,u);
 const c=await get(cfg(g));check(c&&m.reply_to_message,'请在已绑定群回复一条消息发送 /announce');
 const n=await rev();await kv.set('pending:'+n,{g,u,rev:c.rev,broadcast:capture(m.reply_to_message)},{ttl:120});
 return send(g,'将所回复的内容作为本群公告发布？仅发起人确认，2 分钟有效。',[[B('确认发布','act:'+n),B('取消','stop:'+n)]])
 }
 if(await get(cfg(g)))return await manual(m,u,a[1])
 }catch(e){return send(g,'未完成 · '+String(e.message).slice(0,130))}
 }
 const c=await get(cfg(g));
 if(c&&c.mode!=='off'&&m.text==='/me'&&!edited&&!m.forward_origin&&await kv.add('progress:'+g+':'+u,1,{ttl:30}))return send(g,describe(c,current(c,await get(key(g,u)))));
 if(c)return Promise.all([filter(m,c,edited),...(c.mode==='off'?[]:[m.from,...(m.new_chat_members||[])].map(user=>remember(g,user).catch(()=>{})))])
}
