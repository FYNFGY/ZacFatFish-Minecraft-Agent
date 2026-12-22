/** bridge_info — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { store } = ctx
reg('bridge_info', '读取当前桥接客户端的信息（版本、加载器、MC 版本、玩家、维度）；不含 token。', {}, async () => {
    const info = await store.info();
    return info;
  })
}
