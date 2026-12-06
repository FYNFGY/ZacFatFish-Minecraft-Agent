/** tool_usage — standalone tool; direct bridge calls only. */
export default function register (reg, ctx) {
  const { usage, workspace, z, t } = ctx
reg('tool_usage', '统计每个工具的调用次数（持久化到 workspace/runtime/tool-usage.json）。参数 limit 控制返回条数，按次数降序。', {
    limit: z.number().int().min(1).max(1000).optional(),
    timeoutSeconds: t,
  }, async (a) => usage.snapshot({ limit: a.limit }))
}
