import {help as memberHelp} from './people.js';
import {picker,selection,rules as autoRules} from './templates.js';
import {api,kv} from 'sdk';
import {get,check,button as B,rights,can} from './base.js';
import {defaultRules,parseRules,adjust,log} from './growth.js';
import {syncNight} from './curfew.js';
import {capture,publish,announce} from './content.js';
import {match,normalize} from './rules.js';
import {enforce} from './settings.js';
const tips={
 growth:'每行「类型 近几天 有效发言条数」。发送完整列表覆盖，没列出的类型不限制。支持图片、视频、文件、链接、提及、转发、贴纸、语音。',
 member:memberHelp,
 domains:'输入放行的完整域名，每行一个，不带 https://。不会绕过成长限制和关键词。发 - 清空。',
 days:'输入宵禁开始日，周一到周日用 1234567 表示。',
 week:'公告发送日，周一至周五填 12345，每天填 1234567。',
 trial:'发送一句话测试关键词、链接、提及和转发，不执行处罚。',
 more:'每行一个词。发 +关键词 添加，发 -关键词 删除。',
 instant:'发送临时公告，支持图文、视频、GIF 或文字，下一步预览并选择群。',
 limits:'输入最少文字数、计数间隔秒、每日上限，例如 3 30 20。',
 expire:'广告累计有效期，输入 0 永久、7 或 30 天（从最近一次违规算起）。'
};
export async function panel({u,g,id,c,groups,access,op,opt,r,pending,text,input,show,save,back,m}){
 const b=(t,a,k='')=>B(t,a+':'+id+':'+c.rev+':'+k),mark=k=>(c[k]?'✓ ':'○ ');
 const rules=Object.entries(c.growth||defaultRules).map(([k,v])=>k+' '+v.join(' ')).join('\n');
 if(op==='growth')return show('成员成长 · '+(c.growth?'已设置，自动删除模式执行':'关闭')+'\n'+(c.everyone?'全员计数':'保留老成员权限，仅限制新人')+'\n按最近 N 天有效发言累计，达标后保留。\n'+(c.growth?'当前':'推荐')+'规则（类型 / 天 / 条）\n'+rules+'\n纯文字至少 '+(c.minLen||3)+' 字，间隔 '+(c.cool||30)+' 秒，每日最多 '+(c.daily||20)+' 条。',[
 [b('编辑成长规则','input','growth'),b('计数条件','input','limits')],
 [b('保留原有成员','scope','old'),b('全员重新开始','scope','all')],
 [b(mark('unlockNotify')+'解锁通知','flag','unlockNotify')],
 [b('关闭成长限制','flag','growth')],...back]);
 if(op==='scope')return show(opt==='all'?'本群所有普通成员从零开始，原解锁状态失效，无法撤销。保留处罚记录。':'保留当前全部成员原有发言权限，以后进群的新人开始计算。原成长限制将解除。',[[b('确认更改范围','applyScope',opt)],...back]);
 if(op==='applyScope')return save({everyone:opt==='all',growthId:String(await kv.incr('serial')),growth:c.growth||defaultRules});
 if(op==='guard')return show('内容过滤 · 修改后立即生效\n重复检测仅处理同一人 10 分钟内第 3 次及以后的相同长文或媒体，不累计广告。刷屏按固定 10 秒内第 6 条起算。\n关键词'+(c.exact?'整句匹配':'包含即命中')+'，共 '+c.words.length+' 个。',[
 [b(mark('links')+'链接','toggle','links'),b(mark('forward')+'转发','toggle','forward'),b(mark('mentions')+'提及','flag','mentions')],
 [b(mark('flood')+'刷屏','toggle','flood'),b(mark('repeat')+'重复','flag','repeat')],
 [b('关键词列表','edit','words'),b('增删单词','input','more'),b(mark('exact')+'整句','flag','exact')],
 [b('分项处理','actions')],[b('放行域名','input','domains'),b('测试规则','input','trial')],...back]);
 if(op==='actions'||op==='action'){
 const names={word:'关键词',link:'链接',forward:'转发',mention:'提及',repeat:'重复',flood:'刷屏'};
 if(op==='action'){
 const [field,v]=opt.split('.');check(Object.hasOwn(names,field)&&['默认','记录','撤回','提醒','广告','禁言'].includes(v));
 if(['广告','禁言'].includes(v))await enforce(g,access);
 if(v==='广告')check(c.strikes,'请先开启阶梯处罚');
 return save({actions:{...(c.actions||{}),[field]:v}})
 }
 if(opt&&Object.hasOwn(names,opt))return show(names[opt]+' · 立即生效。禁言为永久，提醒会撤回并在群里提示。广告需开启阶梯处罚。', [['默认','记录','撤回'],['提醒','广告','禁言']].map(row=>row.map(v=>b(v,'action',opt+'.'+v))).concat(back));
 return show('选择一条规则修改处理方式，检测开关仍在内容过滤页。',Object.entries(names).map(([k,v])=>[b(v+' · '+(c.actions?.[k]||'默认'),'actions',k)]).concat(back))
 }
 if(op==='night')return show('宵禁 · 北京时间 '+(c.night||'未设置')+'\n星期 '+(c.days||'1234567')+'\n'+(c.native?'原生全群禁言':c.night?'旧版撤回模式，重新设置时段启用原生禁言':'设置后自动删除模式下生效')+'。全群权限包含白名单普通成员。',[[b('设置或关闭时段','field','night'),b('星期','input','days')],[b('提前解除 / 恢复权限','restoreNight')],...back]);
 if(op==='restoreNight'){await enforce(g,access);return show(await syncNight(g,'restore'),back)}
 if(op==='content')return show('群消息 · '+groups[id],[
 [b('欢迎语','section','welcome'),b('入群与警告验证','section','quiz')],
 [b('自动回复 '+autoRules(c).length,'auto'),b('公告管理','section','notice')],
 [B('模板中心','tpl')],...back]);
 if(op==='section'){
 const label=c[opt+'Name']||(c[opt+'Buttons']?.length?'原有按钮':'无');
 const pick=b('选择按钮 · '+label,'choose',opt),prev=[b('返回群消息','content')];
 if(opt==='welcome')return show('欢迎语 · '+(c.welcome?'已设置':'未设置'),[[b('设置欢迎语','edit','welcome'),b('预览欢迎','preview')],[pick],[b('清理 '+(c.welcomeTTL??(c.cleanIn||c.join?30:0))+' 秒','ttl')],prev]);
 if(opt==='quiz')return show('验证消息 · 模板显示在答题选项下方。',[[pick],[b('验证与处罚设置','protect')],prev]);
 if(opt==='notice')return show('公告管理 · '+(c.notice?.time||'未定时')+'\n临时公告可在预览时单独更换按钮。',[[b('临时公告','input','instant'),b('定时公告','field','notice')],[pick],[b('发送日','input','week'),b(mark('pin')+'置顶','flag','pin'),b(mark('sound')+'有声','flag','sound')],prev])
 }
 if(op==='ttl')return save({welcomeTTL:({0:30,30:60,60:300,300:0})[c.welcomeTTL??(c.cleanIn||c.join?30:0)]??0});
 if(op==='preview'){check(c.welcome,'请先设置欢迎语');await publish(u,c.welcome,c.welcomeButtons,m.from,groups[id]);return show('欢迎语预览，人数变量以接收聊天为准。',back)}
 if(op==='tools')return show('更多管理',[[b('今日统计','stats'),b('最近记录','logs')],[b('复制规则','copy'),b('多群批量配置','batch')],[b('备份设置','backup'),b('恢复设置','recover')],...back]);
 if(op==='backup'){await kv.set('backup:'+g,c);return show('已保存本群最新设置快照，不含成员进度和处罚。',back)}
 if(op==='recover')return show('恢复本群上次快照并切回观察。保留目前的成长范围、成员记录和定时公告。',[[b('确认恢复','recoverYes')],...back]);
 if(op==='recoverYes'){
 const snap=await get('backup:'+g);check(snap,'没有备份');await enforce(g,access);
 const patch={};for(const k of Object.keys(c))if(!(k in snap))patch[k]=Array.isArray(c[k])?[]:false;
 return save({...patch,...snap,mode:'observe',growthId:c.growthId||'0',everyone:!!c.everyone,notice:c.notice||false})
 }
 if(op==='logs')return show((await get('events:'+g)||[]).map(([t,i,w])=>new Date((t+28800)*1000).toISOString().slice(5,16)+' '+i+' '+w).join('\n')||'暂无记录',back);
 if(op==='flag'){
 check(['growth','unlockNotify','mentions','repeat','exact','contains','replyOff','pin','sound'].includes(opt));
 if(opt==='pin'&&!c.pin)check(can(access.user,'can_pin_messages')&&can(access.self,'can_pin_messages'),'双方需要置顶权限');
 return save({[opt]:opt==='growth'?false:!c[opt]})
 }
 const k=pending?.field||opt;
 if(op==='input'){
 check(Object.hasOwn(tips,k));await kv.set(input,{g:id,r,field:k},{ttl:600});
 return show(tips[k]+(k==='growth'?'\n'+rules:''),back)
 }
 const dk='draft:'+u;
 if(k==='instant'&&pending||op==='pick'){
 let p=pending?{g,r:c.rev,body:capture(m),rows:c.noticeButtons||[],name:c.noticeName||'',ids:[id],n:String(await kv.incr('serial'))}:await get(dk);
 if(pending){await kv.delete(input);await publish(u,p.body,c.noticeButtons,m.from,groups[id])}
 else{
 const [n,a]=opt.split('.');check(p&&p.g===g&&p.r===r&&p.n===n);
 if(a==='choose')return picker(u,btnForDraft,n,show,back);
 function btnForDraft(t,act,v){return b(t,'pick',n+'.set.'+v.split('.').slice(1).join('.'))}
 if(a==='set'){const [, ,tid,rev]=opt.split('.');Object.assign(p,await selection(u,tid,rev));await publish(u,p.body,p.rows,m.from,groups[id])}
 if(a==='send'){
 check(p.ready&&await kv.add('sent:'+n,1,{ttl:3600}));
 const res=[];
 for(const dst of p.ids)try{const auth=await rights(+dst,u);check(!c.pin||can(auth.user,'can_pin_messages')&&can(auth.self,'can_pin_messages'));await announce(+dst,{...c,noticeButtons:p.rows,title:groups[dst]},p.body);res.push('✓ '+groups[dst])}catch{res.push('待核实 '+dst)}
 return show(res.join('\n').slice(0,3900),back)
 }
 p.ready=a==='review';
 if(a==='all')p.ids=Object.keys(groups);
 else if(a==='none')p.ids=[];
 else if(groups[a])p.ids=p.ids.includes(a)?p.ids.filter(v=>v!==a):[...p.ids,a];
 p.n=String(await kv.incr('serial'))
 }
 await kv.set(dk,p,{ttl:600});const btn=(t,x)=>b(t,'pick',p.n+'.'+x);
 if(p.ready&&p.ids.length)return show('立即发送到以下群？\n'+p.ids.map(v=>groups[v].slice(0,45)+' '+v).join('\n'),[[btn('确认发布','send')],...back]);
 return show('选择群 · 已选 '+p.ids.length,[[btn('选择按钮 · '+(p.name||(p.rows?.length?'原有按钮':'无')),'choose')],[btn('全选','all'),btn('取消全选','none')],...Object.keys(groups).map(v=>[btn((p.ids.includes(v)?'✓ ':'○ ')+groups[v],v)]),...(p.ids.length?[[btn('核对群组','review')]]:[]),...back])
 }
 if(!pending)return;
 let v=text;
 if(k==='growth')v=parseRules(text);
 else if(k==='limits'){
 const [minLen,cool,daily,...extra]=text.split(/\s+/).map(Number);check(!extra.length&&[minLen,cool,daily].every(Number.isInteger)&&minLen>=1&&minLen<=100&&cool>=1&&cool<=3600&&daily>=1&&daily<=3000,tips[k]);await kv.delete(input);return save({minLen,cool,daily})
 }else if(k==='days'||k==='week')check(/^[1-7]{1,7}$/.test(text),tips[k]);
 else if(k==='expire'){check(['0','7','30'].includes(text),tips[k]);v=+text}
 else if(k==='domains'){v=text==='-'?[]:text.toLowerCase().split(/\s+/);check(v.length<=100&&v.every(x=>/^[a-z0-9.-]{1,100}$/.test(x)),tips[k])}
 else if(k==='trial'){await kv.delete(input);return show('检测结果 · '+(match(m,c)||'未命中'),back)}
 else if(k==='more'){
 const a=new Set(c.words);for(const line of text.split('\n')){const w=normalize(line.slice(1).trim());check(/^[+-]/.test(line)&&w&&w.length<=48,tips[k]);if(line[0]==='+')a.add(w);else a.delete(w)}
 check(a.size<=100,'最多100个');await kv.delete(input);return save({words:[...a]})
 }else throw Error('请重新打开菜单');
 await kv.delete(input);return save({[k]:v})
}
