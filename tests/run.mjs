import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'group-'))
process.on('exit',()=>fs.rmSync(dir,{recursive:true,force:true}))
fs.writeFileSync(dir+'/package.json','{"type":"module"}')
for(const folder of ['lib','handlers','tasks']){
 fs.mkdirSync(dir+'/'+folder)
 for(const file of fs.readdirSync('tgcloud/'+folder)){
 const script=fs.readFileSync('tgcloud/'+folder+'/'+file,'utf8').replaceAll("'sdk'","'../sdk.js'").replace('const owner=0','const owner=1')
 fs.writeFileSync(dir+'/'+folder+'/'+file,script)
 }
}
const db=new Map(),out=[],removed=[],muted=[],answers=[],admin=new Set([1,2,9])
let n=0,fail=false,tests=0
const kv={
 get:async k=>structuredClone(db.get(k)??null),
 set:async(k,v)=>db.set(k,structuredClone(v)),delete:async k=>db.delete(k),
 add:async(k,v)=>!db.has(k)&&!!db.set(k,structuredClone(v)),
 incr:async k=>{const x=(db.get(k)||0)+1;db.set(k,x);return x},
 compareAndSwap:async(k,old,v)=>{const ok=JSON.stringify(old)===JSON.stringify(db.get(k)??null);if(ok)db.set(k,structuredClone(v));return {ok}}
}
const api={getMe:async()=>({id:9,username:'groupbot'}),getChatMember:async a=>admin.has(a.user_id)?{status:'administrator',can_delete_messages:true,can_restrict_members:true}:{status:'member',user:{id:a.user_id,first_name:'成员'}},
 sendMessage:async m=>{out.push(m);return {message_id:++n}},editMessageText:async m=>out.push(m),answerCallbackQuery:async m=>answers.push(m),
 deleteMessage:async a=>{if(fail)throw Error('fail');removed.push(a)},restrictChatMember:async a=>muted.push(a)}
const jobs=[];const tasks={enqueue:async(name,data,opt)=>jobs.push({name,data,opt})};globalThis.mock={api,kv,tasks}
fs.writeFileSync(dir+'/sdk.js','export const {kv,api,tasks}=globalThis.mock')
const handlers={}
for(const type of ['message','callback_query','edited_message','my_chat_member','chat_member'])handlers[type]=(await import(pathToFileURL(dir+'/handlers/'+type+'.js'))).default
const G=-100900,H=-100901,chat=id=>({id,type:id>0?'private':'supergroup',title:'群'+id})
const msg=(id,u,text,extra={})=>({chat:chat(id),message_id:++n,from:{id:u,first_name:'成员'},date:1000,text,...extra})
const say=(id,u,t,e)=>handlers.message(msg(id,u,t,e))
const dm=(t,u=1)=>say(u,u,t)
const last=()=>out.at(-1)
const tap=async(label,u=1,id=u,p=last())=>{
 const b=p.reply_markup?.inline_keyboard.flat().find(b=>b.text.includes(label))
 const section=({'关键词':'内容过滤','链接':'内容过滤','刷屏':'内容过滤','欢迎语':'群消息','定时公告':'群消息','自动回复':'群消息','今日统计':'更多管理','复制规则':'更多管理','多群批量':'更多管理'})[label]
 if(!b&&section&&p===last()){await tap(section,u,id,p);return tap(label,u,id,last())}
 assert.ok(b,'缺少按钮 '+label+' '+p.text)
 return handlers.callback_query({data:b.callback_data,from:{id:u},id:String(++n),message:{...p,message_id:n,chat:chat(id)}})
}
const config=(id=G)=>db.get('group:'+id)
const panel=async(id=G)=>{await dm('/start');await tap('我的群组');await tap('群'+id)}
const test=async(name,fn)=>{await fn();console.log('OK',name);tests++}
await test('invite gate',async()=>{await say(G,2,'/bind');assert.ok(!config());await dm('/allow 2',3);assert.ok(!db.has('access:2'))})
await test('command addressing',async()=>{await say(G,1,'/bind@other');assert.ok(!config());await say(G,1,'/bind@groupbot');assert.equal(config().mode,'observe')})
await test('bind needs real group rights',async()=>{await dm('/allow 3');await say(H,3,'/bind');assert.ok(!config(H))})
await test('keyword normalization',async()=>{await panel();await tap('关键词');await dm('广告\nＡＢＣ\nabc');assert.deepEqual(config().words,['广告','abc'])})
await test('observe only and statistics',async()=>{await say(G,4,'广\u200b告');assert.equal(removed.length,0);await tap('今日统计');assert.match(last().text,/关键词 1/)})
const enable=async()=>{await tap('自动删除');await tap('确认开启')}
await test('confirmation required',async()=>{await panel();await tap('自动删除');assert.equal(config().mode,'observe');await tap('确认开启');assert.equal(config().mode,'delete')})
await test('exempt admins channel senders and bots',async()=>{await say(G,2,'广告');await say(G,4,'广告',{sender_chat:{id:5}});await say(G,4,'广告',{from:{id:5,is_bot:true}});assert.equal(removed.length,0)})
await test('duplicate concurrent update',async()=>{const a=msg(G,4,'广告');await Promise.all([handlers.message(a),handlers.message(a)]);assert.equal(removed.length,1)})
await test('media caption and edited message',async()=>{await say(G,4,'',{caption:'ABC'});await handlers.edited_message(msg(G,4,'广告',{edit_date:123}));assert.equal(removed.length,3)})
await test('changing filters retains mode; stale menu rejected',async()=>{await panel();await tap('内容过滤');const prev=last();await tap('链接');assert.equal(config().mode,'delete');await tap('转发',1,1,prev);assert.equal(config().forward,false)})
await test('hidden links',async()=>{await panel();await enable();await say(G,4,'点击',{entities:[{type:'text_link',url:'https://example.org'}]});assert.equal(removed.length,4)})
await test('permissions lost mid-operation',async()=>{await panel();admin.delete(1);await tap('暂停');admin.add(1);assert.equal(config().mode,'delete')})
await test('failed deletion observable',async()=>{fail=true;await say(G,4,'广告');fail=false;await panel();await tap('今日统计');assert.match(last().text,/执行失败 1/)})
await test('flood threshold and album exclusion',async()=>{await panel();await tap('刷屏');await enable();const before=removed.length;for(let i=0;i<6;i++)await say(G,6,'普通内容');for(let i=0;i<10;i++)await say(G,6,'',{media_group_id:'1'});assert.equal(removed.length,before+1)})
await test('welcome and group isolation',async()=>{await say(H,1,'/bind');await panel(H);await tap('欢迎语');await tap('设置欢迎语');await dm('欢迎');const n=out.length;for(let i=0;i<2;i++)await say(H,8,'',{new_chat_members:[{id:8}]});assert.equal(out.length,n+1);assert.equal(last().text,'欢迎');assert.equal(config().welcome,'')})
await test('copy to observe with original welcome',async()=>{await panel(H);await tap('复制规则');await tap('群'+G);assert.equal(config(H).mode,'observe');assert.equal(config(H).welcome,'欢迎');assert.equal(config(H).links,true)})
const reply=()=>({reply_to_message:msg(G,4,'目标')})
await test('manual delete bound to requester and single use',async()=>{await say(G,1,'/del',reply());const p=last(),n=removed.length;await tap('确认',2,G,p);assert.equal(n,removed.length);await tap('确认',1,G,p);await tap('确认',1,G,p);assert.equal(removed.length,n+1)})
await test('promoted target protected',async()=>{await say(G,1,'/mute',reply());admin.add(4);await tap('确认',1,G);admin.delete(4);assert.equal(muted.length,0)})
await test('explicit timed mute',async()=>{await say(G,1,'/mute',reply());await tap('确认',1,G);assert.equal(muted.length,1);assert.ok(muted[0].until_date>Date.now()/1000+590)})
await test('cancel manual action',async()=>{await say(G,1,'/mute',reply());const p=last();await tap('取消',1,G,p);await tap('确认',1,G,p);assert.equal(muted.length,1)})
await test('shared group rules and revoked operator',async()=>{await dm('/allow 2');await say(G,2,'/bind');assert.equal(config().mode,'delete');await dm('/deny 2');await dm('/start',2);assert.match(last().text,/未授权/)})
await test('demotion pauses automation',async()=>{await handlers.my_chat_member({chat:chat(G),new_chat_member:{status:'left'}});assert.equal(config().mode,'off')})
const {timer,night}=await import(pathToFileURL(dir+'/lib/extra.js'))
const {parse}=await import(pathToFileURL(dir+'/lib/settings.js'))
api.getChat=async({chat_id})=>({id:chat_id,type:'supergroup'})
const set=patch=>db.set('group:'+G,{...config(),mode:'delete',...patch})
const quiz=u=>db.get('challenge:'+G+':'+u)
async function answer(u,who=u,right=true){
 const p=quiz(u),data='quiz:'+u+':'+p.n+':'+(right?p.answer:(p.answer+1)%4)
 await handlers.callback_query({id:String(++n),from:{id:who},data,message:{chat:chat(G),message_id:p.id,reply_markup:{inline_keyboard:[[{callback_data:data}]]}}})
}
const field=async(label,t)=>{await panel();await tap('新人、');await tap(label);await dm(t)}
await test('settings validate intervals and whitelist',async()=>{
 assert.throws(()=>parse('night','25:00-12:00'));assert.throws(()=>parse('minutes','0'));assert.throws(()=>parse('delay','1441'))
 await field('新人限时','3');assert.equal(config().delay,3)
 await field('白名单','20,21 20');assert.deepEqual(config().white,[20,21])
 assert.equal(config().minutes,undefined)
})
await test('midnight time range China',async()=>{
 assert.ok(night('23:00-07:00',15*3600));assert.ok(night('23:00-07:00',17*3600));assert.ok(!night('23:00-07:00',23*3600));assert.ok(night('08:00-09:00',0))
})
await test('newcomer quiz plus join cleanup',async()=>{
 set({join:true,cleanIn:true,cleanOut:true,flood:false});
 const m=msg(G,10,'',{new_chat_members:[{id:10,first_name:'小明'}]});await handlers.message(m);
 assert.ok(removed.some(x=>x.message_id===m.message_id));assert.ok(quiz(10));const p=quiz(10);
 await handlers.chat_member({chat:chat(G),old_chat_member:{status:'left'},new_chat_member:{status:'member',user:{id:10}}});assert.equal(quiz(10).n,p.n)
 await answer(10,11);assert.ok(quiz(10));await answer(10);assert.equal(quiz(10),0);
 assert.ok(removed.some(x=>x.message_id===p.id));const k=muted.length;await timer({kind:'timeout',g:G,u:10,n:p.n});assert.equal(muted.length,k)
 const before=removed.length;await say(G,10,'hello');assert.equal(removed.length,before+1);
 await say(G,10,'',{left_chat_member:{id:10}});assert.equal(removed.length,before+2)
})
await test('failed quiz and expiry restrict once',async()=>{
 const before=muted.length;await say(G,11,'',{new_chat_members:[{id:11}]});await answer(11,11,false);
 assert.equal(muted.length,before+1);assert.equal(muted.at(-1).until_date,0);
 await say(G,12,'',{new_chat_members:[{id:12}]});const job=jobs.find(j=>j.data.u===12);assert.equal(job.opt.delay,120);await timer(job.data);await timer(job.data);assert.equal(muted.length,before+2)
})
await test('white list and pause block punishments',async()=>{
 const before=muted.length;await say(G,20,'广告');assert.ok(!quiz(20));
 await say(G,13,'',{new_chat_members:[{id:13}]});const job=jobs.find(j=>j.data.u===13);
 set({mode:'off'});await timer(job.data);assert.equal(muted.length,before)
})
await test('two challenges then mute third without new challenge',async()=>{
 set({strikes:true});const before=muted.length;
 for(let i=0;i<2;i++){await say(G,14,'广告');assert.ok(quiz(14));await answer(14)}
 assert.equal(muted.length,before);await say(G,14,'广告');assert.equal(muted.length,before+1);assert.ok(!quiz(14))
})
await test('no penalty on delete failure',async()=>{
 fail=true;await say(G,15,'广告');fail=false;assert.ok(!quiz(15))
})
await test('reply only once',async()=>{
 set({replies:[['hello','你好'],['教程','置顶']]});
 const m=msg(G,16,'Hello'),l=out.length;await handlers.message(m);await handlers.message(m);
 assert.equal(out.length,l+1);assert.equal(last().text,'你好')
})
await test('announcement idempotence and invalidation',async()=>{
 await panel();await tap('群消息');await tap('公告管理');await tap('定时公告');await dm('09:30\n测试公告');const task=jobs.at(-1);assert.equal(task.data.kind,'notice');assert.ok(task.opt.delay<=86400);
 const l=out.length;await timer(task.data);await timer(task.data);assert.equal(out.length,l+1);assert.equal(last().text,'测试公告');
 const next=jobs.at(-1);await panel();await tap('群消息');await tap('公告管理');await tap('定时公告');await tap('关闭并清空');const start=out.length;await timer(next.data);assert.equal(out.length,start)
})
await test('bulk all and clear, preserve group content',async()=>{
 await panel();await tap('多群批量');await tap('全选');await tap('取消全选');assert.match(last().text,/已选 0/);
 await tap('全选');await tap('核对目标');await tap('确认应用');assert.equal(config(H).mode,'observe');assert.equal(config(H).welcome,'欢迎');assert.ok(config(H).join);assert.ok(!config(H).white);assert.ok(!config(H).replies)
})
await test('curfew deletes regular but not admins and whitelist',async()=>{
 const h=(new Date().getUTCHours()+8)%24;set({night:String(h).padStart(2,'0')+':00-'+String((h+1)%24).padStart(2,'0')+':00'});
 const before=removed.length;await say(G,18,'hello');await say(G,20,'hello');await say(G,1,'hello');assert.equal(removed.length,before+1)
})
await test('old warning cannot mute after pause and restart',async()=>{
 set({night:'',strikes:true});await say(G,32,'广告');const t=jobs.find(j=>j.data.u===32),prev=muted.length;
 await panel();await tap('暂停');await enable();await timer(t.data);assert.equal(muted.length,prev)
})
await test('wrong answer to first warning immediately mutes',async()=>{
 const prev=muted.length;await say(G,33,'广告');await answer(33,33,false);assert.equal(muted.length,prev+1)
})
await test('no external translation calls',()=>{
 for(const f of fs.readdirSync('tgcloud/lib'))assert.doesNotMatch(fs.readFileSync('tgcloud/lib/'+f,'utf8'),/deepl|fetch\s*\(|translate/i)
})
const growth=await import(pathToFileURL(dir+'/lib/growth.js'))
const {syncNight,active}=await import(pathToFileURL(dir+'/lib/curfew.js'))
const {buttons}=await import(pathToFileURL(dir+'/lib/content.js'))
await test('sliding boundary excludes dormant and expired activity',()=>{
 const c={growth:growth.parseRules('图片 3 2\n链接 30 3')},x=growth.fresh(c),t=100000000;
 x.times=[t-30*86400,t-4*86400,t-100];
 assert.deepEqual(growth.totals(c,x,t).map(v=>v.num),[1,2]);
 assert.deepEqual(growth.advance(c,x,t,'我来测试一下'),['图片','链接']);
 assert.ok(growth.totals(c,x,t+366*86400).every(v=>v.num===0&&v.open));
 assert.throws(()=>growth.parseRules('链接 0 1'))
})
await test('anti farming duplicates, cooldown and daily cap',()=>{
 const c={growth:{链接:[30,100]},daily:2},x=growth.fresh(c),t=86400000;
 for(const [i,v] of [[0,'普通文本'],[3,'另一条文本'],[40,'普通 文本'],[80,'哈哈哈哈哈'],[150,'测试三条'],[200,'/start']])growth.advance(c,x,t+i,v)
 assert.equal(x.times.length,2)
})
await test('old member exempt and new member tracked',async()=>{
 set({cleanIn:false,delay:0,night:'',join:false,links:false,forward:false,repeat:false,strikes:true,words:[]})
 await panel();await tap('成员成长');await tap('编辑成长规则');await dm('链接 30 2\n图片 3 1');
 assert.ok(config().growth);const before=removed.length
 await say(G,40,'https://example.com');assert.equal(removed.length,before)
 await say(G,41,'',{new_chat_members:[{id:41}]});set({links:true})
 await say(G,41,'https://example.com');assert.equal(removed.length,before+1);assert.ok(!quiz(41))
})
await test('all reset requires confirmation, notifications once and admin changes',async()=>{
 set({links:false});await panel();await tap('成员成长');await tap('全员重新开始');assert.ok(!config().everyone);await tap('确认更改范围');assert.ok(config().everyone)
 await tap('成员成长');await tap('解锁通知');await say(G,40,'正常聊天内容');assert.match(last().text,/已解锁：图片/)
 const k=growth.key(G,40);assert.equal(db.get(k).times.length,1)
 await say(G,40,'/me');assert.match(last().text,/1\/2/)
 const manage=async t=>{await panel();await tap('成员管理');await dm('40 '+t)}
 await manage('计数 2');assert.ok(db.get(k).open.includes('链接'))
 await manage('锁定 链接');assert.deepEqual(db.get(k).open,['图片'])
 await manage('解锁 链接');assert.ok(db.get(k).open.includes('链接'))
 await manage('重置');assert.deepEqual(db.get(k).times,[])
 await manage('计数 2');await panel();await tap('成员成长');await tap('全员重新开始');await tap('确认更改范围')
 assert.equal(growth.current(config(),db.get(k)).open.length,0)
})
await test('group scoped repeat ignores short phrases and no strikes',async()=>{
 set({repeat:true,growth:false});const before=removed.length
 for(let i=0;i<4;i++)await say(G,56,'收到')
 for(let i=0;i<3;i++)await say(G,56,'这是正常长文本的重复消息')
 assert.equal(removed.length,before+1);assert.ok(!quiz(56))
})
await test('owner access retains public registrations and respects deny',async()=>{
 await dm('/open YES',3);assert.ok(!db.get('public'));await dm('/open YES');await dm('/start',66);await dm('/close');await dm('/start',66);assert.match(last().text,/阿飞群助手/);await dm('/start',67);assert.match(last().text,/未授权/)
 await dm('/diagnose');assert.match(last().text,/getMe/);await dm('/diagnose',66);assert.match(last().text,/仅机器人所有者/)
})
await test('photo caption and buttons after verification',async()=>{
 api.sendPhoto=api.sendMessage;set({join:true,cleanIn:true})
 await panel();await tap('欢迎语');await tap('设置欢迎语');await say(1,1,'',{photo:[{file_id:'pic'}],caption:'欢迎 {NAME}！',caption_entities:[{offset:0,length:9,type:'bold'}]})
 await dm('/start');await tap('模板中心');await tap('新建按钮');await dm('服务\n频道 https://t.me/afei751a 蓝 || 咨询 https://t.me/afei751 绿')
 await panel();await tap('欢迎语');await tap('选择按钮');await tap('服务')
 await say(G,75,'',{new_chat_members:[{id:75,first_name:'阿飞'}]});assert.ok(!last().photo);await answer(75)
 assert.equal(last().photo,'pic');assert.equal(last().caption,'欢迎 阿飞！');assert.equal(last().reply_markup.inline_keyboard[0].length,2);assert.throws(()=>buttons('测试 javascript:abc'))
})
await test('multi group instant confirmation sends once',async()=>{
 await panel();await tap('群消息');await tap('公告管理');await tap('临时公告');await dm('紧急通知');await tap('全选');await tap('核对群组');const p=last(),j=out.length
 await tap('确认发布');await tap('确认发布',1,1,p);assert.equal(out.slice(j).filter(v=>v.text==='紧急通知').length,2)
})
await test('native permission backup, conflict and early restoration',async()=>{
 let perm={can_send_messages:true,can_send_photos:false,can_invite_users:true}
 api.getChat=async()=>({type:'supergroup',permissions:{...perm}})
 api.setChatPermissions=async a=>{perm={...a.permissions}}
 set({native:true,night:'23:00-07:00',days:'4'})
 assert.ok(active(config(),17*3600));assert.ok(!active(config(),24*3600))
 await syncNight(G,'start');assert.equal(perm.can_send_messages,false)
 perm.can_invite_users=false;
 await syncNight(G,'restore');assert.deepEqual(perm,{can_send_messages:true,can_send_photos:false,can_invite_users:false})
})
await test('media reply and scheduled photo',async()=>{
 set({night:'',native:false,join:false,repeat:false,week:'1234567'})
 await panel();await tap('自动回复');await tap('添加回复');await dm('指南|教程图');await say(1,1,'',{photo:[{file_id:'reply'}],caption:'详情'});await tap('确认保存')
 await say(G,88,'指南');assert.equal(last().photo,'reply')
 await panel();await tap('群消息');await tap('公告管理');await tap('定时公告');await say(1,1,'',{photo:[{file_id:'notice'}],caption:'09:15\n公告详情'})
 assert.equal(config().notice.body.file,'notice');await timer(jobs.at(-1).data);assert.equal(last().caption,'公告详情')
})
await test('admin reply announcement must confirm',async()=>{
 await say(G,1,'/announce',reply());const p=last();await tap('确认发布',2,G,p);assert.equal(last(),p)
 await tap('确认发布',1,G,p);assert.equal(last().text,'已发布公告')
})
await test('per rule record only',async()=>{
 set({words:['广告']});await panel();await tap('内容过滤');await tap('分项处理');await tap('关键词');await tap('记录')
 const prior=removed.length;await say(G,90,'广告');assert.equal(removed.length,prior);assert.equal(config().actions.word,'记录')
})
await test('third entry request declined, ordinary requests untouched',async()=>{
 const request=(await import(pathToFileURL(dir+'/handlers/chat_join_request.js'))).default
 const denied=[];api.declineChatJoinRequest=async x=>denied.push(x);set({anti:true});
 const m={chat:chat(G),from:{id:99},date:growth.now()};await request(m);assert.equal(denied.length,0)
 db.set('rejoin:'+G+':99',[m.date-500,m.date-100]);await request(m);await request(m);assert.equal(denied.length,1)
})
const sample='绿 📎 阿飞整理的50个搜索机器人 - https://t.me/afei751a/50\n蓝 🌎 电报教程及相关业务 - https://t.me/afei751a/7\n红 👉 老号|老频道|老群|API|僵尸粉|强拉- t.me/afei751'
await test('channel style paste including pipes, emoji and colors',async()=>{
 const row=buttons(sample);assert.deepEqual(row.map(r=>r.length),[1,1,1]);assert.deepEqual(row.map(r=>r[0].style),['success','primary','danger'])
 assert.equal(row[2][0].url,'https://t.me/afei751');assert.ok(row[2][0].text.includes('老号|老频道'))
 assert.equal(buttons('绿 ☎ 联系我 - @afei751 | 蓝 官网 - afei751.com')[0].length,2)
 await dm('/start');await tap('模板中心');await tap('新建按钮');await dm(sample);assert.match(last().text,/已保存/)
})
await test('old text/media replies retained with buttons, new reply separate',async()=>{
 set({auto:false,replies:[['客服','@afei751'],['网站','afei751.com']],rich:[['图片',{kind:'photo',file:'a',text:'内容'}]],replyButtons:buttons('原有 - example.org'),links:false,words:[],replyOff:false})
 await panel();await tap('自动回复');await tap('添加回复');await dm('搜索|搜索机器人');await dm('搜索入口');await tap('选择按钮');await tap(db.get('templates:1').list.at(-1).name);await tap('确认保存')
 assert.equal(config().auto.length,4);assert.equal(config().auto[3].rows.length,3)
 await say(G,109,'搜索');assert.equal(last().text,'搜索入口');assert.equal(last().reply_markup.inline_keyboard.length,3)
 await say(G,110,'网站');assert.equal(last().reply_markup.inline_keyboard[0][0].text,'原有')
 await say(G,111,'图片');assert.equal(last().photo,'a')
})
await test('edit only one, contains switch, remove buttons, pause, delete',async()=>{
 await panel();await tap('自动回复');await tap('客服');await tap('修改');await tap('重选内容');await dm('联系客服')
 await tap('选择按钮');await tap('不加按钮');await tap('整句匹配');await tap('确认保存')
 await say(G,112,'请问客服在哪');assert.equal(last().text,'联系客服');assert.ok(!last().reply_markup)
 assert.equal(config().auto[2].rows.length,1)
 await panel();await tap('自动回复');await tap('客服');await tap('暂停');const prior=out.length;await say(G,113,'客服');assert.equal(out.length,prior)
 await tap('客服');await tap('删除');await tap('确认删除');assert.equal(config().auto.length,3);assert.equal(config().auto[1].q,'网站')
})
await test('account isolation, second group and quiz template',async()=>{
 await panel(H);await tap('群消息');await tap('入群与警告');await tap('选择按钮');await tap('服务');assert.equal(config(H).quizButtons[0].length,2)
 await dm('/start',66);await tap('模板中心',66);assert.match(last().text,/0 套/)
})
await test('temporary notice chooses template without changing defaults',async()=>{
 const prev=config().noticeButtons;await panel();await tap('群消息');await tap('公告管理');await tap('临时公告');await dm('开会')
 await tap('选择按钮');await tap('服务');await tap('核对群组');await tap('确认发布')
 const sent=out.findLast(v=>v.text==='开会'&&v.chat_id===G);assert.equal(sent.reply_markup.inline_keyboard[0].length,2);assert.deepEqual(config().noticeButtons,prev)
})
await test('changing template preserves snapshots and deleting does not break sends',async()=>{
 await dm('/start');await tap('模板中心');await tap('管理模板');await tap('服务');await tap('修改');await dm('新服务\n红 服务 - afei751.com')
 assert.equal(config(H).quizButtons[0].length,2);await tap('管理模板');await tap('新服务');await tap('删除');await tap('确认删除')
 assert.equal(config(H).quizButtons[0].length,2);assert.equal(config().welcomeButtons[0].length,2)
})
const openMember=async()=>{await panel();await tap('成员管理')}
const origin=(id,text='')=>say(1,1,text,{forward_origin:{type:'user',sender_user:{id}},photo:[{file_id:'abc'}]})
await test('forwarded command is inert, card confirmation and cancellation',async()=>{
 set({growth:{链接:[30,100],图片:[3,20]},everyone:true,join:false,anti:false})
 await openMember();await origin(307,'/open YES');assert.match(last().text,/ID 307/);assert.equal(db.get('public'),false)
 await tap('解锁权限');await tap('解锁 图片');await tap('取消');assert.ok(!db.get(growth.key(G,307)))
 await tap('解锁权限');await tap('解锁 图片');await tap('确认执行');assert.deepEqual(db.get(growth.key(G,307)).open,['图片'])
 await tap('修改计数');await dm('110');await tap('确认执行');assert.equal(db.get(growth.key(G,307)).times.length,110)
 await tap('重置成长');await tap('确认执行');assert.equal(db.get(growth.key(G,307)).times.length,0)
})
await test('hidden forward cannot execute body, no name guesses',async()=>{
 await openMember();await say(1,1,'307 解锁',{forward_origin:{type:'hidden_user',sender_user_name:'同名'}})
 assert.match(last().text,/隐藏/);assert.deepEqual(db.get(growth.key(G,307)).open,[])
 await origin(307);assert.match(last().text,/ID 307/)
})
await test('verified handle, case folding, rename and cross group isolation',async()=>{
 const original=api.getChatMember;let name='Afei_test'
 api.getChatMember=async a=>a.user_id===308?{status:'member',user:{id:308,username:name,first_name:'用户'}}:original(a)
 await say(G,308,'普通聊天',{from:{id:308,username:name}})
 await openMember();await dm('@AFEI_TEST');assert.match(last().text,/ID 308/)
 await panel(H);await tap('成员管理');await dm('@afei_test');assert.match(last().text,/尚未记录/)
 name='changed';await openMember();await dm('@afei_test');assert.match(last().text,/已变更/)
 api.getChatMember=original
})
await test('reply shortcut private, stale card and admin target blocked',async()=>{
 await say(G,1,'/member',{reply_to_message:msg(G,309,'原消息')});assert.equal(last().chat_id,1);assert.match(last().text,/ID 309/)
 const p=last();await openMember();await origin(310);await tap('重置成长',1,1,p);assert.match(last().text,/超时/)
 await openMember();await origin(2);assert.match(last().text,/未能核实/)
})
await test('multiple keywords same content and buttons, one response on mixed match',async()=>{
 await panel();await tap('自动回复');await tap('添加回复');await dm('咨询，报价\n业务|咨询、售后');await dm('统一回复');await tap('整句匹配');await tap('选择按钮');await tap(db.get('templates:1').list.at(-1).name);await tap('确认保存')
 assert.equal(config().auto.at(-1).q,'咨询|报价|业务|售后')
 for(const [i,t] of ['咨询','想要报价','业务','售后','咨询业务报价'].entries()){
 const start=out.length;await say(G,400+i,t);assert.equal(out.length,start+1);assert.equal(last().text,'统一回复');assert.equal(last().reply_markup.inline_keyboard.length,3)
 }
})
const getOld=api.getChatMember,people=new Map(),changes=[]
api.getChatMember=async a=>people.get(a.user_id)||getOld(a)
api.restrictChatMember=async a=>{
 changes.push(a)
 const user={id:a.user_id,first_name:'测试'}
 people.set(user.id,Object.values(a.permissions).every(Boolean)?{user,status:'member'}:{user,is_member:true,status:'restricted',...a.permissions,until_date:a.until_date})
 return true
}
await test('member panel permanent mute and release without growth',async()=>{
 set({growth:false});db.set('ads:'+G+':508',2)
 await openMember();await origin(508);await tap('禁言');assert.equal(changes.length,0);const p=last();await tap('确认永久禁言')
 assert.equal(changes[0].until_date,0);assert.equal(changes[0].permissions.can_send_messages,false);assert.match(last().text,/永久禁言/)
 const post=last();await tap('确认永久禁言',1,1,p);assert.equal(changes.length,1)
 await tap('解除禁言',1,1,post);await tap('确认解除禁言');assert.equal(changes.length,2);assert.ok(Object.values(changes[1].permissions).every(Boolean));assert.match(last().text,/广告次数 2/)
})
await test('external partial mute retains media restrictions and expiry',async()=>{
 const until=growth.now()+600
 people.set(509,{user:{id:509},is_member:true,status:'restricted',can_send_messages:false,can_invite_users:true,can_send_photos:false,until_date:until})
 await openMember();await origin(509);await tap('解除禁言');await tap('确认解除禁言')
 const a=changes.at(-1);assert.equal(a.user_id,509);assert.equal(a.permissions.can_send_messages,true);assert.equal(a.permissions.can_send_photos,false);assert.equal(a.until_date,until)
})
await test('cancel and promotion during confirmation do not restrict',async()=>{
 const l=changes.length;await openMember();await origin(510);await tap('禁言');await tap('取消');await tap('禁言');admin.add(510);await tap('确认永久禁言');assert.equal(changes.length,l)
})
await test('bot auto mute lift cancels pending quiz without clearing strikes',async()=>{
 people.set(511,{user:{id:511},status:'restricted',is_member:true,can_send_messages:false,until_date:0})
 db.set('challenge:'+G+':511',{n:'123',kind:'join',id:567});db.set('reason:'+G+':511','join')
 await openMember();await origin(511);await tap('解除禁言');await tap('确认解除禁言');assert.equal(quiz(511),0);assert.ok(!db.has('reason:'+G+':511'))
})
await test('home list displays manual note and confirms lift',async()=>{
 await openMember();await origin(611);await tap('禁言');await tap('填写原因');await dm('反复发布无关推广');await tap('确认永久禁言')
 await panel();await tap('禁言名单');assert.match(last().text,/反复发布无关推广/);assert.match(last().text,/611/)
 const count=changes.length;await tap('解除禁言 1');assert.equal(changes.length,count);assert.match(last().text,/611/);await tap('确认解除禁言')
 assert.equal(changes.length,count+1);await tap('禁言名单');assert.doesNotMatch(last().text,/611/)
})
await test('external mute event and manual release, isolated by group',async()=>{
 const normal={user:{id:612,first_name:'小明'},status:'member'},blocked={...normal,status:'restricted',is_member:true,can_send_messages:false,until_date:growth.now()+500}
 people.set(612,blocked)
 await handlers.chat_member({chat:chat(G),from:{id:1},old_chat_member:normal,new_chat_member:blocked})
 await panel();await tap('禁言名单');assert.match(last().text,/小明/);assert.match(last().text,/群内管理员操作/)
 await panel(H);await tap('禁言名单');assert.doesNotMatch(last().text,/小明/)
 people.set(612,normal);await panel();await tap('禁言名单');assert.doesNotMatch(last().text,/小明/)
})
await test('upgrade seeds old logs then validates current mute status',async()=>{
 db.delete('mutelist:'+H);db.set('events:'+H,[[growth.now(),620,'永久禁言 join'],[growth.now(),621,'永久禁言 strikes']])
 people.set(620,{user:{id:620},status:'restricted',is_member:true,can_send_messages:false,until_date:0})
 await panel(H);await tap('禁言名单');assert.match(last().text,/入群验证未通过/);assert.doesNotMatch(last().text,/621/)
})
await test('paginated listing and automatic reason',async()=>{
 const {mute}=await import(pathToFileURL(dir+'/lib/extra.js'));set({join:true})
 for(let i=630;i<637;i++)await mute(G,i,'join',config().epoch||0,'入群验证超时')
 await panel();await tap('禁言名单');assert.match(last().text,/入群验证超时/);await tap('下一页');assert.match(last().text,/第 2 页/);await tap('上一页');assert.match(last().text,/第 1 页/)
})
await test('reply pack exact match and preserve existing keywords',async()=>{
 set({auto:[{q:'客服|网站',body:'我的原回复',rows:[]}],replyOff:false,growth:false,join:false,words:[],repeat:false,links:false,flood:false})
 await panel();await tap('自动回复');await tap('一键导入');assert.equal(config().auto.length,1)
 await tap('资源导航');await tap('返回导入预览');await tap('确认追加');assert.equal(config().auto.length,21)
 const keys=config().auto.flatMap(x=>x.q.split('|'));assert.equal(keys.length,new Set(keys).size)
 await say(G,780,'客服');assert.equal(last().text,'我的原回复')
 await say(G,781,'搜索机器人');assert.equal(last().reply_markup.inline_keyboard[0][0].url,'https://t.me/afei751a/50')
 const before=out.length;await say(G,782,'今天看到有人在讨论搜索机器人');assert.equal(out.length,before)
 await panel();await tap('自动回复');await tap('一键导入');assert.match(last().text,/新增 0 条/)
})
const realClock=Date.now,baseTime=Date.parse('2026-12-24T23:00:00+08:00')
let stamp=baseTime
Date.now=()=>stamp
let permissions={can_send_messages:true,can_invite_users:true,can_send_photos:false,can_send_videos:true}
const readPermissions=async()=>({type:'supergroup',permissions:{...permissions}})
const updatePermissions=async a=>{permissions={...a.permissions};return true}
api.getChat=readPermissions;api.setChatPermissions=updatePermissions
db.delete('early:'+G)
set({night:'23:00-07:30',native:true,days:'4'})
const endCount=()=>out.filter(m=>m.text?.includes('现在又可以开始聊天了')).length
await test('Beijing 23:00 to 07:30, missing primary task, secondary recovers once',async()=>{
 const j=jobs.length,num=endCount()
 await syncNight(G);assert.equal(permissions.can_send_messages,false)
 const list=jobs.slice(j);assert.deepEqual(list.map(x=>x.opt.delay),[30600,30645,30780,31500])
 stamp+=30645000;permissions.can_invite_users=false
 await timer(list[1].data);await timer(list[2].data)
 assert.equal(permissions.can_send_messages,true);assert.equal(permissions.can_invite_users,false);assert.equal(permissions.can_send_videos,true);assert.equal(permissions.can_send_photos,false);assert.equal(endCount(),num+1)
})
const stuck=()=>{permissions={can_send_messages:false};db.set('nightLock:'+G,{original:{can_send_messages:true},locked:{can_send_messages:false}})}
await test('old backup: failure to schedule tomorrow cannot block reopening',async()=>{
 stuck();const original=tasks.enqueue;tasks.enqueue=async()=>{throw Error('queue unavailable')}
 for(const k of db.keys())if(k.startsWith('night36:'))db.delete(k)
 await syncNight(G);assert.equal(permissions.can_send_messages,true);tasks.enqueue=original
})
await test('write not reflected: no false notification, backup retained, retry',async()=>{
 stuck();const before=endCount();api.setChatPermissions=async()=>true
 await assert.rejects(syncNight(G));assert.equal(endCount(),before);assert.ok(db.get('nightLock:'+G))
 api.setChatPermissions=updatePermissions;await syncNight(G);assert.equal(endCount(),before+1)
})
await test('open group menu heals expired legacy lock',async()=>{
 stuck();await panel();assert.equal(permissions.can_send_messages,true);assert.ok(!db.get('nightLock:'+G))
})
await test('no backup never opens admin closed group',async()=>{
 permissions={can_send_messages:false};await assert.rejects(syncNight(G,'restore'));assert.equal(permissions.can_send_messages,false)
})
Date.now=realClock

await test('already imported ID lookup uses actual sender, no third party',async()=>{
 set({night:'',native:false,mode:'observe',auto:[{afei:'查id',q:'我的id|查id',body:"要查自己的数字 ID，可以私聊下方第三方工具，点击 Start，查看自己账号对应的 id。@用户名和数字 ID 是两项不同的信息。无需转发私人聊天记录。",rows:buttons("蓝 查询数字 ID - t.me/getidsbot")}],replyOff:false,words:[],mentions:false})
 const id=721234567891
 await say(G,id,'我的ID',{reply_to_message:msg(G,123,'消息')})
 assert.equal(last().text,'你的 Telegram 数字 ID 是 '+id);assert.ok(!last().reply_markup);assert.equal(last().entities[0].type,'code')
})
await test('no pack required, command addressed to self',async()=>{
 set({mode:'observe',auto:[],replies:[],rich:[]})
 await say(G,6101,'我的 ID');assert.match(last().text,/6101$/)
 await say(G,6102,'/id@groupbot');assert.match(last().text,/6102$/)
 const l=out.length
 await say(G,6103,'/id@another');await say(G,6104,'我的ID',{sender_chat:chat(G)});await say(G,6105,'我的ID',{forward_origin:{type:'user'}});await say(G,6106,'你知道我的ID吗')
 assert.equal(out.length,l)
 await dm('我的ID',6107);assert.equal(last().text,'6107')
})
await test('pauses and custom edits respected',async()=>{
 set({mode:'observe',auto:[{afei:'查id',q:'我的id',body:'自定义 {ID}',rows:[]}]})
 await say(G,6110,'我的ID');assert.equal(last().text,'自定义 6110')
 set({mode:'observe',replyOff:true});const l=out.length;await say(G,6111,'我的ID');assert.equal(out.length,l)
})
console.log(tests+' tests passed')
