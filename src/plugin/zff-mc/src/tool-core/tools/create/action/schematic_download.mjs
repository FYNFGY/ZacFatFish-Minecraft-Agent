/** schematic_download — depends on shared tool helpers / create specific. */
export default function register (reg, ctx) {
  const { store, workspace, z, t, path, downloadBlueprint, readSchematic, canFetchUrl, safeFilename } = ctx
reg('schematic_download', '下载 .nbt 蓝图到工作区并安装到客户端 gameDir/schematics；支持 GitHub repo+path 或直接 URL。', {
    url: z.string().url().optional(),
    repo: z.string().max(200).optional(),
    path: z.string().max(500).optional(),
    branch: z.string().max(80).optional(),
    sha: z.string().max(80).optional(),
    name: z.string().max(160).optional(),
    overwrite: z.boolean().optional(),
    timeoutSeconds: t,
  }, async (a) => {
    const args = { ...a };
    if (args.name) args.name = safeFilename(args.name, 'blueprint.nbt');
    if (args.url) {
      const policy = canFetchUrl(args.url);
      if (!policy.ok) return { ok: false, error: policy.error, message: policy.message };
      args.url = policy.url;
    }
    const dir = path.join(workspace, 'schematics');
    const got = await downloadBlueprint({
      url: args.url, repo: args.repo, filePath: args.path, branch: args.branch, sha: args.sha,
      name: args.name, destDir: dir, timeoutSeconds: args.timeoutSeconds || 30,
    });
    const meta = readSchematic(got.path);
    let installed = null;
    let installError = null;
    try {
      installed = await store.rpc('schematic_install', {
        source: got.path, name: got.name, overwrite: a.overwrite === true,
      }, 15);
    } catch (e) {
      installError = { error: e?.code ?? 'install_failed', message: String(e?.message || e) };
    }
    return {
      ok: !!installed, downloaded: got, meta,
      ...(installed ? { installed } : {}),
      ...(installError ? { installError } : {}),
    };
  })
}
