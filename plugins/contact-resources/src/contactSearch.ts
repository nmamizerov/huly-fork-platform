import contact, { type Contact } from '@hcengineering/contact'
import core, { type ArrOf, type Class, type Client, type Doc, type Ref, type RefTo } from '@hcengineering/core'

type Reader = Pick<Client, 'findAll'>
type Model = Pick<Client, 'getHierarchy' | 'getModel'>

function handle (value: string): string {
  return value.trim().replace(/^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\//i, '')
    .replace(/^@/, '').replace(/\/$/, '').toLowerCase()
}

// Query channels first so a person outside the first page of the name picker can still match.
export async function channelMatches (client: Reader, input: string): Promise<Map<Ref<Doc>, string>> {
  const values = new Map<Ref<Doc>, string>()
  const needle = handle(input)
  if (needle.length < 2 || !/[\p{L}\p{N}]/u.test(needle)) return values
  const digits = /^[+\d\s().-]+$/.test(needle) ? needle.replace(/\D/g, '') : ''
  const pattern = digits ? digits.split('').join('%') : needle
  const rows = await client.findAll(contact.class.Channel, { value: { $like: '%' + pattern + '%' } },
    { projection: { attachedTo: 1, value: 1, provider: 1 } })
  for (const row of rows) {
    const value = handle(row.value)
    const phone = digits && row.provider === contact.channelProvider.Phone
    if (phone ? value.replace(/\D/g, '').includes(digits) : value.includes(needle)) {
      values.set(row.attachedTo, row.value)
    }
  }
  return values
}

export function trackerReferences (client: Model, target: Ref<Class<Contact>>): Array<{ path: string, multiple: boolean }> {
  const hierarchy = client.getHierarchy()
  const issue = 'tracker:class:Issue' as Ref<Class<Doc>>
  if (!hierarchy.hasClass(issue)) return []
  return client.getModel().findAllSync(core.class.Attribute, { isCustom: true }).flatMap(attr => {
    if (attr.hidden || !hierarchy.hasClass(attr.attributeOf) || !hierarchy.isMixin(attr.attributeOf) ||
      hierarchy.getBaseClass(attr.attributeOf) !== issue) return []
    const multiple = attr.type._class === core.class.ArrOf
    const type = multiple ? (attr.type as ArrOf<Ref<Contact>>).of : attr.type
    if (type._class !== core.class.RefTo || (type as RefTo<Contact>).to !== target) return []
    return [{ path: attr.attributeOf + '.' + attr.name, multiple }]
  })
}
