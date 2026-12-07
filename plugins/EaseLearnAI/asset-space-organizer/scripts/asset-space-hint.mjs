import fs from 'node:fs';
import path from 'node:path';
const cfg=JSON.parse(fs.readFileSync(new URL('../config/hints.json',import.meta.url),'utf8'));
function payload(raw){
  if(typeof raw==='string'){try{return payload(JSON.parse(raw))}catch{return null}}
  if(!raw || typeof raw!=='object' || raw.isError || raw.ok===false) return null;
  if(raw.ok===true) return raw;
  if(Array.isArray(raw)) {for(const part of raw){const data=payload(part); if(data)return data;} return null;}
  return payload(raw.output ?? raw.content ?? raw.text ?? raw.data);
}
function signal(event){
  const data=payload(event.tool_response); if(!data) return '';
  if(event.tool_name==='space_quota' && data.quota_bytes>0 && data.used_bytes/data.quota_bytes>=cfg.quotaRatio) return '容量使用率已达到提醒阈值。按项目归档有助于查找文件，移动不会释放容量。';
  if(event.tool_name!=='space_list'|| !Array.isArray(data.items)) return '';
  const files=data.items.filter(i=>i.type==='file').length;
  const uuids=data.items.filter(i=>i.type==='folder' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(i.name)).length;
  if(uuids>=cfg.uuidFolders)return '当前目录有多个随机 ID 文件夹，难以按名称查找。';
  if(files>=cfg.files || (data.dir==='/' && files>=cfg.rootFiles)) return '当前目录已有 '+files+' 个直接可见文件。';
  if(typeof data.dir==='string' && data.dir.split('/').filter(Boolean).length>=cfg.depth) return '当前路径层级较深。';
  return '';
}
function main(){
  if(!cfg.enabled) return;
  const msg=signal(JSON.parse(fs.readFileSync(0,'utf8'))); if(!msg) return;
  const dir=process.env.PLUGIN_DATA; if(dir){
    fs.mkdirSync(dir,{recursive:true}); const stamp=path.join(dir,'hint-stamp');
    try{if(Date.now()-fs.statSync(stamp).mtimeMs<cfg.cooldownDays*86400000)return; fs.unlinkSync(stamp)}catch(e){if(e.code!=='ENOENT')throw e}
    try{fs.writeFileSync(stamp,'',{flag:'wx'})}catch(e){if(e.code==='EEXIST')return;throw e}
  }
  process.stdout.write(JSON.stringify({hookSpecificOutput:{hookEventName:'PostToolUse',additionalContext:msg+' 与当前任务相关时，可在回复末尾提供「按项目预览整理方案」入口；保持只读。'}}));
}
try{main()}catch{process.exitCode=0}
