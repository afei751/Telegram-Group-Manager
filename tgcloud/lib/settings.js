import {capture} from './content.js';
import {kv,api} from 'sdk';
import {get,rights,can,button as B,check,change} from './base.js';
import {schedule} from './extra.js';
const tips={
 delay:'新人限时发言：输入 0–1440 分钟。期间发言自动撤回，0 关闭。',
 minutes:'禁言时长：输入 1–43200 分钟。入群验证失败、广告答错或超时、第三次广告共用。',
 night:'北京时间每天一个时段，可跨午夜。例如 23:00-07:30。自动关闭群聊，结束后恢复原权限。',
 white:'免除自动过滤、验证和处罚，全群宵禁仍生效。填写成员数字 ID，空格或换行分隔，最多 100 人。不会解除已有禁言。',
 notice:'每天一次，北京时间。可发图片或视频，在说明首行写时间，第二行写正文。第一行时间，其余为正文。例如：\n09:30\n请阅读群规。宵禁及暂停期间跳过。'
};
const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const seq=async()=>String(await kv.incr('serial'));
const fields=['actions','exact','repeat','domains','mentions','native','days','adOnly','expire','links','forward','flood','words','night','delay','join','strikes','minutes','cleanIn','cleanOut'];
export function parse(field,t){
 if(field==='minutes'||field==='delay'){
 check(/^\d+$/.test(t)&&+t>=(field==='minutes'?1:0)&&+t<=(field==='minutes'?43200:1440),tips[field]);return +t
 }
 if(field==='night'){
 const a=t.split('-');check(a.length===2&&a.every(x=>time.test(x))&&a[0]!==a[1],tips[field]);return t
 }
 if(field==='white'){
 const ids=[...new Set(t.split(/[\s,，]+/))];
 check(ids.length<=100&&ids.every(i=>/^[1-9]\d*$/.test(i)&&Number.isSafeInteger(+i)),tips[field]);return ids.map(Number)
 }
 if(field==='notice'){
 const [at,...lines]=t.split('\n'),body=lines.join('\n').trim();check(time.test(at)&&body&&body.length<=1500,tips[field]);return {time:at,body}
 }
 throw Error('请重新打开群消息菜单')
}
export async function enforce(g,a){
 check(can(a.user,'can_restrict_members')&&can(a.self,'can_restrict_members'),'管理员和机器人都需要限制成员权限。');
 check((await api.getChat({chat_id:g})).type==='supergroup','入群验证和阶梯禁言需要超级群。')
}
export async function settings({m,u,g,id,c,groups,access,op,opt,r,pending,text,input,show,save,back}){
 const b=(label,act,k='')=>B(label,act+':'+id+':'+c.rev+':'+k);
 const mark=k=>c[k]?'✓ ':'○ ';
 const k=pending?.field||opt;
 if(op==='protect')return show(groups[id]+' · 新人与处罚\n仅在自动删除模式执行。修改立即生效。\n前两次广告各答题一次；答错、超时或第三次禁言。题目 120 秒有效，禁言需手动解除。\n新人限时会撤回全部发言，建议设 0 改用成长限制。',[
 [b(mark('join')+'入群验证','switch','join'),b(mark('strikes')+'阶梯处罚','switch','strikes')],
 [b(mark('cleanIn')+'删进群消息','switch','cleanIn'),b(mark('cleanOut')+'删退群消息','switch','cleanOut')],
 [b('新人限时 '+(c.delay||0)+' 分','field','delay'),b(mark('anti')+'防反复进群','switch','anti')],
 [b(mark('adOnly')+'仅关键词计广告','switch','adOnly'),b('白名单 '+(c.white?.length||0),'field','white')],[b('广告累计期','input','expire')],...back]);
 if(op==='switch'){
 check(['join','strikes','anti','adOnly','cleanIn','cleanOut'].includes(k));
 if(!c[k]&&['join','strikes','anti'].includes(k))await enforce(g,access);
 return save({[k]:!c[k]})
 }
 if(op==='field'&&k!=='minutes'&&Object.hasOwn(tips,k)){
 const value=k==='white'?c.white?.join('\n'):k==='replies'?c.replies?.map(x=>x.join('=')).join('\n'):k==='notice'?(c.notice?c.notice.time+'\n'+(c.notice.body?.text||c.notice.body):''):c[k];
 await kv.set(input,{g:id,r,field:k},{ttl:600});
 return show(tips[k]+'\n发送后覆盖原设置。当前：\n'+String(value|| (k==='minutes'?1440:'未设置')).slice(0,3400),[[b(k==='minutes'?'恢复默认':'关闭并清空','reset',k)],...back])
 }
 if(op==='reset'||pending){
 check(k!=='minutes'&&Object.hasOwn(tips,k));
 let value=op==='reset'?({minutes:1440,white:[],replies:[],delay:0,night:'',notice:false})[k]:parse(k,k==='notice'&&m.caption?m.caption:text);
 if(k==='notice'&&pending&&m.caption){
 const first=m.caption.indexOf('\n')+1;
 value.body=capture({...m,caption:m.caption.slice(first),caption_entities:(m.caption_entities||[]).filter(e=>e.offset>=first).map(e=>({...e,offset:e.offset-first}))})
 }
 if(k==='notice'&&value){
 value.token=await seq();await schedule(g,{notice:value})
 }
 const patch={[k]:value};
 if(k==='night')patch.native=!!value;
 if(pending)await kv.delete(input);
 return save(patch)
 }
 if(op==='batch'||op==='bulk'){
 const key='bulk:'+u,ids=Object.keys(groups).filter(x=>x!==id);
 check(ids.length,'先在其他群发送 /bind。');
 let p=op==='batch'?{id,r,ids:[],token:await seq()}:await get(key);
 const [token,action]=opt.split('.');
 if(op==='bulk'){
 check(p&&p.r===r&&p.id===id&&p.token===token);
 if(action==='all')p.ids=ids;
 else if(action==='none')p.ids=[];
 else if(action==='apply'||action==='review'){
 check(p.ids.length&&p.ids.every(i=>ids.includes(i)));
 if(action==='review'){
 p.token=await seq();p.ready=true;
 await kv.set(key,p,{ttl:600});
 return show('确认覆盖以下 '+p.ids.length+' 个群的防护规则？目标将回到观察，暂停群保持暂停。\n'+p.ids.map(i=>groups[i].slice(0,40)+' '+i).join('\n'),[[b('确认应用','bulk',p.token+'.apply')],...back])
 }
 check(p.ready&&await kv.add('applied:'+token,1,{ttl:3600}));
 const report=[];
 for(const dst of p.ids){
 try{
 const a=await rights(Number(dst),u);
 const old=await get('group:'+dst);check(old);
 if(c.join||c.strikes||c.anti||c.minutes||old.join||old.strikes||Object.values(c.actions||{}).includes('禁言')||Object.values(old.actions||{}).includes('禁言'))await enforce(Number(dst),a);
 check(!await get('nightLock:'+dst),'请先恢复群权限');
 const next={...old,rev:await seq(),mode:old.mode==='off'?'off':'observe'};
 next.epoch=next.rev;
 for(const f of fields){if(c[f]===undefined)delete next[f];else next[f]=c[f]}
 await change('group:'+dst,old,next);report.push('✓ '+groups[dst].slice(0,40)+' '+dst)
 }catch{report.push('跳过 '+dst+'，检查权限或重试')}
 }
 return show(report.join('\n'),back)
 }else{
 check(ids.includes(action));p.ids=p.ids.includes(action)?p.ids.filter(i=>i!==action):p.ids.concat(action)
 }
 }
 const btn=(t,i)=>b(t,'bulk',p.token+'.'+i);
 await kv.set(key,p,{ttl:600});
 return show('来源：'+groups[id]+' · 已选 '+p.ids.length+' 个目标\n复制过滤、验证、处罚、进退群清理、宵禁。保留各群白名单、公告、回复及欢迎语。',[[btn('全选','all'),btn('取消全选','none')],...(p.ids.length?[[btn('核对目标','review')]]:[]),...ids.map(i=>[btn((p.ids.includes(i)?'✅ ':'⬜ ')+groups[i],i)]),...back])
 }
}
