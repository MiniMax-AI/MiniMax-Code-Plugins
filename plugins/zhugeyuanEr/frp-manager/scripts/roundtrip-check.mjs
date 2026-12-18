// @ts-check
/**
 * 只读自检：确认配置读写模块能解析本机 frpc.toml，且无改动回写后与原文逐字节一致。
 * 不写任何文件，也不打印密钥。
 */
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { applyChanges, maskText, parseDocument, readModel, validateModel } from '../miniapp/node/frp-config.mjs';

const path = process.argv[2] || process.env.FRP_MANAGER_CONFIG
  || join(homedir(), 'Library/Application Support/Multica Local/frp/frpc.toml');
const text = await readFile(path, 'utf8');
const doc = parseDocument(text);
const model = readModel(doc);
const applied = applyChanges(doc, model, model);
const { errors, warnings } = validateModel(model);

console.log('文件：' + path);
console.log('可表单编辑：' + (doc.problems.length === 0 ? '是' : '否'));
for (const problem of doc.problems) console.log('  第 ' + problem.line + ' 行：' + problem.reason);
console.log('服务端：' + model.serverAddr + ':' + model.serverPort + ' · 鉴权 ' + model.authMethod + ' · TLS ' + model.tlsEnable + ' · 日志 ' + (model.logLevel || '（未设置）'));
console.log('隧道：' + (model.proxies.map((proxy) => proxy.name + '（' + proxy.type + ' ' + proxy.localIP + ':' + proxy.localPort + '）').join('、') || '（无）'));
console.log('未纳入表单的字段：' + ([...model.otherRootKeys, ...model.proxies.flatMap((proxy) => proxy.otherKeys)].join('、') || '（无）'));
console.log('校验错误：' + (errors.length ? errors.join('；') : '无'));
console.log('校验提醒：' + (warnings.length ? warnings.join('；') : '无'));
console.log('无改动回写后与原文一致：' + (applied.text === text ? '是' : '否'));
if (process.argv.includes('--masked')) console.log('\n' + maskText(doc));
