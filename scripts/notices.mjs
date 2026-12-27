import { readFileSync, readdirSync } from 'node:fs'
export function notices() {
  let notices = 'latice 第三方软件许可\n\n'
  for (const [path, info] of Object.entries(JSON.parse(readFileSync('package-lock.json')).packages)) {
    if (!path || info.dev || info.optional) continue
    notices += '\n' + path + ' ' + info.version + ' (' + info.license + ')\n'
    const names = readdirSync(path).filter((file) => /^(license|licence|copying|notice)(\.|$)/i.test(file))
    for (const name of names) notices += '\n' + readFileSync(path + '/' + name, 'utf8') + '\n'
  }
  return notices
}
