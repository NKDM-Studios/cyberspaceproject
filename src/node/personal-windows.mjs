// User-only Windows integration. The commands below are fixed. Paths and
// translated labels are values, never interpolated into a command or shell.
import { spawn, spawnSync } from 'node:child_process'
import { join, dirname, basename } from 'node:path'
import fs from 'node:fs'
import { check, folder } from './personal-files.mjs'

const prefix =
  "$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);"
const shell = () =>
  join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const args = (script) => ['-NoProfile', '-NonInteractive', '-STA', '-Command', prefix + script]
function query(script, env) {
  const result = spawnSync(shell(), args(script), {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 12000,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  check(result.status === 0)
  return result.stdout.trim()
}
function run(script, env, background = false) {
  return new Promise((ok, fail) => {
    const task = spawn(shell(), args(script), {
      windowsHide: true,
      env: { ...process.env, ...env },
      stdio: background ? 'ignore' : ['ignore', 'pipe', 'ignore'],
    })
    task.once('error', fail)
    if (background) {
      task.once('spawn', () => {
        task.unref()
        ok()
      })
      return
    }
    let text = ''
    task.stdout.setEncoding('utf8').on('data', (x) => {
      text += x
    })
    task.once('close', (code) => (code === 0 ? ok(text.trim()) : fail(Error('Windows'))))
  })
}

export const title = 'Cyberspace Project'
export function installedPath() {
  check(process.platform === 'win32' && process.env.LOCALAPPDATA)
  return join(folder(process.env.LOCALAPPDATA), 'Programs', title, 'cyberspace.exe')
}
export function shortcuts() {
  const paths = JSON.parse(
    query(`@{
    menu=[Environment]::GetFolderPath('Programs')
    desktop=[Environment]::GetFolderPath('DesktopDirectory')
    startup=[Environment]::GetFolderPath('Startup')
  } | ConvertTo-Json -Compress`),
  )
  return Object.fromEntries(
    Object.entries(paths).map(([id, path]) => [id, join(folder(path), title + '.lnk')]),
  )
}
export function makeLink(file, target) {
  check(!fs.existsSync(file) && basename(file) === title + '.lnk' && target === installedPath())
  query(
    `$s=New-Object -ComObject WScript.Shell
    if([IO.File]::Exists($env:CYBER_LINK)){throw 'Already exists'}
    $item=$s.CreateShortcut($env:CYBER_LINK)
    $item.TargetPath=$env:CYBER_PROGRAM
    $item.WorkingDirectory=[IO.Path]::GetDirectoryName($env:CYBER_PROGRAM)
    $item.Description='Cyberspace Project'
    $item.Save()
    if($s.CreateShortcut($env:CYBER_LINK).TargetPath -ne $env:CYBER_PROGRAM){throw 'Wrong target'}`,
    { CYBER_LINK: file, CYBER_PROGRAM: target },
  )
}
export function reveal(dir) {
  return new Promise((ok, fail) => {
    const p = spawn(join(process.env.SystemRoot, 'explorer.exe'), [folder(dir)], {
      windowsHide: true,
      stdio: 'ignore',
    })
    p.once('error', fail).once('spawn', () => {
      p.unref()
      ok()
    })
  })
}
const forms = 'Add-Type -AssemblyName System.Windows.Forms;'
export async function selectFolder(label) {
  const result = await run(
    forms +
      `
    $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
    $dialog.Description=$env:CYBER_TITLE
    if ($dialog.ShowDialog() -eq 'OK'){[Console]::Write($dialog.SelectedPath)}
    $dialog.Dispose()`,
    { CYBER_TITLE: label },
  )
  return result ? folder(result) : null
}
export const message = (text) =>
  run(
    forms + "[void][System.Windows.Forms.MessageBox]::Show($env:CYBER_TEXT,'Cyberspace Project')",
    { CYBER_TEXT: text },
  )

// Windows locks the running image. Wait solely for this worker to release
// the exact approved file and compare its content before removing the file.
export function finishRemoval(exe, hash, complete, failed) {
  check(exe === process.execPath)
  const parent = dirname(exe)
  return run(
    `
    try {
      $self=Get-Process -Id ([int]$env:CYBER_WORKER) -ErrorAction SilentlyContinue
      if ($self -and !$self.WaitForExit(30000)){throw 'Still in use'}
      $file=Get-Item -LiteralPath $env:CYBER_PROGRAM
      if($file.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Link'}
      if((Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash -ne $env:CYBER_DIGEST){throw 'Changed'}
      Remove-Item -LiteralPath $file.FullName
      if($env:CYBER_CLEAN -eq '1' -and ![IO.Directory]::GetFileSystemEntries($file.DirectoryName).Length) {
        [IO.Directory]::Delete($file.DirectoryName,$false)
      }
      $result=$env:CYBER_DONE
    } catch { $result=$env:CYBER_FAILED }
    Add-Type -AssemblyName System.Windows.Forms
    [void][System.Windows.Forms.MessageBox]::Show($result,'Cyberspace Project')`,
    {
      CYBER_PROGRAM: exe,
      CYBER_WORKER: String(process.pid),
      CYBER_DIGEST: hash,
      CYBER_CLEAN: exe === installedPath() && basename(parent) === title ? '1' : '0',
      CYBER_DONE: complete,
      CYBER_FAILED: failed,
    },
    true,
  )
}
