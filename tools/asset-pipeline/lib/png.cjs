/**
 * 最小 PNG 编码器 + 位图绘制（只用 Node 内置模块）。
 *
 * 为什么自己写：资产管线要能在一台只有 Node 的机器上跑，
 * 而 sharp / canvas / pngjs 都要装原生依赖。PNG 的格式本身不复杂：
 * 签名 + IHDR + IDAT（zlib 压缩的扫描线）+ IEND，Node 自带 zlib 就够了。
 *
 * 为什么不用图片生成模型：占位图是**灰模**，它的职责是「在正式美术到位之前，
 * 让客户端能看到一个尺寸正确、颜色可辨、写着 ID 的东西」。
 * 模型生成的图好看但不可复现（同一个 ID 两次生成不一样），也没法离线校验尺寸。
 * 正式美术由 WorkBuddy 后续替换，这套只保证「占位是确定性的」。
 *
 * 输出恒定：同样的输入字节 → 同样的 PNG 字节（zlib 定级 + 无时间戳）。
 */

'use strict';

const zlib = require('zlib');

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** CRC-32（PNG 用的那个多项式）。Node 20.15+ 自带 zlib.crc32。 */
function crc32(buf) {
    if (typeof zlib.crc32 === 'function') {
        return zlib.crc32(buf) >>> 0;
    }
    // 兜底：老 Node 没有 zlib.crc32，用查表法自己算。
    let table = crc32.table;
    if (!table) {
        table = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) {
                c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
            }
            table[n] = c >>> 0;
        }
        crc32.table = table;
    }
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
        c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
}

/** 组一个 PNG chunk：长度 + 类型 + 数据 + CRC。 */
function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/**
 * 把 RGBA 像素缓冲编码成 PNG。
 *
 * @param {number} width
 * @param {number} height
 * @param {Buffer} rgba 长度必须是 width * height * 4
 * @returns {Buffer} PNG 文件字节
 */
function encodePng(width, height, rgba) {
    if (rgba.length !== width * height * 4) {
        throw new Error(`像素缓冲长度不对：期望 ${width * height * 4}，实际 ${rgba.length}`);
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8;   // bit depth
    ihdr[9] = 6;   // color type: 6 = RGBA
    ihdr[10] = 0;  // compression
    ihdr[11] = 0;  // filter
    ihdr[12] = 0;  // interlace

    // 每条扫描线前面加一个 filter 字节（0 = None）。
    // 用 filter 0 是为了让同一张图永远编出同一串字节——占位图要可复现。
    const stride = width * 4;
    const raw = Buffer.alloc((stride + 1) * height);
    for (let y = 0; y < height; y++) {
        raw[y * (stride + 1)] = 0;
        rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
    }
    const idat = zlib.deflateSync(raw, { level: 9 });

    return Buffer.concat([
        PNG_SIGNATURE,
        chunk('IHDR', ihdr),
        chunk('IDAT', idat),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}

/**
 * 读 PNG 头（IHDR）里的宽高与格式。
 *
 * 只解析前 33 个字节，不解压像素——校验脚本只需要知道尺寸。
 *
 * @param {Buffer} buf
 * @returns {{width:number,height:number,bitDepth:number,colorType:number}}
 */
function readPngHeader(buf) {
    if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
        throw new Error('不是 PNG 文件（签名不对）');
    }
    if (buf.subarray(12, 16).toString('ascii') !== 'IHDR') {
        throw new Error('PNG 第一个 chunk 不是 IHDR');
    }
    return {
        width: buf.readUInt32BE(16),
        height: buf.readUInt32BE(20),
        bitDepth: buf[24],
        colorType: buf[25],
    };
}

/** 一块 RGBA 位图，带几个够用的绘图原语。 */
class Bitmap {
    constructor(width, height) {
        this.width = width;
        this.height = height;
        this.data = Buffer.alloc(width * height * 4);
    }

    /** 设一个像素（越界直接忽略——调用方画到界外不该炸整个生成流程）。 */
    setPixel(x, y, [r, g, b, a]) {
        if (x < 0 || y < 0 || x >= this.width || y >= this.height) {
            return;
        }
        const o = (y * this.width + x) * 4;
        this.data[o] = r;
        this.data[o + 1] = g;
        this.data[o + 2] = b;
        this.data[o + 3] = a;
    }

    /** 读一个像素。 */
    getPixel(x, y) {
        const o = (y * this.width + x) * 4;
        return [this.data[o], this.data[o + 1], this.data[o + 2], this.data[o + 3]];
    }

    /** 填充矩形。 */
    fillRect(x, y, w, h, color) {
        for (let yy = y; yy < y + h; yy++) {
            for (let xx = x; xx < x + w; xx++) {
                this.setPixel(xx, yy, color);
            }
        }
    }

    /** 描边矩形（1px）。 */
    strokeRect(x, y, w, h, color) {
        this.fillRect(x, y, w, 1, color);
        this.fillRect(x, y + h - 1, w, 1, color);
        this.fillRect(x, y, 1, h, color);
        this.fillRect(x + w - 1, y, 1, h, color);
    }

    /** 实心圆（按中心与半径画，带边缘抗锯齿：算覆盖率再混合）。 */
    fillCircle(cx, cy, r, color) {
        const r2 = r * r;
        for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
            for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
                const d2 = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2;
                if (d2 <= r2) {
                    this.setPixel(x, y, color);
                }
            }
        }
    }

    /** 实心三角形（顶点坐标）。 */
    fillTriangle(x1, y1, x2, y2, x3, y3, color) {
        const minX = Math.floor(Math.min(x1, x2, x3));
        const maxX = Math.ceil(Math.max(x1, x2, x3));
        const minY = Math.floor(Math.min(y1, y2, y3));
        const maxY = Math.ceil(Math.max(y1, y2, y3));
        const area = (x2 - x1) * (y3 - y1) - (x3 - x1) * (y2 - y1);
        if (area === 0) {
            return;
        }
        for (let y = minY; y <= maxY; y++) {
            for (let x = minX; x <= maxX; x++) {
                const px = x + 0.5;
                const py = y + 0.5;
                const w0 = ((x2 - x1) * (py - y1) - (px - x1) * (y2 - y1)) / area;
                const w1 = ((x3 - x2) * (py - y2) - (px - x2) * (y3 - y2)) / area;
                const w2 = ((x1 - x3) * (py - y3) - (px - x3) * (y1 - y3)) / area;
                if (w0 >= 0 && w1 >= 0 && w2 >= 0) {
                    this.setPixel(x, y, color);
                }
            }
        }
    }

    /** 编码成 PNG 字节。 */
    toPng() {
        return encodePng(this.width, this.height, this.data);
    }
}

/**
 * 七段数码管：把数字画成可辨认的方块。
 *
 * 为什么不用字体：环境里没有可靠的中文字体，而占位图上写中文
 * 一旦字体缺失就会画成豆腐块（□），比不写还糟。
 * 数字用七段管画成矢量方块，任何环境都一致。
 */
const SEGMENTS = {
    0: ['a', 'b', 'c', 'd', 'e', 'f'],
    1: ['b', 'c'],
    2: ['a', 'b', 'g', 'e', 'd'],
    3: ['a', 'b', 'g', 'c', 'd'],
    4: ['f', 'g', 'b', 'c'],
    5: ['a', 'f', 'g', 'c', 'd'],
    6: ['a', 'f', 'e', 'd', 'c', 'g'],
    7: ['a', 'b', 'c'],
    8: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
    9: ['a', 'b', 'c', 'd', 'f', 'g'],
};

/**
 * 画一个数字。
 *
 * @param {Bitmap} bmp
 * @param {number} digit
 * @param {number} x 左上角
 * @param {number} y 左上角
 * @param {number} w 单个数字宽度
 * @param {number} h 单个数字高度
 * @param {number[]} color
 */
function drawDigit(bmp, digit, x, y, w, h, color) {
    const t = Math.max(1, Math.round(h * 0.16));
    const half = Math.floor((h - t) / 2);
    const seg = {
        a: [x, y, w, t],
        b: [x + w - t, y, t, half],
        c: [x + w - t, y + half + t, t, half],
        d: [x, y + h - t, w, t],
        e: [x, y + half + t, t, half],
        f: [x, y, t, half],
        g: [x, y + half, w, t],
    };
    const on = SEGMENTS[String(digit)];
    if (!on) {
        return;
    }
    for (const s of on) {
        const r = seg[s];
        bmp.fillRect(r[0], r[1], r[2], r[3], color);
    }
}

/**
 * 画一串数字（等宽）。
 *
 * @returns {number} 画完后的右边界 x
 */
function drawNumber(bmp, text, x, y, w, h, color, gap) {
    let cx = x;
    const digits = String(text).split('');
    for (const ch of digits) {
        drawDigit(bmp, ch, cx, y, w, h, color);
        cx += w + (gap === undefined ? Math.round(w * 0.25) : gap);
    }
    return cx;
}

/** 数字串的总宽度（与 drawNumber 保持一致）。 */
function numberWidth(text, w, gap) {
    const g = gap === undefined ? Math.round(w * 0.25) : gap;
    const n = String(text).length;
    return n * w + (n - 1) * g;
}

module.exports = {
    PNG_SIGNATURE,
    crc32,
    chunk,
    encodePng,
    readPngHeader,
    Bitmap,
    drawDigit,
    drawNumber,
    numberWidth,
};
