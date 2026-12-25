import {api,kv} from 'sdk';
import {get,check} from './base.js';
function parseRows(lines){
 check(lines.length>0&&lines.length<=6,'请填写 1–6 行按钮');
 return lines.map((line,i)=>{
 const cells=line.replace(/\|\|/g," | ").replace(/｜/g,'|').split(/\s+\|\s+|\|(?=\s*(?:蓝|绿|红|默认)\s)/);
 check(cells.length<=3,'第'+(i+2)+'行超过3个按钮');
 return cells.map((cell,j)=>{
 const fail='第'+(i+2)+'行第'+(j+1)+'个按钮，请用「绿 📞 联系我 - t.me/afei751」';
 let s=cell.trim().replace(/^(.+?)\s+(https?:\/\/\S+)\s+(蓝|绿|红|默认)$/,'$3 $1 - $2'),style;
 const c=s.match(/^(蓝|绿|红|默认)(?=\s|[^\u4e00-\u9fff])/);
 if(c){style=({蓝:'primary',绿:'success',红:'danger'})[c[1]];s=s.slice(c[0].length).trim()}
 const m=s.match(/^(.+?)(https?:\/\/[^\s|]+|t\.me\/[^\s|]+)$/i)||s.match(/^(.+?)(?:\s*[-—–]\s*|\s+)((?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/?#][^\s|]*)?|@[\w]+)$/i);
 check(m,fail);
 let text=m[1].trim().replace(/[-—–]$/,'').trim();
 let url=m[2].replace(/^@/,'t.me/');
 if(!/^https?:\/\//i.test(url))url='https://'+url;
 check(text&&text.length<=64&&!text.includes('://')&&/^https?:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d+)?(?:[/?#][^\s|]*)?$/i.test(url),fail);
 const icon=text.match(/\{tg:(\d{1,24}):([^{}]+)\}/);
 if(icon){text=text.replace(icon[0],'').trim();check(text&&!text.includes('{tg:'),'每个按钮限一个自定义表情，旁边需要文字')}
 return {text,url,...(icon?{icon_custom_emoji_id:icon[1]}:{}),...(style?{style}:{})}
 })
 })
}
export function iconLines(m,n){
 let t=m.text.slice(n);
 for(const e of (m.entities||[]).filter(e=>e.type==='custom_emoji'&&e.offset>=n).sort((a,b)=>b.offset-a.offset)){
 const i=e.offset-n;
 t=t.slice(0,i)+'{tg:'+e.custom_emoji_id+':'+t.slice(i,i+e.length)+'}'+t.slice(i+e.length)
 }
 return t.split('\n')
}
export function buttons(s){return parseRows(s.split('\n'))}
export async function request(method,args){
 try{return await api[method](args)}catch(e){
 const rows=args.reply_markup?.inline_keyboard;
 if(Number(e.code??e.error_code)!==400||!rows?.some(r=>r.some(b=>b.icon_custom_emoji_id)))throw e;
 return api[method]({...args,reply_markup:{inline_keyboard:rows.map(row=>row.map(({icon_custom_emoji_id,...b})=>b))}})
 }
}
export function capture(m){
 const text=m.text||m.caption||'',kind=m.photo?'photo':m.animation?'animation':m.video?'video':'';
 check(!m.media_group_id&&(text||kind)&&text.length<=900,'请发文字或单张图、视频、GIF，可带说明，最多 900 字。');
 return {text,kind,file:kind==='photo'?m.photo.at(-1).file_id:kind?m[kind].file_id:'',entities:m.entities||m.caption_entities||[]}
}
export async function publish(g,value,rows=[],user={},title='',silent=true,replyId){
 let {text,kind,file,entities=[]}=typeof value==='string'?{text:value}:value;
 const name=user.first_name||String(user.id||'群友');
 const vars={NAME:name,MENTION:name,USERNAME:user.username?'@'+user.username:name,ID:String(user.id||''),GROUP:title,TIME:new Date(Date.now()+28800000).toISOString().slice(0,16).replace('T',' ')};
 if(text.includes('{COUNT}'))vars.COUNT=String(await api.getChatMemberCount({chat_id:g}));
 const replacements=[...text.matchAll(/\{(NAME|MENTION|USERNAME|ID|GROUP|TIME|COUNT)\}/g)].reverse();
 entities=entities.map(x=>({...x}));
 for(const m of replacements){
 const i=m.index,v=vars[m[1]],d=v.length-m[0].length;
 entities=entities.filter(e=>{
 if(e.offset>=i+m[0].length)e.offset+=d;
 else if(e.offset<=i&&e.offset+e.length>=i+m[0].length)e.length+=d;
 else if(e.offset+e.length>i)return false;
 return true
 });
 text=text.slice(0,i)+v+text.slice(i+m[0].length);
 if(m[1]==='MENTION'&&user.id)entities.push({type:'text_link',url:'tg://user?id='+user.id,offset:i,length:v.length})
 }
 entities.sort((a,b)=>a.offset-b.offset||b.length-a.length);
 if(value==='你的 Telegram 数字 ID 是 {ID}'&&user.id)entities.push({type:'code',offset:text.length-vars.ID.length,length:vars.ID.length});
 const args={chat_id:g,...(replyId?{reply_parameters:{message_id:replyId}}:{}),disable_notification:silent,...(rows.length?{reply_markup:{inline_keyboard:rows}}:{})};
 if(!kind)return request('sendMessage',{...args,text,entities,link_preview_options:{is_disabled:true}});
 const p={...args,[kind]:file,caption:text,caption_entities:entities};
 return request(kind==='photo'?'sendPhoto':kind==='video'?'sendVideo':'sendAnimation',p)
}
export async function announce(g,c,body){
 const result=await publish(g,body,c.noticeButtons,{},c.title,!c.sound);
 if(c.pin)await api.pinChatMessage({chat_id:g,message_id:result.message_id,disable_notification:true}).catch(()=>{});
 return result
}
