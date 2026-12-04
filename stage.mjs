// 배포 검수용 복사본. 코드와 정적 파일만 복사하며 두 앱의 기록은 가져오지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export function stage(root) {
  const base = path.join(root, 'sandbox', 'releases');
  for (const dir of [path.dirname(base), base]) {
    if (fs.lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error('연결된 폴더는 사용할 수 없어요.');
    fs.mkdirSync(dir, { recursive: true });
  }
  // 맨 위 .mjs는 모두 (서버가 불러오는 파일이 늘어도 빠지지 않게. prefs.mjs가 빠져 검수 창이 안 켜진 적 있음)
  const files = ['launch.ps1', 'package.json', ...fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isFile() && d.name.endsWith('.mjs')).map(d => d.name)];
  function walk(folder) {
    for (const item of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
      const rel = path.join(folder, item.name);
      if (item.isDirectory()) walk(rel);
      else if (item.isFile() && /\.(?:js|html|css|ico|woff2|svg|png|webp|md)$/i.test(rel)) files.push(rel);
    }
  }
  walk('public');
  const hash = createHash('sha256');
  for (const file of files.sort()) hash.update(file).update('\0').update(fs.readFileSync(path.join(root, file)));
  const dest = path.join(base, hash.digest('hex').slice(0, 12));
  if (fs.lstatSync(dest, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error('검수 폴더를 확인하세요.');
  if (!fs.existsSync(dest)) {
    const tmp = fs.mkdtempSync(path.join(base, 'building-'));
    for (const file of files) {
      fs.mkdirSync(path.dirname(path.join(tmp, file)), { recursive: true });
      fs.copyFileSync(path.join(root, file), path.join(tmp, file));
    }
    fs.renameSync(tmp, dest);
  }
  return dest;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) console.log(path.basename(stage(import.meta.dirname)));
