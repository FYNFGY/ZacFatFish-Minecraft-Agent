/** schematic_search — depends on shared tool helpers / create specific. */
export default function register (reg, ctx) {
  const { z, t, path, searchBlueprints } = ctx
reg('schematic_search', '搜索公开 Create 蓝图仓库（GitHub 中的 .nbt 文件），返回标题、路径、大小和下载地址。', {
    query: z.string().max(120).optional(),
    limit: z.number().int().min(1).max(30).optional(),
    timeoutSeconds: t,
  }, async (a) => {
    const r = await searchBlueprints({ query: a.query || '', limit: a.limit || 10, timeoutSeconds: a.timeoutSeconds || 20 });
    return {
      ok: true,
      query: a.query || '',
      results: r.results.map((x) => ({
        title: x.title, name: x.name, repo: x.repo, branch: x.branch, path: x.path,
        size: x.size, sha: x.sha, downloadUrl: x.downloadUrl, rawUrl: x.rawUrl, pageUrl: x.pageUrl,
      })),
      sources: r.sources,
      rateLimited: r.rateLimited,
    };
  })
}
