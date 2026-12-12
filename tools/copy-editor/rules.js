'use strict'

// The browser and the local writer check the same tokens, including unquoted ranking examples.
function locks(text) {
  return text.match(/\{[^{}\r\n]+\}|「(?:跑商|我的行情|我的详细行情|当前行情|详细行情|数据更新|有行情吗|@\{(?:目标|玩家)QQ\}|\{(?:指令|翻页指令|代改前缀\d*)\})[^」\r\n]*」|我的详细行情|详细行情(?: \{货币\}(?: [012])?| \{修武指令\}[012])?|(?<=\s)当前行情(?=\s)/g) || []
}

function problem(row, value) {
  if (typeof value !== 'string' || !value.trim()) return '文案不能为空。'
  if (value.length > 4096) return '一条文案最多 4096 个字符。'
  if (/[\0\r]/.test(value) || /<\s*[!/?a-z]/i.test(value) || value.includes('/* editor */')) {
    return '只支持纯文字，不能插入标签或脚本。'
  }
  if (JSON.stringify(locks(value.trim())) !== JSON.stringify(row.locks)) {
    return '变量和指令要保留原来的内容、数量和顺序。'
  }
  return ''
}

if (typeof module !== 'undefined') module.exports = { locks, problem }
