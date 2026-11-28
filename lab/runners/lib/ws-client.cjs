#!/usr/bin/env node
/* 实验室 WS 探针：只用于收发 protobuf Frame，不复用游戏业务客户端。 */
'use strict';
const proto = require('../../fake-gateway/lib/proto.cjs');

function connect(url, protocols) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, protocols);
    ws.binaryType = 'arraybuffer';
    const timer = setTimeout(() => reject(new Error('WS 连接超时')), 5000);
    ws.onopen = () => { clearTimeout(timer); resolve(ws); };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('WS 连接失败')); };
  });
}

function request(ws, cmd, bodyObj, seq, rid = 'rid-parity') {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`cmd=${cmd} 响应超时`)), 5000);
    const onMessage = (ev) => {
      const f = proto.decodeFrame(Buffer.from(ev.data));
      if (f.cmd >= 10000 || f.seq !== seq) return;
      ws.removeEventListener('message', onMessage);
      clearTimeout(timer);
      resolve(f);
    };
    ws.addEventListener('message', onMessage);
    const body = proto.encodeBody(cmd, bodyObj || {});
    ws.send(Buffer.from(proto.encodeFrame({ seq, cmd, code: 0, traceId: '', rid, body })));
  });
}

module.exports = { connect, request };
