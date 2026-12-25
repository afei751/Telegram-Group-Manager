import {source,plan,upgradeID} from './afei.js';
import {owner} from './base.js';
import {kv} from 'sdk';
import {get,send,check,change,button as B} from './base.js';
import {buttons,iconLines,publish,capture} from './content.js';
const seq=async()=>String(await kv.incr('serial'));
const key=u=>'templates:'+u;
const help='首行写模板名，第二行起写按钮。同排用空格 | 空格。也可直接粘贴按钮，自动命名。\n\n收藏001\n绿 📞 联系阿飞 - t.me/afei751 | 🌐 官网 - afei751.com\n蓝 🔗 搜索机器人 - https://t.me/afei751a/50';
const home=[B('首页','home')];
export async function center({m,u,op,x,r,pending,input,show}){
 const old=await get(key(u)),list=old?.list||[],rev=old?.rev||'0';
 const rows=[[B('新建按钮','tplNew:0:'+rev),B('管理模板','tplList')],home];
 if(op==='tpl')return show('模板中心 · '+list.length+' 套按钮\n本人管理的群组共用。已选用的按钮独立保存。',rows);
 if(op==='tplList')return show('管理模板 · 选择预览、修改或删除',list.map(t=>[B(t.name,'tplShow:'+t.id+':'+rev)]).concat(rows));
 check((pending?.r||r)===rev,'模板已更新，请重新打开模板中心');
 const id=pending?.id||x,t=list.find(v=>v.id===id);
 check(t||id==='0');
 if(op==='tplNew'){
 await kv.set(input,{field:'tplWrite',id,r:rev},{ttl:600});
 return show(help+(t?'\n\n当前内容\n'+t.name+'\n'+t.raw:''),[[B('取消','tplList')]])
 }
 if(pending){
 check(m.text&&!m.forward_origin&&!m.via_bot,help);
 const lines=iconLines(m,0).map(x=>x.trim()).filter(Boolean);
 let first=false;try{buttons(lines[0]);first=true}catch{}
 const name=first?(t?.name||'按钮'+await seq()):lines.shift();
 check(name&&name.length<=30&&lines.length&&lines.join('').length<=2500,'请检查模板名称（最多30字）和按钮内容');
 check(!list.some(a=>a.id!==id&&a.name===name),'模板名已存在，请换个名称或修改原模板');
 const raw=lines.join('\n'),obj={name,raw,id:t?id:await seq()};
 await publish(u,'预览 · '+name,buttons(raw));
 const next=t?list.map(a=>a===t?obj:a):list.concat(obj);
 check(next.length<=50&&JSON.stringify(next).length<35000,'模板库已满，请精简后重试');
 await change(key(u),old,{rev:await seq(),list:next});await kv.delete(input);
 return show('已保存「'+name+'」。在消息或自动回复中点「选择按钮」即可使用。',[[B('管理模板','tplList'),B('我的群组','list')],home])
 }
 check(t);
 if(op==='tplShow'){await publish(u,t.name,buttons(t.raw));return send(u,'管理模板 · '+t.name,[[B('修改','tplNew:'+id+':'+rev),B('删除','tplDel:'+id+':'+rev)],[B('返回','tplList')]])}
 if(op==='tplDel')return show('确认删除「'+t.name+'」？已选用的消息保留按钮。',[[B('确认删除','tplYes:'+id+':'+rev),B('取消','tplList')]]);
 if(op==='tplYes'){await change(key(u),old,{rev:await seq(),list:list.filter(a=>a!==t)});return show('已删除模板',rows)}
}
export function rules(c){
 if(Array.isArray(c.auto))return c.auto.map(upgradeID);
 return [...(c.rich||[]),...(c.replies||[])].map(([q,body])=>({q,body,rows:c.replyButtons||[],contains:!!c.contains}))
}
const title=a=>a?.name||(a?.rows?.length?'原有按钮':'无');
export async function picker(u,b,target,show,back){
 const lib=await get(key(u));
 return show('选择按钮模板 · 仅应用于这条消息',[[b('不加按钮','use',target+'.0')],...(lib?.list||[]).map(t=>[b(t.name,'use',target+'.'+t.id+'.'+lib.rev)]),[B('模板中心','tpl')],...back])
}
export async function selection(u,id,rev){
 if(id==='0')return {rows:[],name:''};
 const lib=await get(key(u)),t=lib?.list.find(v=>v.id===id);
 check(t&&rev===lib.rev,'模板已变动，请重新选择');return {name:t.name,rows:buttons(t.raw)}
}
export async function editor({m,u,g,id,c,groups,op,opt,input,pending,show,save,back,text}){
 const b=(label,a,k='')=>B(label,a+':'+id+':'+c.rev+':'+k);
 const items=rules(c).map(v=>({...v})),dk='autoDraft:'+u,menu=[b('返回自动回复','auto')];
 const commit=auto=>save({auto,replies:[],rich:[],replyButtons:[]},'auto');
 if(['packReply','importReply','previewReply'].includes(op)){
 check(u===owner,'仅机器人所有者可用');
 const {add,skip}=plan(items,buttons);
 if(op==='importReply'){check(add.length,'没有可新增的规则');return commit(items.concat(add))}
 if(op==='previewReply'){
 const item=add[Number(opt)];check(item);
 await publish(u,item.body,item.rows,m.from,groups[id]);
 return send(u,'触发词 · '+item.q,[[b('返回导入预览','packReply')]])
 }
 return show(groups[id]+' · 阿飞频道回复包\n新增 '+add.length+' 条，整句匹配，保留原设置。冲突词自动跳过。'+(c.replyOff?'全局回复当前暂停。':'')+(skip.length?'\n已有或跳过：'+skip.join('、'):'')+'\n点标题预览，确认后仅在本群追加。',[...(add.length?[[b('确认追加 '+add.length+' 条','importReply')]]:[]),...add.map((a,i)=>[b(a.name,'previewReply',String(i))]),menu])
 }
 if(op==='auto')return show('自动回复 · '+items.length+' 条'+(c.replyOff?' · 全部暂停':'')+'\n点一条可预览、修改、暂停或删除。',[...(u===owner?[[b('一键导入阿飞回复','packReply')]]:[]),[b('＋ 添加回复','addReply'),b(c.replyOff?'恢复全部':'暂停全部','allReply')],...items.map((v,i)=>[b((v.off?'暂停 · ':'')+v.q.slice(0,24)+' · '+(v.contains?'包含':'整句'),'detail',String(i))]),...back]);
 if(op==='allReply')return save({replyOff:!c.replyOff},'auto');
 const index=Number(opt),item=items[index];
 const ask=async(field,label,n='')=>{await kv.set(input,{field,g:id,r:c.rev,n},{ttl:600});return show(label,[menu])};
 const hint='最多 30 个，共 300 字。输入一个或多个关键词，任意一个命中都回复同一条内容和按钮。每行一个，或用逗号、竖线分隔。例：客服，报价，联系方式';
 const content='发送这条回复的内容。支持文字、单张图片、视频或 GIF，可带说明。';
 if(op==='addReply')return ask('autoKey',hint);
 if(op==='detail'){
 check(item);await publish(u,item.body,item.rows,m.from,groups[id]);
 return send(u,'触发词 · '+item.q+'\n按钮 · '+title(item)+'\n匹配 · '+(item.contains?'包含':'整句'),[[b('修改','editReply',opt),b(item.off?'启用':'暂停','pauseReply',opt)],[b('删除','delReply',opt)],menu])
 }
 if(op==='pauseReply'){check(item);item.off=!item.off;return commit(items)}
 if(op==='delReply'){check(item);return show('仅删除「'+item.q+'」？',[[b('确认删除','dropReply',opt)],menu])}
 if(op==='dropReply'){check(item);items.splice(index,1);return commit(items)}
 const write=async d=>{d.n=await seq();await kv.set(dk,d,{ttl:600});return d};
 const preview=async d=>{
 await write(d);const v=d.v;
 await publish(u,v.body,v.rows,m.from,groups[id]);
 return send(u,'上方为预览 · '+v.q+'\n按钮 · '+title(v),[[b('选择按钮','choose','a'+d.n),b(v.contains?'包含匹配':'整句匹配','matchReply',d.n)],[b('修改触发词','keyReply',d.n),b('重选内容','bodyReply',d.n)],[b('确认保存','saveReply',d.n),b('取消','auto')]])
 };
 if(op==='editReply'){check(item);return preview({g,r:c.rev,index,v:{...item}})}
 if(op==='choose')return picker(u,b,opt,show,back);
 const [target,tid,rev]=(opt||'').split('.');
 if(op==='use'&&['welcome','quiz','notice'].includes(target)){
 const t=await selection(u,tid,rev);
 return save({[target+'Buttons']:t.rows,[target+'Name']:t.name},'content')
 }
 const n=pending?pending.n:op==='use'?target.slice(1):opt;
 const d=pending&&!n?{g,r:c.rev,index:-1,v:{rows:[],contains:false}}:await get(dk);
 check(d&&d.g===g&&d.r===c.rev&&(!n||d.n===n),'草稿已更新或过期，请重新打开自动回复');
 if(pending){
 if(pending.field==='autoKey'){
 const q=[...new Set(text.split(/[|｜,，、\n]/).map(v=>v.trim().toLowerCase()).filter(Boolean))];
 check(q.length>0&&q.length<=30&&q.join('|').length<=300,hint);
 check(!items.some((v,i)=>i!==d.index&&v.q.toLowerCase().split('|').some(w=>q.includes(w))),'已有相同触发词，请修改原回复或换一个词。');
 d.v.q=q.join('|');
 if(!d.v.body){await write(d);return ask('autoBody',content,d.n)}
 }else d.v.body=capture(m);
 await kv.delete(input);return preview(d)
 }
 if(op==='keyReply')return ask('autoKey',hint,n);
 if(op==='bodyReply')return ask('autoBody',content,n);
 if(op==='matchReply'){d.v.contains=!d.v.contains;return preview(d)}
 if(op==='use'){Object.assign(d.v,await selection(u,tid,rev));return preview(d)}
 if(op==='saveReply'){check(d.v.body&&d.v.q);if(d.index<0){check(items.length<50,'最多 50 条');items.push(d.v)}else items[d.index]=d.v;return commit(items)}
}
