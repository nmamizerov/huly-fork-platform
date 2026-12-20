import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deliverDue, migrateDeals } from '../../../server/front/src/crm.ts'

const person = 'contact:class:Person'
const company = 'contact:class:Organization'
const issue = 'tracker:class:Issue'
const attr = 'core:class:Attribute'
const todo = 'time:class:ToDo'
const alert = 'notification:class:CommonInboxNotification'
const ctx = 'notification:class:DocNotifyContext'
const task = 'task:class:TaskType'
const descriptors = 'task:class:TaskTypeDescriptor'
const classes = 'core:class:Class'
const personal = 'contact:class:PersonSpace'

function matches (row, q) {
  return Object.entries(q).every(([k, v]) => {
    if (v?.$in) return v.$in.includes(row[k])
    if (v?.$gt != null) return row[k] > v.$gt && row[k] <= v.$lte
    return Array.isArray(row[k]) ? row[k].includes(v) : row[k] === v
  })
}

function setup () {
  const members = []
  const docs = {
    [task]: [{ _id: 'type', name: 'Сделка B2B', descriptor: 'd', targetClass: 'mix', ofClass: issue }],
    [descriptors]: [{ _id: 'd', allowCreate: true }],
    [classes]: [{ _id: 'mix', kind: 2, extends: issue }],
    [attr]: [], [person]: [], [company]: [], [personal]: [], [todo]: [], [ctx]: [], [alert]: [],
    [issue]: [{ _id: 'deal', space: 'project' }]
  }
  function db (account) {
    return {
      async find (cls, query) {
        if (cls === issue && account === 'forbidden') return []
        return docs[cls].filter(x => matches(x, query)).map(x => structuredClone(x))
      },
      async insert (scope, rows, positive, negative) {
        const exists = c => docs[c._class].some(x => matches(x, c.query))
        if (!positive.every(exists) || negative.some(exists)) return
        for (const r of rows) {
          if (account) {
            assert.equal(r.data.user, account)
            assert.equal(r.space, 'private-' + account)
          } else assert.equal(r._class, attr)
          assert.ok(!docs[r._class].some(x => x._id === r.id))
          docs[r._class].push({ ...r.data, _id: r.id, space: r.space })
        }
      }
    }
  }
  function add (id, role = 'USER', active = true) {
    members.push({ person: id, role })
    docs[person].push({ _id: 'p-' + id, personUuid: id, 'contact:mixin:Employee': { active } })
    docs[personal].push({ _id: 'private-' + id, person: 'p-' + id, members: [id] })
    const row = { _id: 'task-' + id, user: 'p-' + id, attachedTo: 'deal', attachedToClass: issue,
      collection: 'crmReminders', title: 'Call ' + id, dueDate: 100, doneOn: null }
    docs[todo].push(row)
    return row
  }
  const directory = { members: async () => members, asMember: async id => db(id) }
  return { docs, asAccount: db, db: db(), directory, add, members, poll: async () => await deliverDue(db(), directory, 150) }
}

test('migration fills missing fields without changing the existing Person field or duplicating on restart', async () => {
  const { docs, db } = setup()
  const original = { _id: 'old', attributeOf: 'mix', name: 'custom123', isCustom: true,
    type: { _class: 'core:class:RefTo', to: person } }
  docs[attr].push(original)
  await Promise.all([migrateDeals(db), migrateDeals(db)])
  await migrateDeals(db)
  assert.deepEqual(docs[attr].map(a => a.name), ['custom123', 'dealCompany', 'dealContacts'])
  assert.equal(docs[attr][0], original)
  assert.equal(docs[attr][1].type.to, company)
  assert.equal(docs[attr][2].type.of.to, person)
})

test('normal issue types are excluded, explicit custom types get all fields', async () => {
  const { docs, db } = setup()
  docs[task][0].name = 'Support'
  await migrateDeals(db)
  assert.equal(docs[attr].length, 0)
  await migrateDeals(db, new Set(['type']))
  assert.equal(docs[attr].length, 3)
})

test('incompatible attributes skip the whole type', async () => {
  const { docs, db } = setup()
  docs[attr].push({ _id: 'wrong', attributeOf: 'mix', name: 'dealContacts', type: { _class: 'core:class:TypeString' } })
  await migrateDeals(db)
  assert.equal(docs[attr].length, 1)
})

test('each employee receives one personal alert, including people added after startup', async () => {
  const { add, poll, docs } = setup()
  add('alice')
  await poll()
  add('bob', 'MAINTAINER')
  await Promise.all([poll(), poll()])
  await poll()
  assert.deepEqual(docs[alert].map(x => x.user), ['alice', 'bob'])
  assert.equal(docs[ctx].length, 2)
  for (const x of docs[alert]) {
    assert.equal(x.objectId, 'deal')
    assert.ok(x.messageHtml.includes('Call ' + x.user))
    assert.ok(docs[ctx].some(c => c._id === x.docNotifyContext && c.user === x.user))
  }
})

test('inactive, guest, removed, unauthorized and ambiguous recipients get no alerts', async () => {
  const { add, poll, docs, members } = setup()
  add('former')
  members.pop()
  add('guest', 'GUEST')
  add('inactive', 'USER', false)
  add('forbidden')
  add('duplicate')
  docs[personal].push({ _id: 'second', person: 'p-duplicate', members: ['duplicate'] })
  await poll()
  assert.equal(docs[alert].length, 0)
  assert.equal(docs[ctx].length, 0)
})

test('a concurrent completion prevents delivery and a postponed reminder fires only when due', async () => {
  const { add, poll, docs, directory } = setup()
  const row = add('alice')
  const later = add('bob')
  later.dueDate = 200
  const get = directory.asMember
  directory.asMember = async id => {
    row.doneOn = 120
    return await get(id)
  }
  await poll()
  assert.equal(docs[alert].length, 0)
  later.dueDate = 130
  await poll()
  later.dueDate = 140
  await poll()
  assert.deepEqual(docs[alert].map(x => x.user), ['bob', 'bob'])
  assert.equal(docs[ctx].length, 1)
})

test('contacts and organizations are supported, other collections and classes are ignored', async () => {
  const { add, poll, docs } = setup()
  add('a').attachedToClass = person
  docs[person].push({ _id: 'deal', space: 'contacts' })
  add('b').attachedToClass = company
  docs[company].push({ _id: 'deal', space: 'contacts' })
  add('c').collection = 'todos'
  add('d').attachedToClass = 'other'
  await poll()
  assert.deepEqual(docs[alert].map(x => x.objectClass), [person, company])
})

test('legacy Inbox IDs remain stable when retiring the personal service', async () => {
  const { docs, add, poll } = setup()
  add('alice')
  docs[alert].push({ _id: '8bca94993421b4a6c751bf3d' })
  await poll()
  assert.equal(docs[alert].length, 1)
  assert.equal(docs[ctx].length, 0)
})

test('service discovers active workspaces and polls again for new users without a restart', async t => {
  const { registerHooks } = await import('node:module')
  const { docs, add, db, members, asAccount } = setup()
  const registry = {
    '@hcengineering/core': `
      export const systemAccountUuid = 'system'
      export default { account: { ConfigUser: 'config' }, space: { Tx: 'tx' } }
      export class TxFactory {
        constructor (author) { this.author = author }
        createTxCreateDoc (_class, space, data, id) { return { _class, space, data, id, author: this.author } }
        createTxApplyIf (space, scope, match, notMatch, rows) { return { scope, match, notMatch, rows } }
      }`,
    '@hcengineering/server-token': `
      export function generateToken (account, workspace, extra, secret, opts) {
        if (opts.exp < Date.now()/1000 || (workspace && extra.admin)) throw Error('scope')
        return account + '/' + (workspace ?? extra.admin)
      }`,
    '@hcengineering/account-client': `
      export const getClient = (url, token) => globalThis.crmTestAccount(url, token)`
  }
  const hooks = registerHooks({
    resolve (id, context, next) {
      if (id === './crm') return { shortCircuit: true, url: new URL('./crm.ts', context.parentURL).href }
      if (id in registry) return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(registry[id]) }
      return next(id, context)
    }
  })
  t.after(() => { hooks.deregister(); delete globalThis.crmTestAccount })
  globalThis.crmTestAccount = (url, token) => ({
    listWorkspaces: async () => {
      assert.equal(token, 'system/true')
      return [{ uuid: 'w', mode: 'active' }, { uuid: 'x', mode: 'archived' }, { uuid: 'y', isDisabled: true }]
    },
    selectWorkspace: async (name, kind) => {
      assert.equal(token, 'system/w')
      assert.equal(kind, 'internal')
      return { workspace: 'w', endpoint: 'ws://internal:3333' }
    },
    getWorkspaceMembers: async () => members
  })
  const { startCrmService } = await import('../../../server/front/src/crmService.ts')
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const who = options.headers.Authorization.split(' ')[1]
    requests.push([url, who])
    const body = options.body && JSON.parse(options.body)
    const respond = data => Response.json(data)
    if (url.endsWith('/account/w')) {
      const uuid = who.split('/')[0]
      return respond({ uuid, primarySocialId: 'social-' + uuid })
    }
    if (url.endsWith('/find-all/w')) {
      const found = await db.find(body._class, body.query)
      if (body._class === issue) assert.notEqual(who, 'system/w')
      return respond({ value: found })
    }
    if (url.endsWith('/tx/w')) {
      for (const row of body.rows) {
        if (row._class === attr) assert.equal(who, 'system/w')
        else assert.equal(who, row.data.user + '/w')
      }
      const writer = who === 'system/w' ? db : asAccount(who.split('/')[0])
      await writer.insert(body.scope, body.rows, body.match, body.notMatch)
      return respond({ success: true })
    }
    throw Error('unexpected request')
  })
  let next
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => {
    assert.equal(ms, 15000)
    next = callback
    return 0
  })
  const finish = async () => { await new Promise(resolve => setImmediate(resolve)) }
  const stop = startCrmService('http://account')
  t.after(stop)
  await finish()
  assert.equal(docs[attr].length, 3)
  assert.equal(docs[alert].length, 0)
  add('new')
  next()
  await finish()
  assert.deepEqual(docs[alert].map(r => r.user), ['new'])
  assert.ok(requests.every(([url]) => url.startsWith('http://internal:3333/api/v1/') && url.endsWith('/w')))
})

test('shared mixins and the built-in Tracker default are not migrated implicitly', async () => {
  const { docs, db } = setup()
  docs[task].push({ ...docs[task][0], _id: 'support', name: 'Support' })
  docs[task].push({ ...docs[task][0], _id: 'default', targetClass: 'tracker:mixin:IssueTypeData' })
  docs[classes].push({ ...docs[classes][0], _id: 'tracker:mixin:IssueTypeData' })
  await migrateDeals(db)
  assert.equal(docs[attr].length, 0)
})

test('the write guard rechecks a changed deadline and rejects a stale delivery', async () => {
  const { docs, add, poll, directory } = setup()
  const row = add('alice')
  const get = directory.asMember
  directory.asMember = async id => {
    const db = await get(id)
    const insert = db.insert
    db.insert = async (...args) => {
      row.dueDate = 500
      await insert(...args)
    }
    return db
  }
  await poll()
  assert.equal(docs[alert].length, 0)
  assert.equal(docs[ctx].length, 0)
})
