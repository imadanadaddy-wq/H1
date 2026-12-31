'use strict';
// 압축하지 않는 ZIP (크롬 확장 폴더를 한 파일로 내려 주려고)
const crc32 = (buf) => { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); } return ~c >>> 0; };
module.exports = function zip(files) {   // files: { '폴더/이름': 글 또는 Buffer }
  const parts = [], dir = []; let at = 0;
  for (const [name, body] of Object.entries(files)) {
    const n = Buffer.from(name), d = Buffer.from(body), h = Buffer.alloc(26);   // 두 머리글에 똑같이 들어가는 칸
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x0800, 2); h.writeUInt16LE(0x21, 8); h.writeUInt32LE(crc32(d), 10); h.writeUInt32LE(d.length, 14); h.writeUInt32LE(d.length, 18); h.writeUInt16LE(n.length, 22);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); h.copy(c, 6); c.writeUInt32LE(at, 42);
    const l = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), h, n, d]);
    parts.push(l); dir.push(c, n); at += l.length;
  }
  const cd = Buffer.concat(dir), end = Buffer.alloc(22), n = Object.keys(files).length;
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(n, 8); end.writeUInt16LE(n, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, end]);
};
