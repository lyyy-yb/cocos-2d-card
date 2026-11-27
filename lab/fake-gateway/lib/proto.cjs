#!/usr/bin/env node
/* 契约编解码：复用 protocol/ts 静态产物，不重写任何 protobuf 规则。 */
'use strict';
const path = require('path');

const ROOT = path.resolve(__dirname, '../../..');
const staticProto = require(path.join(ROOT, 'protocol/ts/net.js'));
const root = staticProto.default && staticProto.default.net ? staticProto.default : staticProto;

const TO_OBJECT = { defaults: true, longs: Number, bytes: Uint8Array };

function typeFor(cmd) {
  const pair = require(path.join(ROOT, 'lab/contracts/cmd-table.json')).commands.find((c) => c.cmd === cmd);
  if (!pair) throw new Error(`cmd=${cmd} 未登记在 lab/contracts/cmd-table.json`);
  return pair;
}

function message(cmd, kind) {
  const pair = typeFor(cmd);
  const msg = root[pair.ns][kind === 'request' ? pair.request : pair.response];
  if (!msg) throw new Error(`proto 消息不存在: ${pair.ns}.${kind}`);
  return msg;
}

function encodeFrame(frame) {
  const m = root.net.Frame;
  return new Uint8Array(m.encode(m.fromObject({
    seq: frame.seq || 0,
    cmd: frame.cmd,
    code: frame.code || 0,
    traceId: frame.traceId || '',
    rid: frame.rid || '',
    body: frame.body instanceof Uint8Array ? frame.body : new Uint8Array(frame.body || []),
  })).finish());
}

function decodeFrame(bytes) {
  const m = root.net.Frame;
  return m.toObject(m.decode(bytes), TO_OBJECT);
}

function encodeBody(cmd, object) {
  const m = message(cmd, 'request');
  return new Uint8Array(m.encode(m.fromObject(object || {})).finish());
}

function decodeBody(cmd, bytes) {
  const m = message(cmd, 'response');
  return m.toObject(m.decode(bytes || new Uint8Array(0)), TO_OBJECT);
}

function encodeResponseBody(cmd, object) {
  const m = message(cmd, 'response');
  return new Uint8Array(m.encode(m.fromObject(object || {})).finish());
}

/** 动态事件行：字段 kind 与 0a-7 网关一致（1 数值 / 2 文本 / 3 布尔 / 4 数值数组）。 */
function toProtoEvents(events) {
  return (events || []).map((e) => {
    const fields = Object.keys(e)
      .filter((k) => k !== 't' && k !== 'type')
      .map((key) => {
        const v = e[key];
        if (typeof v === 'number') return { key, kind: 1, num: String(v) };
        if (typeof v === 'boolean') return { key, kind: 3, value: String(v) };
        if (Array.isArray(v)) return { key, kind: 4, nums: v.map(String) };
        return { key, kind: 2, value: String(v) };
      });
    return { t: String(e.t), type: e.type, fields };
  });
}

function errorText(code, msg) {
  return new TextEncoder().encode(msg || `lab error code=${code}`);
}

module.exports = {
  root,
  typeFor,
  encodeFrame,
  decodeFrame,
  encodeBody,
  decodeBody,
  encodeResponseBody,
  toProtoEvents,
  errorText,
};

if (require.main === module) {
  const f = encodeFrame({ seq: 1, cmd: 1003, code: 0, traceId: 't', rid: 'r', body: encodeBody(1003, { echo: 'ping' }) });
  console.log('frame bytes', f.length, JSON.stringify(decodeFrame(f)));
}
