/**
 * Bridge instance discovery + lease-backed selection.
 */
import { BridgeClient, selectInstance } from './engine.mjs'
import { instanceKey } from './leases.mjs'

export class InstanceService {
  constructor ({ stateDir = null, workspace = null, leases, bridge = null } = {}) {
    this.bridge = bridge || new BridgeClient({ stateDir, workspace })
    this.leases = leases
    this.active = null
  }

  addSearchDir (dir) {
    this.bridge.addSearchDir?.(dir)
  }

  async list ({ includeExpired = true, instanceId = null } = {}) {
    const list = await this.bridge.describeInstances(includeExpired, { includeMeta: true, instanceId })
    return list.map((i) => {
      const key = instanceKey(i)
      const lease = this.leases.ownerOf(i)
      const mine = Boolean(lease && lease.ownerId === this.leases.ownerId)
      const occupied = Boolean(lease && !mine)
      return {
        ...i,
        id: key,
        lease,
        occupied,
        mine,
      }
    })
  }

  async choose (selector = null) {
    const list = await this.list({ includeExpired: false })
    const pick = selectInstance(list, { instanceId: selector })
    if (!pick.ok) {
      const e = new Error(pick.message || pick.reason || 'instance_not_found')
      e.code = pick.reason || 'instance_not_found'
      throw e
    }
    return pick.instance
  }

  async connect (selector = null) {
    if (this.active) {
      const e = new Error('already_connected')
      e.code = 'already_connected'
      throw e
    }
    const inst = await this.choose(selector)
    if (inst.occupied) {
      const e = new Error('instance_occupied')
      e.code = 'instance_occupied'
      e.owner = inst.lease
      throw e
    }
    const lease = this.leases.acquire(inst, { port: inst.port, gameDir: inst.gameDir })
    if (!lease.ok) {
      const e = new Error(lease.error === 'occupied' ? 'instance_occupied' : 'lease_failed')
      e.code = e.message
      e.owner = lease.owner
      throw e
    }
    try {
      const attached = await this.bridge.attach({ instanceFile: inst.path })
      this.active = { ...inst, lease: lease.owner, instanceFile: inst.path, info: attached }
      return this.active
    } catch (e) {
      this.leases.release(inst)
      throw e
    }
  }

  async disconnect () {
    const active = this.active
    this.active = null
    if (active) this.leases.release(active)
    try {
      this.bridge.active = null
      this.bridge.pinned = false
    } catch { /* ignore */ }
    return { ok: true, disconnected: active ? instanceKey(active) : null }
  }
}
