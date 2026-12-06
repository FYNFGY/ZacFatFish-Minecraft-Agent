/** query_event — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const {  } = ctx
reg('query_event', '主动拉取 InfoTxt 并清零；等同一次空操作。没有事件时返回 infoTxt: []。', {}, async () => ({ ok: true }))
}
