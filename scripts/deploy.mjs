// Собирает приложение и выкладывает папку dist в ветку gh-pages (GitHub Pages).
// Запуск: npm run deploy
import { execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const run = (cmd, cwd) => execSync(cmd, { stdio: 'inherit', cwd })
const out = (cmd) => execSync(cmd, { encoding: 'utf8' }).trim()

const remote = out('git remote get-url origin')
const sha = out('git rev-parse --short HEAD')
const name = out('git config user.name')
const email = out('git config user.email')

// если хоть одна проверка не прошла, скрипт здесь остановится и сайт не изменится
run('npm test')
run('npm run build')
writeFileSync('dist/.nojekyll', '')
run('git init -q -b gh-pages', 'dist')
run(`git -c user.name="${name}" -c user.email="${email}" add -A`, 'dist')
run(`git -c user.name="${name}" -c user.email="${email}" commit -q --allow-empty -m "Deploy ${sha}"`, 'dist')
run(`git push -f -q "${remote}" gh-pages`, 'dist')
console.log('\nГотово: версия', sha, 'выложена в gh-pages. Сайт обновится через 1–2 минуты.')
