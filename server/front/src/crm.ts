// Server-only CRM rules. Keep the model IDs compatible with the 0.7.426 front.
import { createHash } from 'node:crypto'

type Fields = Record<string, any>
interface Row extends Fields { _id: string }
interface Condition { _class: string, query: Fields }
interface Insert { _class: string, space: string, id: string, data: Fields }

export interface CrmDatabase {
  find: (cls: string, query: Fields, options?: Fields) => Promise<Row[]>
  insert: (scope: string, rows: Insert[], match: Condition[], notMatch: Condition[]) => Promise<void>
}

const issue = 'tracker:class:Issue'
const person = 'contact:class:Person'
const organization = 'contact:class:Organization'
const attribute = 'core:class:Attribute'
const employee = 'contact:mixin:Employee'
const todo = 'time:class:ToDo'
const context = 'notification:class:DocNotifyContext'
const alert = 'notification:class:CommonInboxNotification'
const targets = [issue, person, organization]
const memberRoles = new Set(['OWNER', 'ADMIN', 'MAINTAINER', 'USER'])

// Preserve the old Python worker's JSON separators and notification IDs across upgrades.
function key (...parts: Array<string | number>): string {
  const serialized = '[' + parts.map(part => JSON.stringify(part)).join(', ') + ']'
  return createHash('sha256').update(serialized).digest('hex').slice(0, 24)
}

function ref (to: string): Fields {
  return { _class: 'core:class:RefTo', to, label: 'core:string:Ref', icon: 'core:icon:TypeRef' }
}

const fields = [
  { name: 'dealPerson', label: 'Контакт', type: ref(person) },
  { name: 'dealCompany', label: 'Компания', type: ref(organization) },
  { name: 'dealContacts', label: 'Дополнительные контакты', type: {
    _class: 'core:class:ArrOf', label: 'core:string:Array', of: ref(person)
  } }
]

function sameType (a: Fields | undefined, b: Fields): boolean {
  return a?._class === b._class && (b.of != null ? sameType(a?.of, b.of) : a?.to === b.to)
}

export async function migrateDeals (db: CrmDatabase, explicitTypes?: Set<string>): Promise<void> {
  const types = await db.find('task:class:TaskType', { ofClass: issue })
  const descriptors = await db.find('task:class:TaskTypeDescriptor', { allowCreate: true })
  const allowed = new Set(descriptors.map(d => d._id))
  const candidates = types.filter(t => allowed.has(t.descriptor) && typeof t.targetClass === 'string' &&
    t.targetClass !== 'tracker:mixin:IssueTypeData')
  if (!candidates.length) return
  const ids = [...new Set(candidates.map(t => t.targetClass))]
  const classes = await db.find('core:class:Class', { _id: { $in: ids } })
  const attrs = await db.find(attribute, { attributeOf: { $in: ids } })
  for (const mixin of classes) {
    // Dynamically created mixins are core:class:Class documents with ClassifierKind.MIXIN (2).
    if (mixin.kind !== 2 || mixin.extends !== issue) continue
    const id = mixin._id
    const existing = attrs.filter(a => a.attributeOf === id)
    const owners = candidates.filter(t => t.targetClass === id)
    const selected = explicitTypes != null
      ? owners.some(t => explicitTypes.has(t._id))
      : existing.some(a => a.name === 'dealContacts') ||
        owners.every(t => /(?:^|[^\p{L}\p{N}])(?:сделк[аиу]|deals?)(?=$|[^\p{L}\p{N}])/iu.test(String(t.name)))
    if (!selected) continue
    const missing: Insert[] = []
    let conflict = false
    for (const field of fields) {
      const byType = existing.filter(a => sameType(a.type, field.type))
      const names = existing.filter(a => a.name === field.name || a.label === 'embedded:embedded:' + field.label)
      if (byType.length === 1 && names.every(a => a === byType[0])) {
        const a = byType[0]
        if (a.isCustom !== true || a.hidden || a.readonly || a.automationOnly ||
            (field.type.of != null && a.name !== field.name)) conflict = true
        continue
      }
      if (byType.length || names.length) {
        conflict = true
        continue
      }
      missing.push({
        _class: attribute, space: 'core:space:Model', id: key('crm-field', id, field.name),
        data: {
          attributeOf: id, name: field.name, label: 'embedded:embedded:' + field.label, type: field.type,
          isCustom: true, required: false, hidden: false, readonly: false, automationOnly: false
        }
      })
    }
    if (conflict) {
      console.warn('[crm] ambiguous or incompatible deal fields, skipped mixin', id)
      continue
    }
    if (missing.length === 0) continue
    await db.insert('crm-fields:' + id, missing, [], missing.map(row => ({
      _class: attribute, query: { attributeOf: id, name: row.data.name }
    })))
    const after = await db.find(attribute, { attributeOf: id })
    if (!missing.every(row => after.some(a => a.name === row.data.name && sameType(a.type, row.data.type)))) {
      throw new Error('incomplete deal schema')
    }
    console.info('[crm] deal fields ready', id, missing.length)
  }
}

export interface Directory {
  members: () => Promise<Array<{ person: string, role: string }>>
  asMember: (account: string) => Promise<CrmDatabase>
}

const pending = { collection: 'crmReminders', doneOn: null, attachedToClass: { $in: targets } }

async function deliver (db: CrmDatabase, account: string, user: string, row: Row, id: string): Promise<void> {
  const check = { ...pending, _id: row._id, user, dueDate: row.dueDate }
  const [task] = await db.find(todo, check, { projection: { _id: 1, title: 1, attachedTo: 1, attachedToClass: 1 } })
  if (task == null || !targets.includes(task.attachedToClass) || typeof task.title !== 'string') return
  const spaces = await db.find('contact:class:PersonSpace', { person: user, members: account })
  if (spaces.length !== 1) return
  const space = spaces[0]._id
  // Check document visibility with the recipient's normal permissions, never with system access.
  const [object] = await db.find(task.attachedToClass, { _id: task.attachedTo }, { projection: { _id: 1, space: 1 } })
  if (object == null) return
  const target = { objectId: task.attachedTo, objectClass: task.attachedToClass, user: account }
  const [existing] = await db.find(context, { ...target, space }, { projection: { _id: 1 } })
  const ctxId = existing?._id ?? key('crm-context', account, target.objectId)
  const rows: Insert[] = []
  const guards: Condition[] = [{ _class: alert, query: { _id: id } }]
  if (existing == null) {
    guards.push({ _class: context, query: { ...target, space } })
    rows.push({ _class: context, id: ctxId, space, data: {
      ...target, objectSpace: object.space, isPinned: false, hidden: false, lastUpdateTimestamp: Date.now()
    } })
  }
  rows.push({ _class: alert, id, space, data: {
    ...target, docNotifyContext: ctxId, isViewed: false, archived: false,
    header: 'calendar:string:Reminder', headerIcon: 'calendar:icon:Reminder',
    headerObjectId: target.objectId, headerObjectClass: target.objectClass,
    types: ['calendar:ids:ReminderNotification'],
    messageHtml: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: task.title }] }] })
  } })
  await db.insert('crm-inbox:' + ctxId, rows, [
    { _class: todo, query: { ...check, attachedTo: target.objectId, attachedToClass: target.objectClass } },
    { _class: target.objectClass, query: { _id: target.objectId } },
    { _class: 'contact:class:PersonSpace', query: { _id: space, person: user, members: account } }
  ], guards)
  if ((await db.find(alert, { _id: id })).length) console.info('[crm] reminder delivered', id)
}

// Discover owners from due tasks, not a static staff list. No employee tokens are stored.
export async function deliverDue (system: CrmDatabase, directory: Directory, now = Date.now()): Promise<void> {
  const due = await system.find(todo, { ...pending, dueDate: { $gt: 0, $lte: now } },
    { projection: { _id: 1, user: 1, dueDate: 1 } })
  if (!due.length) return
  const members = new Set((await directory.members()).filter(m =>
    memberRoles.has(m.role)).map(m => m.person))
  const sessions = new Map<string, CrmDatabase>()
  for (let i = 0; i < due.length; i += 100) {
    const batch = due.slice(i, i + 100)
    const owners = await system.find(person, { _id: { $in: [...new Set(batch.map(r => r.user))] } },
      { projection: { _id: 1, personUuid: 1, [employee]: 1 } })
    const accounts = new Map(owners.filter(p => p[employee]?.active === true && members.has(p.personUuid))
      .map(p => [p._id, p.personUuid as string]))
    const alerts = new Map<string, Row>()
    for (const row of batch) {
      const account = accounts.get(row.user)
      if (account != null) alerts.set(key('crm', account, row._id, row.dueDate), row)
    }
    if (!alerts.size) continue
    const sent = await system.find(alert, { _id: { $in: [...alerts.keys()] } }, { projection: { _id: 1 } })
    for (const item of sent) alerts.delete(item._id)
    for (const [id, row] of alerts) {
      const account = accounts.get(row.user)
      if (account == null) continue
      try {
        let session = sessions.get(account)
        if (session == null) {
          session = await directory.asMember(account)
          sessions.set(account, session)
        }
        await deliver(session, account, row.user, row, id)
      } catch {
        console.error('[crm] reminder delivery failed, will retry', id)
      }
    }
  }
}
