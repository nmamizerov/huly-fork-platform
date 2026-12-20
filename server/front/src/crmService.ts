import { getClient } from '@hcengineering/account-client'
import core, {
  type Account, type AccountUuid, type Class, type Doc, type DocumentClassQuery, type PersonId,
  type Ref, type Space, systemAccountUuid, TxFactory, type WorkspaceUuid
} from '@hcengineering/core'
import { generateToken } from '@hcengineering/server-token'
import { type CrmDatabase, deliverDue, migrateDeals } from './crm'

const interval = 15000
const discoveryInterval = 5 * 60000

// Use the existing front server credentials. These short-lived tokens never reach the browser.
function serviceToken (account: AccountUuid, workspace?: WorkspaceUuid): string {
  const extra: Record<string, string> = { service: 'front' }
  // listWorkspaces is an administrative operation. Never forward that grant to the transactor.
  if (workspace == null) extra.admin = 'true'
  return generateToken(account, workspace, extra, undefined, { exp: Math.floor(Date.now() / 1000) + 120 })
}

async function database (endpoint: string, ws: WorkspaceUuid, account: AccountUuid): Promise<CrmDatabase> {
  const base = endpoint.replace(/^ws(s?):/, 'http$1:').replace(/\/$/, '')
  let token = serviceToken(account, ws)
  let renewAt = Date.now() + 90000
  async function rpc (path: string, data?: unknown): Promise<any> {
    if (Date.now() >= renewAt) {
      token = serviceToken(account, ws)
      renewAt = Date.now() + 90000
    }
    const response = await fetch(base + '/api/v1/' + path + '/' + ws, {
      method: data == null ? 'GET' : 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: data == null ? undefined : JSON.stringify(data),
      signal: AbortSignal.timeout(10000),
      redirect: 'error'
    })
    if (!response.ok) throw new Error('CRM ' + path + ' HTTP ' + response.status)
    const result = await response.json() as { error?: unknown }
    if (result?.error != null) throw new Error('CRM ' + path + ' rejected')
    return result
  }

  let author: PersonId = core.account.ConfigUser
  if (account !== systemAccountUuid) {
    const current: Account = await rpc('account')
    if (current.uuid !== account || !current.primarySocialId) throw new Error('Invalid CRM recipient')
    author = current.primarySocialId
  }
  const factory = new TxFactory(author)
  return {
    async find (_class, query, options = {}) {
      const result = await rpc('find-all', { _class, query, options })
      const rows = result?.value ?? result
      if (!Array.isArray(rows)) throw new Error('Invalid CRM query response')
      return rows
    },
    async insert (scope, rows, match, notMatch) {
      const txes = rows.map(row => factory.createTxCreateDoc(
        row._class as Ref<Class<Doc>>, row.space as Ref<Space>, row.data, row.id as Ref<Doc>
      ))
      const tx = factory.createTxApplyIf(core.space.Tx, scope, match as Array<DocumentClassQuery<Doc>>,
        notMatch as Array<DocumentClassQuery<Doc>>, txes, 'crm')
      await rpc('tx', tx)
    }
  }
}

function configuredIds (value?: string): Set<string> | undefined {
  return value == null ? undefined : new Set(value.split(',').map(s => s.trim()).filter(Boolean))
}

export function startCrmService (accountsUrl: string): () => void {
  if (process.env.CRM_ENABLED === 'false') return () => {}
  const workspaces = configuredIds(process.env.CRM_WORKSPACES)
  const types = configuredIds(process.env.CRM_DEAL_TYPES)
  const endpoints = new Map<WorkspaceUuid, string>()
  const migrated = new Set<WorkspaceUuid>()
  let discoverAt = 0
  let stopped = false
  let timer: ReturnType<typeof setTimeout>

  async function discover (): Promise<void> {
    const admin = getClient(accountsUrl, serviceToken(systemAccountUuid))
    const list = await admin.listWorkspaces()
    endpoints.clear()
    migrated.clear()
    for (const ws of list) {
      if (ws.isDisabled === true || (ws.mode != null && ws.mode !== 'active')) continue
      if (workspaces != null && !workspaces.has(ws.uuid) && !workspaces.has(ws.url)) continue
      endpoints.set(ws.uuid, '')
    }
    discoverAt = Date.now() + discoveryInterval
  }

  async function runWorkspace (ws: WorkspaceUuid, endpoint: string): Promise<void> {
    const account = getClient(accountsUrl, serviceToken(systemAccountUuid, ws))
    if (endpoint === '') {
      const info = await account.selectWorkspace('', 'internal')
      if (info.workspace !== ws || !info.endpoint) throw new Error('Invalid CRM workspace endpoint')
      endpoint = info.endpoint
      endpoints.set(ws, endpoint)
    }
    const system = await database(endpoint, ws, systemAccountUuid)
    if (!migrated.has(ws) && process.env.CRM_MIGRATION !== 'false') {
      try {
        await migrateDeals(system, types)
        migrated.add(ws)
      } catch {
        console.error('[crm] field migration failed, will retry', ws)
      }
    }
    if (process.env.CRM_REMINDERS !== 'false') {
      await deliverDue(system, {
        members: async () => await account.getWorkspaceMembers(),
        asMember: async id => await database(endpoint, ws, id as AccountUuid)
      })
    }
  }

  async function poll (): Promise<void> {
    try {
      if (Date.now() >= discoverAt) await discover()
      for (const [ws, endpoint] of endpoints) {
        if (stopped) return
        try {
          await runWorkspace(ws, endpoint)
        } catch {
          endpoints.set(ws, '')
          console.error('[crm] workspace poll failed, will retry', ws)
        }
      }
    } catch {
      console.error('[crm] workspace discovery failed, will retry')
    } finally {
      if (!stopped) timer = setTimeout(() => { void poll() }, interval)
    }
  }
  console.info('[crm] starting workspace worker')
  void poll()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}
