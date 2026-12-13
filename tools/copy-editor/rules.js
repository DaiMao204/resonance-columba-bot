'use strict'

// 文案中的指令只是给人看的示例。只校验实际绑定的变量。
const variablePattern = /\{[^{}\r\n]+\}/g
function locks(text) {
  return text.match(variablePattern) || []
}

function constraints({ text, optionalVariables = [] }) {
  return { locks: locks(text).filter(token => !optionalVariables.includes(token)), optionalVariables }
}

function variableProblem({ locks: required, optionalVariables = [] }, value) {
  if (/[{}]/.test(value.replace(variablePattern, ''))) return '变量的大括号不完整。'
  const seen = new Set()
  let index = 0
  for (const token of locks(value)) {
    if (optionalVariables.includes(token)) {
      if (seen.has(token)) return '可选变量 ' + token + ' 只能出现一次。'
      // 同一表达式的第二次引用由扫描器自动编号，必须排在第一次之后。
      const first = token.replace(/2\}$/, '}')
      if (first !== token && required.includes(first) && !seen.has(first)) return token + ' 应放在 ' + first + ' 之后。'
    } else if (token !== required[index++]) {
      if (!required.includes(token)) return '无法识别变量 ' + token + '。' +
        (optionalVariables.length ? '可选变量为 ' + optionalVariables.join('、') + '。' : '')
      return '请保留必填变量的数量和顺序。'
    }
    seen.add(token)
  }
  return index === required.length ? '' : '请保留必填变量 ' + required.slice(index).join('、') + '。'
}

function problem(row, value) {
  if (typeof value !== 'string' || !value.trim()) return '文案不能为空。'
  if (value.length > 4096) return '一条文案最多 4096 个字符。'
  if (/[\0\r]/.test(value) || /<\s*[!/?a-z]/i.test(value) || value.includes('/* editor */')) {
    return '只支持纯文字，不能插入标签或脚本。'
  }
  return variableProblem(row, value)
}

if (typeof module !== 'undefined') module.exports = { locks, constraints, variableProblem, problem }
