import contact, { formatName, type Contact } from '@hcengineering/contact'
import { channelMatches, trackerReferences } from '@hcengineering/contact-resources'
import type { Client, DocumentQuery, Ref, SearchResultDoc } from '@hcengineering/core'
import type { Issue } from '@hcengineering/tracker'
import tracker from './plugin'

type Reader = Pick<Client, 'findAll' | 'getHierarchy' | 'getModel'>
export interface ContactHit {
  contact: Contact
  value: string
}

export async function searchDealContacts (
  client: Reader, input: string, scope: DocumentQuery<Issue>
): Promise<{ contacts: ContactHit[], ids: Ref<Issue>[] }> {
  const values = await channelMatches(client, input)
  if (values.size === 0) return { contacts: [], ids: [] }
  const contacts = await client.findAll(contact.class.Contact, {
    _id: { $in: Array.from(values.keys()) as Ref<Contact>[] }
  })
  const ids = new Set<Ref<Issue>>()
  const queries: Array<Promise<void>> = []
  for (const target of [contact.class.Person, contact.class.Organization]) {
    const matched = contacts.filter(doc => doc._class === target).map(doc => doc._id)
    if (!matched.length) continue
    for (const field of trackerReferences(client, target)) {
      queries.push(client.findAll(tracker.class.Issue, {
        ...scope, [field.path]: { $in: matched }
      }, { projection: { _id: 1 } }).then(rows => {
        for (const row of rows) ids.add(row._id)
      }))
    }
  }
  await Promise.all(queries)
  return {
    contacts: contacts.map(doc => ({ contact: doc, value: values.get(doc._id) ?? '' })),
    ids: [...ids]
  }
}

export async function searchTracker (
  client: Reader, raw: string, encoded: string, scope: DocumentQuery<Issue>
): Promise<{ contacts: ContactHit[], query: DocumentQuery<Issue> }> {
  const projection = { _id: 1 } as const
  const like = { $like: '%' + raw + '%' }
  const [linked, titles, identifiers, fulltext] = await Promise.all([
    searchDealContacts(client, raw, scope),
    client.findAll(tracker.class.Issue, { ...scope, title: like }, { projection }),
    client.findAll(tracker.class.Issue, { ...scope, identifier: like }, { projection }),
    client.findAll(tracker.class.Issue, { ...scope, $search: encoded }, { projection }).catch(() => [])
  ])
  const ids = new Set(linked.ids)
  for (const row of [...titles, ...identifiers, ...fulltext]) ids.add(row._id)
  return { contacts: linked.contacts, query: { ...scope, _id: { $in: [...ids] } } }
}

export async function searchSpotlightContacts (
  client: Reader, input: string, results: Promise<SearchResultDoc[]>
): Promise<SearchResultDoc[]> {
  const [{ contacts, ids }, fulltext] = await Promise.all([searchDealContacts(client, input, {}), results])
  const issueIds = new Set(ids)
  for (const { doc } of fulltext) {
    if (doc._class === tracker.class.Issue) issueIds.add(doc._id as Ref<Issue>)
  }
  const issues = issueIds.size === 0 ? [] : await client.findAll(tracker.class.Issue, { _id: { $in: [...issueIds] } },
    { projection: { _class: 1, _id: 1, createdOn: 1, title: 1, identifier: 1, status: 1, space: 1, kind: 1 } })
  const spaces = [...new Set(issues.map(issue => issue.space))]
  const projects = spaces.length === 0 ? [] : await client.findAll(tracker.class.Project, { _id: { $in: spaces } },
    { projection: { _id: 1, name: 1 } })
  const names = new Map(projects.map(project => [project._id, project.name]))
  const byId = new Map(issues.map(issue => [issue._id, issue]))
  const hits: SearchResultDoc[] = contacts.map(({ contact: doc, value }) => ({
    id: doc._id, doc, title: doc._class === contact.class.Person ? formatName(doc.name) : doc.name,
    description: value, icon: client.getHierarchy().getClass(doc._class).icon
  }))
  for (const id of issueIds) {
    const doc = byId.get(id)
    if (doc === undefined) continue
    const { status, space, kind } = doc
    hits.push({
      id, doc, shortTitle: doc.identifier, title: doc.title, description: names.get(space),
      icon: tracker.icon.Issue,
      titleComponent: { component: tracker.component.SpotlightTitle, props: { id, title: doc.title } },
      iconComponent: { component: tracker.component.SpotlightStatus, props: { status, space, kind } }
    })
  }
  return hits
}
