import contact, { type Organization, type Person } from '@hcengineering/contact'
import core, { type Doc, type Ref, type RefTo } from '@hcengineering/core'
import { getClient } from '@hcengineering/presentation'
import task from '@hcengineering/task'
import tracker, { type Issue } from '@hcengineering/tracker'

// Only deal types explicitly configured with this additional reference array participate.
export const additionalContacts = 'dealContacts'

export async function companiesFor (person: Ref<Person>): Promise<Organization[]> {
  const client = getClient()
  const memberships = await client.findAll(contact.class.Member, { contact: person })
  const ids = [...new Set(memberships.map(row => row.attachedTo as Ref<Organization>))]
  return ids.length ? await client.findAll(contact.class.Organization, { _id: { $in: ids } }) : []
}

export async function syncNewDealMembers (id: Ref<Issue>, kind: Issue['kind']): Promise<void> {
  const client = getClient()
  const mixin = client.getModel().findAllSync(task.class.TaskType, { _id: kind })[0]?.targetClass
  if (mixin == null) return
  const fields = client.getHierarchy().getAllAttributes(mixin)
  if (fields.get(additionalContacts)?.type._class !== core.class.ArrOf) return
  const issue = await client.findOne(tracker.class.Issue, { _id: id })
  if (issue == null) return
  const values = client.getHierarchy().as(issue, mixin) as unknown as Record<string, unknown>
  const people = new Set<Ref<Person>>((values[additionalContacts] as Ref<Person>[]) ?? [])
  let company: Ref<Organization> | undefined
  let companyField: string | undefined
  let primary: Ref<Person> | undefined
  for (const [name, attr] of fields) {
    if (!attr.isCustom || attr.type._class !== core.class.RefTo || attr.hidden) continue
    const target = (attr.type as RefTo<Doc>).to
    if (target === contact.class.Person && values[name]) {
      primary = values[name] as Ref<Person>
      people.add(primary)
    }
    if (target === contact.class.Organization) {
      company = values[name] as Ref<Organization>
      if (!attr.readonly && !attr.automationOnly) companyField = name
    }
  }
  const selected = primary ?? [...people][0]
  if (!company && companyField && selected) {
    const choices = await companiesFor(selected)
    if (choices.length === 1) {
      company = choices[0]._id
      await client.updateMixin(issue._id, issue._class, issue.space, mixin, { [companyField]: company })
    }
  }
  await ensureDealMembers(company, [...people])
}

export async function ensureDealMembers (
  company: Ref<Organization> | null | undefined,
  contacts: Array<Ref<Person> | null | undefined>
): Promise<void> {
  const people = new Set(contacts.filter((id): id is Ref<Person> => id != null))
  if (company == null || people.size === 0) return
  const client = getClient()
  const org = await client.findOne(contact.class.Organization, { _id: company })
  if (org == null) throw new Error('Company unavailable')
  const members = await client.findAll(contact.class.Member, { attachedTo: company, contact: { $in: [...people] } })
  for (const member of members) people.delete(member.contact as Ref<Person>)
  for (const person of people) {
    // Another deal may be adding the same member concurrently.
    const ops = client.apply('deal-member:' + company + ':' + person)
    ops.notMatch(contact.class.Member, { attachedTo: company, contact: person })
    await ops.addCollection(contact.class.Member, org.space, company, contact.class.Organization, 'members', {
      contact: person
    })
    const result = await ops.commit()
    if (!result.result && !(await client.findOne(contact.class.Member, { attachedTo: company, contact: person }))) {
      throw new Error('Unable to add company member')
    }
  }
}

export interface DealSource {
  person?: Ref<Person>
  company?: Ref<Organization>
  choices: Array<{ id: Ref<Person> | Ref<Organization>, name: string }>
  name: string
}

export function dealTypes () {
  const client = getClient()
  const hierarchy = client.getHierarchy()
  const model = client.getModel()
  const types = model.findAllSync(task.class.TaskType, {})
  const allowed = new Set(model.findAllSync(task.class.TaskTypeDescriptor, { allowCreate: true }).map(d => d._id))
  return types.flatMap(type => {
    const mixin = type.targetClass
    if (!allowed.has(type.descriptor) || !hierarchy.hasClass(mixin) || !hierarchy.isMixin(mixin) ||
      hierarchy.getBaseClass(mixin) !== tracker.class.Issue) return []
    const fields = [...hierarchy.getAllAttributes(mixin).values()].filter(attr =>
      attr.isCustom && !attr.hidden && !attr.readonly && !attr.automationOnly && attr.type._class === core.class.RefTo)
    const people = fields.filter(attr => (attr.type as RefTo<Doc>).to === contact.class.Person)
    const companies = fields.filter(attr => (attr.type as RefTo<Doc>).to === contact.class.Organization)
    if (people.length !== 1 || companies.length !== 1) return []
    return [{ type, mixin, person: people[0].name, company: companies[0].name }]
  })
}
